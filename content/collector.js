/* =========================================================================
 * content/collector.js — 运行在 YouTube 页面（isolated world）
 *
 * 职责：
 *  - 识别当前频道（不要求用户输入 URL）
 *  - 抓取频道 /videos 页公开可见的历史视频（含 continuation 分页）
 *  - 抓取公开可访问的视频描述与字幕
 *  - 监听 YouTube SPA 跳转，频道切换后自动上报
 *
 * 合规说明：
 *  - 只请求用户当前浏览器本就能公开访问的 youtube.com 页面；
 *  - innertube browse 所需的 key / client context 全部从「当次页面 HTML」读取，
 *    插件内不硬编码任何服务商密钥；
 *  - 不破解签名、不伪造字幕、不访问登录墙后的私有数据；
 *  - 拿不到的数据如实标记 unavailable，绝不编造。
 * ========================================================================= */
(function () {
  "use strict";
  if (globalThis.__VF_COLLECTOR__) return;
  globalThis.__VF_COLLECTOR__ = true;
  const VF = globalThis.VF;
  const Y = VF.yt;

  const DEFAULTS = { maxPages: 25, maxVideos: 800, pageDelayMs: 320 };
  let aborted = false;

  /* ------------------------------ 网络工具 ------------------------------ */
  async function fetchText(url, options, timeout) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout || 20000);
    try {
      const res = await fetch(url, Object.assign({
        credentials: "include",
        signal: ctrl.signal,
        headers: { Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8" },
      }, options || {}));
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.text();
    } finally { clearTimeout(timer); }
  }

  function postBrowse(cfg, token) {
    const url = "https://www.youtube.com/youtubei/v1/browse?key=" +
      encodeURIComponent(cfg.apiKey) + "&prettyPrint=false";
    const headers = {
      "Content-Type": "application/json",
      "X-Youtube-Client-Name": "1",
      "X-Youtube-Client-Version": cfg.clientVersion,
      "Accept": "application/json",
    };
    if (cfg.visitorData) headers["X-Goog-Visitor-Id"] = cfg.visitorData;
    return fetchText(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ context: Y.buildContext(cfg), continuation: token }),
    }, 20000).then((t) => JSON.parse(t));
  }

  function progress(phase, payload) {
    try {
      chrome.runtime.sendMessage(Object.assign({ type: "VF_PROGRESS", phase }, payload || {}));
    } catch (e) { /* 侧边栏未打开时忽略 */ }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------------------- 频道识别 ---------------------------- */
  function isChannelPath() {
    return /^\/(channel\/|@|c\/|user\/)/.test(location.pathname);
  }
  function detectChannelFromDom() {
    const p = location.pathname;
    const isChannelPage = isChannelPath();
    const canonical = (document.querySelector('link[rel="canonical"]') || {}).href || location.href;
    let channelId = (canonical.match(/UC[\w-]{20,}/) || [])[0] || "";
    if (!channelId) {
      const m = document.querySelector('meta[itemprop="channelId"]');
      if (m && m.content) channelId = m.content;
    }
    if (!channelId) {
      const pm = p.match(/UC[\w-]{20,}/);
      if (pm) channelId = pm[0];
    }
    const og = (sel) => {
      const el = document.querySelector(sel);
      return el ? el.content || "" : "";
    };
    let title = og('meta[property="og:title"]');
    if (title) title = title.replace(/\s*-\s*YouTube\s*$/i, "").trim();
    if (!title) title = (document.querySelector("ytd-channel-name #text") || {}).textContent || "";
    const avatar = og('meta[property="og:image"]');
    const hm = p.match(/\/(@[\w.\-_%]+)/);
    const handle = hm ? decodeURIComponent(hm[1]) : "";
    return {
      isChannelPage,
      channelId,
      title: (title || "").trim(),
      avatar: avatar || "",
      handle,
      url: location.href,
      path: p,
    };
  }

  async function identify(withFetch) {
    const info = detectChannelFromDom();
    // 少数情况下 canonical 没有 UC id，补一次轻量请求拿 channelMetadataRenderer
    if (withFetch && info.isChannelPage && !info.channelId) {
      try {
        const base = info.handle
          ? "https://www.youtube.com/" + info.handle
          : "https://www.youtube.com" + info.path.replace(/\/videos.*$/, "");
        const html = await fetchText(base + "/about", null, 12000);
        const data = Y.parseInitialData(html);
        const meta = Y.extractChannelMeta(data, html, base);
        if (meta.channelId) info.channelId = meta.channelId;
        if (!info.title && meta.title) info.title = meta.title;
        if (!info.avatar && meta.avatar) info.avatar = meta.avatar;
        info.subscriberText = meta.subscriberText;
        info.videoCountText = meta.videoCountText;
        info.description = meta.description;
      } catch (e) {
        info.metaError = "频道元信息部分不可用：" + (e && e.message);
      }
    }
    return info;
  }

  /* ---------------------------- 视频列表采集 ---------------------------- */
  function videosUrl(info) {
    if (info.channelId) return "https://www.youtube.com/channel/" + info.channelId + "/videos";
    const stem = info.handle
      ? "https://www.youtube.com/" + info.handle
      : "https://www.youtube.com" + (info.path || "/").replace(/\/(videos|shorts|streams|playlists|about).*$/, "");
    return stem.replace(/\/$/, "") + "/videos";
  }

  async function collect(options) {
    aborted = false;
    const opt = Object.assign({}, DEFAULTS, options || {});
    const info = await identify(false);
    if (!info.isChannelPage) throw new Error("当前不是 YouTube 频道页，请先打开一个频道");
    const url = videosUrl(info);

    progress("collect", { scanned: 0, pages: 0, message: "正在读取频道视频页…" });
    const html = await fetchText(url, null, 25000);
    if (/consent\.youtube\.com|consent\.google\.com/i.test(html.slice(0, 4000)) &&
        html.indexOf("ytInitialData") < 0) {
      throw new Error("当前页面被重定向到 Cookie 同意页，请先在浏览器中完成同意后再刷新分析");
    }
    let data = Y.parseInitialData(html);
    if (!data) throw new Error("未能从公开频道页解析到 ytInitialData（可能是地区限制、登录墙或页面结构变化）");
    const cfg = Y.parseClientConfig(html);
    const meta = Y.extractChannelMeta(data, html, url);
    if (!meta.channelId && info.channelId) meta.channelId = info.channelId;
    if (!meta.title && info.title) meta.title = info.title;
    if (!meta.avatar && info.avatar) meta.avatar = info.avatar;
    if (!meta.handle && info.handle) meta.handle = info.handle;
    meta.url = url;

    const videos = [];
    const seen = new Set();
    const seenTokens = new Set();
    let pages = 0;
    let token = "";
    let pagingAvailable = !!cfg.usable;
    let pagingError = "";

    const take = (pageData) => {
      for (const v of Y.extractVideos(pageData)) {
        if (seen.has(v.videoId)) continue;
        seen.add(v.videoId);
        videos.push({
          videoId: v.videoId,
          title: v.title,
          url: "https://www.youtube.com/watch?v=" + v.videoId,
          thumbnail: v.thumbnail || "",
          publishedText: v.publishedText || "",
          publishedAt: Y.parsePublishedText(v.publishedText),
          datePrecision: /^\d+\s*(?:second|minute|hour|day|week|month|year)s?\s*ago/i.test(v.publishedText || "")
            ? "由页面相对时间推算（近似日期）" : "页面提供绝对日期",
          viewText: v.viewText || "",
          durationText: v.durationText || "",
          descriptionSnippet: v.descriptionSnippet || "",
        });
      }
    };

    take(data);
    pages = 1;
    if (!videos.length) {
      throw new Error("公开频道页中未找到视频列表数据（可能是页面结构变化、地区限制或该频道无公开视频）");
    }
    token = Y.extractContinuation(data);
    progress("collect", {
      scanned: videos.length, pages,
      message: pagingAvailable ? "已读取第 1 页，继续翻页…" : "已读取第 1 页（分页配置不可用）",
    });

    while (!aborted && token && pagingAvailable && pages < opt.maxPages && videos.length < opt.maxVideos) {
      if (seenTokens.has(token)) break;
      seenTokens.add(token);
      await sleep(opt.pageDelayMs);
      try {
        const resp = await postBrowse(cfg, token);
        take(resp);
        pages++;
        const next = Y.extractContinuation(resp);
        progress("collect", {
          scanned: videos.length, pages,
          message: "已读取第 " + pages + " 页 · " + videos.length + " 个视频",
        });
        if (!next || next === token) { token = ""; break; }
        token = next;
      } catch (e) {
        pagingAvailable = false;
        pagingError = "分页在第 " + (pages + 1) + " 页中断：" + (e && e.message);
        break;
      }
    }

    const truncated = !!token && (pages >= opt.maxPages || videos.length >= opt.maxVideos);
    progress("collect", {
      scanned: videos.length, pages,
      message: "列表采集完成，共 " + videos.length + " 个视频",
    });

    return {
      channel: meta,
      videos: videos.slice(0, opt.maxVideos),
      diagnostics: {
        pages,
        pagingAvailable,
        pagingError,
        apiKeyFromPage: !!cfg.apiKey,      // 仅记录来源，不回传 key 本身
        truncated,
        truncatedReason: truncated
          ? (pages >= opt.maxPages ? "已达到最大分页页数 " + opt.maxPages : "已达到最大视频数 " + opt.maxVideos)
          : "",
        collectedAt: new Date().toISOString(),
        sourceUrl: url,
        note: "仅采集公开可见的频道视频列表；未登录/地区限制/成员专属内容不会被获取",
      },
    };
  }

  /* ---------------------------- 描述 / 字幕 ---------------------------- */
  function extractShortDescriptionFallback(html) {
    const m = html.match(/"shortDescription"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (!m) return "";
    try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return ""; }
  }

  async function enrich(videoId, withTranscript) {
    const result = {
      videoId,
      description: "",
      transcript: "",
      transcriptLang: "",
      captionsAvailable: false,
      transcriptSource: "",
      status: "ok",
      error: "",
    };
    let html = "";
    try {
      html = await fetchText("https://www.youtube.com/watch?v=" + videoId + "&hl=en", null, 20000);
    } catch (e) {
      result.status = "unavailable";
      result.error = "视频页不可访问：" + (e && e.message);
      return result;
    }
    const player = Y.parsePlayerResponse(html);
    const d = Y.extractVideoDetails(player, videoId);
    result.description = d.description || extractShortDescriptionFallback(html);
    result.captionsAvailable = d.captionsAvailable;
    if (d.status !== "ok") result.status = d.status;
    if (!result.description && !d.captionsAvailable) {
      result.status = result.status === "ok" ? "partial" : result.status;
      result.error = "描述与字幕均不可用（可能为地区/年龄限制或页面结构变化）";
    }
    if (!withTranscript || !d.captionTracks.length) return result;

    const tracks = d.captionTracks;
    const chosen = tracks.find((t) => /^en/i.test(t.lang) && t.kind !== "asr") ||
                   tracks.find((t) => /^en/i.test(t.lang)) || tracks[0];
    if (!chosen) return result;
    const base = chosen.baseUrl.replace(/&fmt=[^&]+/, "");
    const urls = [base + "&fmt=json3", base];
    for (const u of urls) {
      try {
        const txt = await fetchText(u, null, 15000);
        const parsed = u.indexOf("json3") >= 0 ? Y.parseTranscriptJson3(JSON.parse(txt)) : Y.parseTranscriptXml(txt);
        if (parsed && parsed.length > 20) {
          result.transcript = parsed;
          result.transcriptLang = chosen.lang || "";
          result.transcriptSource = u.indexOf("json3") >= 0 ? "json3" : "xml";
          break;
        }
      } catch (e) { /* 尝试下一种格式 */ }
    }
    if (!result.transcript) result.error = "字幕轨存在但内容不可访问，已标记为不可用";
    return result;
  }

  /* ---------------------------- 消息路由 ---------------------------- */
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !/^VF_/.test(msg.type || "")) return;
    if (msg.type === "VF_IDENTIFY") {
      identify(msg.withFetch !== false).then(sendResponse).catch((e) => sendResponse({ error: e.message }));
      return true;
    }
    if (msg.type === "VF_COLLECT") {
      collect(msg.options).then(sendResponse).catch((e) => sendResponse({ error: e.message }));
      return true;
    }
    if (msg.type === "VF_ENRICH") {
      enrich(msg.videoId, msg.withTranscript !== false)
        .then(sendResponse).catch((e) => sendResponse({ videoId: msg.videoId, status: "unavailable", error: e.message }));
      return true;
    }
    if (msg.type === "VF_ABORT") { aborted = true; sendResponse({ ok: true }); return true; }
    if (msg.type === "VF_PING") { sendResponse({ ok: true }); return true; }
  });

  /* ------------------------- 频道切换自动识别 ------------------------- */
  let lastKey = "";
  function emitChannelChanged() {
    const info = detectChannelFromDom();
    const key = info.isChannelPage ? (info.channelId || info.handle || info.path) : "__NOT_CHANNEL__";
    if (key === lastKey) return;
    lastKey = key;
    try { chrome.runtime.sendMessage({ type: "VF_CHANNEL_CHANGED", channel: info }); } catch (e) {}
  }
  document.addEventListener("yt-navigate-finish", emitChannelChanged, true);
  document.addEventListener("yt-page-data-updated", emitChannelChanged, true);
  window.addEventListener("popstate", emitChannelChanged);
  setInterval(emitChannelChanged, 2000);
  setTimeout(emitChannelChanged, 800);
})();
