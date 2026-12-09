/* =========================================================================
 * background/service-worker.js — 编排中枢（Manifest V3 classic SW）
 *  - 自动识别当前 YouTube 频道 / 频道切换 / 标签页切换
 *  - 编排：列表采集 → 描述与字幕增量补全 → 本地规则分析（+ 可选本地 AI）
 *  - IndexedDB 缓存与 24h 自动刷新
 *  - 通过长连接 port 把进度与结果推给侧边栏
 * ========================================================================= */
/* -------------------------------------------------------------------------
 * 依赖加载 —— 路径必须是「扩展根目录」绝对路径。
 * 坑点：Service Worker 里 importScripts 的相对路径是按【本文件所在目录】解析的，
 * 本文件在 background/ 下，写 "lib/yt.js" 会被解析成 background/lib/yt.js（不存在）
 * → importScripts 抛错 → 整个 Service Worker 注册失败。
 * 表现：扩展能加载、显示「已启用」，但点图标完全没反应（既没弹窗也没侧边栏）。
 * ----------------------------------------------------------------------- */
const LIB_PATHS = ["/lib/yt.js", "/lib/dict.js", "/lib/analyzer.js", "/lib/db.js", "/lib/ai.js"];
try {
  importScripts.apply(null, LIB_PATHS);
} catch (e) {
  // 兜底：万一根路径也不可用，用 getURL 转成完整绝对地址再试一次
  console.warn("[VF] 根路径加载依赖失败，改用 getURL 重试：", e && e.message);
  importScripts.apply(null, LIB_PATHS.map((p) => chrome.runtime.getURL(p.slice(1))));
}

const VF = globalThis.VF;
if (!VF || !VF.analyzer || !VF.dict || !VF.db) {
  // 依赖没起来就明确报错，不要静默失败
  console.error("[VF] 依赖脚本未正确加载，当前 VF =", VF);
}
console.log("[VF] Service Worker 已启动 · v" + chrome.runtime.getManifest().version);

const DEFAULT_SETTINGS = {
  maxPages: 25,
  maxVideos: 800,
  enrichLimit: 60,
  transcriptLimit: 15,
  useTranscript: true,
  useLocalAI: false, // 默认关闭：首次启用会下载约 4GB 的 Gemini Nano 模型，应由用户主动选择
  cacheHours: 24,
};

let settings = Object.assign({}, DEFAULT_SETTINGS);
const ports = new Set();
const running = new Map();
let activeChannel = null;
let lastGoodChannel = null;
let lastResult = null;
let aiStatus = { available: false, mode: "rules", reason: "尚未检测" };

/* ------------------------------ 通信工具 ------------------------------ */
function emit(payload) {
  const msg = JSON.parse(JSON.stringify(payload));
  for (const p of ports) {
    try { p.postMessage(msg); } catch (e) { ports.delete(p); }
  }
}
function emitProgress(phase, data) {
  emit(Object.assign({ type: "PROGRESS", phase }, data || {}));
}
function emitError(message, detail) {
  emit({ type: "ERROR", message, detail: detail || "" });
}
function getActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      let tab = tabs[0] || null;
      // 面板被"以标签页打开"时，活动标签页就是面板自己，此时要回退到最近的 YouTube 标签
      if (tab && /^(chrome|chrome-extension|edge|about|devtools):/i.test(tab.url || "")) {
        try {
          const yt = await chrome.tabs.query({ url: ["https://www.youtube.com/*"] });
          if (yt.length) {
            yt.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
            tab = yt[0];
          }
        } catch (e) {}
      }
      resolve(tab);
    });
  });
}
async function ensureContentScript(tab) {
  if (!tab || !tab.id) return false;
  try {
    const pong = await chrome.tabs.sendMessage(tab.id, { type: "VF_PING" });
    if (pong && pong.ok) return true;
  } catch (e) { /* 未注入 */ }
  // 扩展安装前已打开的标签页，手动补注入
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["lib/yt.js", "content/collector.js"],
    });
    return true;
  } catch (e) { return false; }
}
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label || "操作超时")), ms)),
  ]);
}
async function sendToTab(type, payload, timeout) {
  const tab = await getActiveTab();
  if (!tab || !/^https:\/\/(www\.)?youtube\.com\//.test(tab.url || "")) {
    throw new Error("当前标签页不是 YouTube，请先打开一个 YouTube 频道页");
  }
  if (!(await ensureContentScript(tab))) {
    throw new Error("无法在当前 YouTube 页面注入采集脚本，请刷新该页面后重试");
  }
  return withTimeout(
    chrome.tabs.sendMessage(tab.id, Object.assign({ type }, payload || {})),
    timeout || 240000,
    "采集超时，请检查网络或稍后重试"
  );
}

/* ------------------------------ 设置 ------------------------------ */
async function loadSettings() {
  try {
    const r = await VF.db.getMeta("settings");
    if (r && r.value) settings = Object.assign({}, DEFAULT_SETTINGS, r.value);
  } catch (e) {}
  return settings;
}
async function saveSettings(patch) {
  settings = Object.assign({}, settings, patch || {});
  await VF.db.setMeta("settings", settings);
  return settings;
}

/* --------------------------- 候选视频挑选 --------------------------- */
function cueScore(v) {
  const t = ((v.title || "") + " " + (v.descriptionSnippet || "")).toLowerCase();
  let s = 0;
  if (/\b(?:19[5-9]\d|20[0-2]\d)\b/.test(t)) s += 3;
  const makes = ["ford", "toyota", "chevy", "chevrolet", "jeep", "ram", "gmc", "dodge", "nissan",
    "honda", "subaru", "kubota", "john deere", "polaris", "bmw", "audi", "tesla", "lexus",
    "bronco", "tacoma", "silverado", "wrangler", "f-150", "f150", "4runner", "tundra", "sierra",
    "tractor", "truck", "utv", "atv", "ranger", "ridge line", "ridgeline"];
  if (makes.some((m) => t.includes(m))) s += 3;
  const parts = ["led", "light", "bulb", "lamp", "install", "upgrade", "review", "tire", "wheel",
    "lift kit", "exhaust", "battery", "winch", "bumper", "dash cam", "brake", "suspension",
    "tool", "wash", "detail", "accessory", "mod", "replace", "fix", "repair", "build", "project"];
  if (parts.some((m) => t.includes(m))) s += 1;
  if (/\b(?:part|ep|episode)\s*\d+\b/i.test(v.title || "")) s += 2;
  return s;
}
function pickCandidates(videos, limit) {
  return videos
    .map((v, i) => ({ v, i, s: cueScore(v) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || (b.v.publishedAt || "").localeCompare(a.v.publishedAt || ""))
    .slice(0, Math.max(10, limit))
    .map((x) => x.v.videoId);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try { out[i] = await fn(items[i], i); } catch (e) { out[i] = { error: e.message }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/* ------------------------------ 主流程 ------------------------------ */
async function detectChannel() {
  const tab = await getActiveTab();
  if (!tab || !/^https:\/\/(www\.)?youtube\.com\//.test(tab.url || "")) {
    activeChannel = null;
    emit({ type: "NOT_YOUTUBE", message: "请在 Chrome 中打开一个 YouTube 频道页，再点击插件图标" });
    return null;
  }
  if (!(await ensureContentScript(tab))) {
    emitError("无法读取当前页面，请刷新 YouTube 页面后重试");
    return null;
  }
  const info = await withTimeout(
    chrome.tabs.sendMessage(tab.id, { type: "VF_IDENTIFY", withFetch: true }), 20000, "频道识别超时"
  );
  if (!info || info.error) throw new Error((info && info.error) || "频道识别失败");
  if (!info.isChannelPage) {
    activeChannel = null;
    emit({ type: "NOT_CHANNEL", message: "当前是 YouTube 页面但不是频道页，请进入某个频道主页" });
    return null;
  }
  const key = info.channelId || info.handle || info.path;
  activeChannel = Object.assign({}, info, { key });
  lastGoodChannel = activeChannel;
  emit({ type: "CHANNEL", channel: activeChannel, settings, aiStatus });
  return activeChannel;
}

async function analyze(force) {
  const channel = activeChannel || lastGoodChannel || (await detectChannel());
  if (!channel) return;
  const key = channel.key;
  if (running.get(key)) { emitProgress("busy", { message: "该频道正在分析中…" }); return; }

  const cached = await VF.db.getChannel(key);
  if (cached && cached.result && !force) {
    lastResult = cached.result;
    emit({ type: "RESULT", result: cached.result, fromCache: true, cachedAt: cached.updatedAt });
    const ttl = (settings.cacheHours || 24) * 3600 * 1000;
    if (Date.now() - cached.updatedAt < ttl) return; // 缓存新鲜，静默结束
    emitProgress("refresh", { message: "缓存已过期，正在后台增量更新…" });
  }

  running.set(key, true);
  try {
    /* 1. 频道视频列表（含历史分页） */
    emitProgress("collect", { scanned: 0, pages: 0, message: "正在采集频道历史视频…", percent: 4 });
    const collected = await sendToTab("VF_COLLECT", {
      options: { maxPages: settings.maxPages, maxVideos: settings.maxVideos },
    });
    if (!collected || collected.error) throw new Error((collected && collected.error) || "列表采集失败");
    const ch = Object.assign({}, channel, collected.channel, { key });
    const videos = collected.videos || [];
    emitProgress("collect", {
      scanned: videos.length, pages: collected.diagnostics.pages,
      message: "列表采集完成：" + videos.length + " 个视频 / " + collected.diagnostics.pages + " 页",
      percent: 32,
    });

    /* 2. 描述 / 字幕增量补全（复用 IndexedDB 缓存，绝不重复抓取） */
    const candidateIds = pickCandidates(videos, settings.enrichLimit);
    const cachedDetails = await VF.db.getVideos(candidateIds);
    const details = {};
    cachedDetails.forEach((d) => { if (d && d.videoId) details[d.videoId] = d; });

    const need = candidateIds.filter((id) => !details[id] ||
      (!details[id].description && details[id].status !== "unavailable"));
    const transcriptIds = new Set(settings.useTranscript
      ? candidateIds.slice(0, settings.transcriptLimit) : []);
    let done = 0;
    emitProgress("enrich", {
      scanned: 0, total: need.length,
      message: "正在补全描述与字幕（" + need.length + " 个视频，其余 " + (videos.length - need.length) + " 个用缓存/标题）",
      percent: 36,
    });
    await mapLimit(need, 3, async (id) => {
      const prev = details[id] || {};
      const fresh = await sendToTab("VF_ENRICH", {
        videoId: id, withTranscript: transcriptIds.has(id),
      }, 45000);
      const merged = {
        videoId: id,
        description: (fresh && fresh.description) || prev.description || "",
        transcript: (fresh && fresh.transcript) || prev.transcript || "",
        captionsAvailable: fresh ? !!fresh.captionsAvailable : !!prev.captionsAvailable,
        transcriptLang: (fresh && fresh.transcriptLang) || prev.transcriptLang || "",
        status: (fresh && fresh.status) || "unavailable",
        error: (fresh && fresh.error) || "",
        updatedAt: Date.now(),
      };
      details[id] = merged;
      await VF.db.putVideo(merged);
      done++;
      emitProgress("enrich", {
        scanned: done, total: need.length,
        message: "已补全 " + done + " / " + need.length + " 个视频的描述 / 字幕",
        percent: 36 + Math.round((done / Math.max(1, need.length)) * 34),
      });
      return merged;
    });

    /* 3. 可选：浏览器本地 AI 辅助判断归属（无密钥、失败自动回退） */
    let aiHints = {};
    aiStatus = await VF.ai.detect();
    if (settings.useLocalAI && aiStatus.available) {
      emitProgress("ai", { message: "正在使用浏览器本地 AI 辅助判断车辆归属…", percent: 74 });
      const quick = VF.analyzer.analyzeChannel({ channel: ch, videos, details });
      const items = quick.vehicles
        .filter((v) => v.relationship.ownership === "unknown" || v.relationship.conflict)
        .slice(0, 12)
        .map((v) => ({
          key: v.id,
          hint: { year: v.year, make: v.make, model: v.model },
          snippets: v.evidences.slice(0, 5).map((e) => e.snippet),
        }));
      if (items.length) {
        const r = await VF.ai.adjudicate(items);
        aiHints = r.hints || {};
        aiStatus = r.status || aiStatus;
      }
    }
    emit({ type: "AI_STATUS", status: aiStatus });

    /* 4. 本地规则分析 */
    emitProgress("analyze", { message: "正在做车辆实体识别与汽配内容归类…", percent: 88 });
    const result = VF.analyzer.analyzeChannel({ channel: ch, videos, details, aiHints });
    result.diagnostics = collected.diagnostics;
    result.aiMode = aiStatus.mode;
    result.engine = {
      dictionary: VF.dict.stats,
      aiMode: aiStatus.mode,
      aiReason: aiStatus.reason,
      schemaVersion: 1,
    };
    result.settings = {
      maxPages: settings.maxPages, maxVideos: settings.maxVideos,
      enrichLimit: settings.enrichLimit, transcriptLimit: settings.transcriptLimit,
      useTranscript: settings.useTranscript,
    };
    await VF.db.putChannel({
      channelId: key,
      title: ch.title,
      avatar: ch.avatar,
      handle: ch.handle,
      updatedAt: Date.now(),
      result,
    });
    lastResult = result;
    emitProgress("done", { message: "分析完成", percent: 100 });
    emit({ type: "RESULT", result, fromCache: false, cachedAt: Date.now() });
  } catch (e) {
    emitError("分析未完成：" + (e && e.message), (e && e.stack || "").slice(0, 400));
  } finally {
    running.delete(key);
  }
}

/* --------------------------- 打开侧边栏 --------------------------- */
/**
 * 点击工具栏图标的主入口。
 * 不能只依赖 sidePanel.setPanelBehavior({openPanelOnActionClick:true})：
 * 该开关是持久化的浏览器设置，在「加载已解压的扩展」或 Service Worker
 * 被回收/启动失败时可能没有生效，表现就是点图标毫无反应。
 * 这里显式监听 action.onClicked 主动打开面板，失败再退回「以标签页打开面板」，
 * 保证任何情况下都能看到界面。
 */
async function openPanel(tab) {
  // 注意：sidePanel.open 必须在用户手势内同步调用，因此放在第一个 await 之前
  const p = (async () => {
    if (chrome.sidePanel && typeof chrome.sidePanel.open === "function") {
      const opts = tab && tab.windowId ? { windowId: tab.windowId } : {};
      await chrome.sidePanel.open(opts);
      return true;
    }
    return false;
  })();
  try {
    if (await p) return true;
  } catch (e) {
    console.warn("[VF] sidePanel.open 失败，改为标签页打开面板：", e && e.message);
  }
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL("sidepanel/panel.html") });
    return true;
  } catch (e2) {
    console.error("[VF] 无法打开面板：", e2 && e2.message);
    return false;
  }
}

if (chrome.action && chrome.action.onClicked) {
  chrome.action.onClicked.addListener((tab) => { openPanel(tab); });
}

/* ------------------------------ 生命周期 ------------------------------ */
function enableActionClick() {
  try {
    const r = chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    if (r && typeof r.catch === "function") r.catch(() => {});
  } catch (e) {}
}
chrome.runtime.onInstalled.addListener(() => {
  enableActionClick();
  loadSettings();
});
if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(() => { enableActionClick(); });
enableActionClick();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "vf-panel") return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener(async (msg) => {
    try {
      switch (msg.type) {
        case "VF_START":
          await loadSettings();
          emit({ type: "SETTINGS", settings, aiStatus });
          await detectChannel();
          if (activeChannel) await analyze(false);
          break;
        case "VF_REFRESH":
          await analyze(true);
          break;
        case "VF_REDETECT":
          await detectChannel();
          if (activeChannel) await analyze(false);
          break;
        case "VF_ABORT":
          try { const t = await getActiveTab(); if (t) chrome.tabs.sendMessage(t.id, { type: "VF_ABORT" }); } catch (e) {}
          break;
        case "VF_SETTINGS_SET":
          await saveSettings(msg.value || {});
          emit({ type: "SETTINGS", settings, aiStatus });
          break;
        case "VF_CLEAR_CACHE":
          await VF.db.clearAll();
          lastResult = null;
          emit({ type: "CACHE_CLEARED" });
          break;
        case "VF_OPEN_VIDEO":
          if (msg.url && /^https:\/\/(www\.)?youtube\.com\//.test(msg.url)) {
            chrome.tabs.create({ url: msg.url });
          }
          break;
        case "VF_STATE":
          emit({
            type: "STATE", channel: activeChannel, result: lastResult,
            settings, aiStatus,
          });
          break;
      }
    } catch (e) { emitError(e.message); }
  });
});

// 标签页切换 / 页面切换后自动重新识别
chrome.tabs.onActivated.addListener(async () => {
  if (!ports.size) return;
  await detectChannel();
  if (activeChannel) await analyze(false);
});
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!ports.size || changeInfo.status !== "complete" || !tab.active) return;
  if (!/^https:\/\/(www\.)?youtube\.com\//.test(tab.url || "")) return;
  await detectChannel();
  if (activeChannel) await analyze(false);
});

// 内容脚本上报的 SPA 频道切换
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return;
  if (msg.type === "VF_PROGRESS" && msg.phase === "collect") {
    // 采集脚本内部的细粒度进度，转成面板进度（避免覆盖总进度百分比）
    emit({ type: "COLLECT_DETAIL", scanned: msg.scanned, pages: msg.pages, message: msg.message });
  }
  if (msg.type === "VF_CHANNEL_CHANGED" && ports.size) {
    (async () => {
      await detectChannel();
      if (activeChannel) await analyze(false);
    })();
  }
});
