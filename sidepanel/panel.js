/* =========================================================================
 * sidepanel/panel.js — 侧边栏 UI（纯展示层，不含任何采集/密钥逻辑）
 * ========================================================================= */
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);

  const GROUP_ORDER = ["self", "project", "family", "customer", "review", "unknown"];
  const GROUP_ICON = { self: "◈", project: "✳", family: "♧", customer: "▤", review: "◎", unknown: "◌" };

  const S = {
    channel: null, result: null, fromCache: false, cachedAt: 0,
    tab: "vehicles", expanded: new Set(), collapsed: new Set(),
    progress: null, error: null, settings: null, aiStatus: null,
    partsVehicle: null, videoFilter: "", videoLimit: 80,
  };
  let port = null;
  let toastTimer = null;
  const IS_EXTENSION = typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.connect;

  /* ------------------------------ 通信 ------------------------------ */
  let reconnectTimer = 0;
  let connectFails = 0;
  function connect() {
    if (!IS_EXTENSION) return false;
    if (port) { try { port.disconnect(); } catch (e) {} port = null; }
    try {
      port = chrome.runtime.connect({ name: "vf-panel" });
    } catch (e) {
      // 扩展被重新加载 / 上下文失效时会出现，给出可操作提示而不是白屏
      connectFails++;
      renderError("无法连接扩展后台",
        "请到 chrome://extensions 点一下本扩展的「重新加载」，然后关掉侧边栏重新打开。" +
        (e && e.message ? "（" + e.message + "）" : ""));
      return false;
    }
    connectFails = 0;
    port.onMessage.addListener(onMessage);
    port.onDisconnect.addListener(() => {
      port = null;
      if (document.hidden) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => connect(), Math.min(600 * (connectFails + 1), 4000));
    });
    try { port.postMessage({ type: "VF_START" }); } catch (e) {}
    return true;
  }
  const send = (msg) => {
    if (!IS_EXTENSION) { toast("演示模式：安装扩展后即可自动分析真实频道"); return; }
    if (port) port.postMessage(msg); else connect();
  };

  function onMessage(m) {
    switch (m.type) {
      case "STATE":
      case "SETTINGS":
        if (m.settings) { S.settings = m.settings; fillSettings(); }
        if (m.aiStatus) S.aiStatus = m.aiStatus;
        if (m.channel) renderChannel(m.channel, m.result);
        if (m.result) setResult(m.result, true, Date.now());
        break;
      case "CHANNEL":
        S.channel = m.channel;
        if (m.settings) { S.settings = m.settings; fillSettings(); }
        if (m.aiStatus) S.aiStatus = m.aiStatus;
        renderChannel(S.channel, S.result);
        break;
      case "RESULT":
        setResult(m.result, m.fromCache, m.cachedAt);
        break;
      case "PROGRESS":
        S.progress = m;
        S.error = null;
        renderProgress();
        break;
      case "COLLECT_DETAIL":
        if (S.progress && S.progress.phase === "collect") {
          S.progress.message = m.message;
          S.progress.scanned = m.scanned;
          renderProgress();
        }
        break;
      case "ERROR":
        S.error = m.message;
        S.progress = null;
        $("#btn-refresh").classList.remove("spinning");
        renderProgress();
        if (!S.result) renderError(m.message, m.detail);
        else toast("分析未完成：" + m.message);
        break;
      case "AI_STATUS":
        S.aiStatus = m.status;
        break;
      case "NOT_YOUTUBE":
      case "NOT_CHANNEL":
        if (!S.result) renderError(m.message, "打开任意 YouTube 频道主页后，插件会自动识别并分析。");
        break;
      case "CACHE_CLEARED":
        toast("本地缓存已清空");
        break;
    }
  }

  function toast(text) {
    const el = $("#toast");
    el.textContent = text;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function setResult(result, fromCache, cachedAt) {
    S.result = result;
    S.fromCache = !!fromCache;
    S.cachedAt = cachedAt || Date.now();
    S.error = null;
    S.progress = null;
    $("#btn-refresh").classList.remove("spinning");
    $("#empty").classList.add("hidden");
    $("#content").classList.remove("hidden");
    renderChannel(result.channel || S.channel, result);
    renderStats(result);
    renderTab();
    renderProgress();
  }

  /* ------------------------------ 顶部 / 进度 ------------------------------ */
  function timeAgo(ts) {
    if (!ts) return "—";
    const d = Math.max(0, Date.now() - ts);
    if (d < 60000) return "更新于刚刚";
    if (d < 3600000) return "更新于 " + Math.floor(d / 60000) + " 分钟前";
    if (d < 86400000) return "更新于 " + Math.floor(d / 3600000) + " 小时前";
    return "更新于 " + Math.floor(d / 86400000) + " 天前";
  }
  function fmtMonth(s) {
    const v = String(s || "");
    return /^\d{4}-\d{2}/.test(v) ? v.slice(0, 7) : (v || "未确认");
  }
  function renderChannel(channel, result) {
    const ch = channel || {};
    const img = $("#ch-avatar");
    img.onerror = () => { img.src = "../icons/icon48.png"; };
    img.src = ch.avatar || "../icons/icon48.png";
    $("#ch-name").textContent = ch.title || "未识别频道";
    $("#ch-handle").textContent = ch.handle || ch.channelId || "";
    const tags = [];
    if (ch.subscriberText) tags.push(ch.subscriberText);
    if (ch.videoCountText) tags.push(ch.videoCountText);
    if (result && result.stats) tags.push("已分析 " + result.stats.analyzedVideos + " 个视频");
    if (S.aiStatus && S.aiStatus.mode === "rules+local-ai") tags.push("本地 AI 辅助");
    else tags.push("规则引擎");
    $("#ch-tags").innerHTML = tags.slice(0, 4).map((t) => `<span class="ch-tag">${esc(t)}</span>`).join("");
    const badge = $("#ch-badge");
    if (S.error) { badge.textContent = "分析未完成"; badge.className = "status-badge error"; }
    else if (S.progress) { badge.textContent = "分析中"; badge.className = "status-badge pending"; }
    else if (result) { badge.textContent = S.fromCache ? "缓存结果" : "分析完成"; badge.className = "status-badge"; }
    else { badge.textContent = "等待分析"; badge.className = "status-badge pending"; }
    $("#ch-updated").textContent = result ? timeAgo(S.cachedAt) : "首次分析自动开始";
  }
  function renderProgress() {
    const wrap = $("#progress-wrap");
    if (!S.progress) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    $("#progress-text").textContent = S.progress.message || "正在分析…";
    const pct = Math.max(0, Math.min(100, S.progress.percent || 0));
    $("#progress-pct").textContent = pct ? pct + "%" : "";
    $("#progress-bar").style.width = pct + "%";
  }
  function renderError(title, detail) {
    $("#content").classList.add("hidden");
    $("#empty").classList.remove("hidden");
    $("#empty-title").textContent = title || "暂时无法分析";
    $("#empty-desc").textContent = detail || "请刷新 YouTube 频道页后重试。";
  }

  /* ------------------------------ 数据卡 ------------------------------ */
  const STAT_ICONS = {
    car: `<svg viewBox="0 0 24 24"><path d="M3 13l2-5h14l2 5v4h-2M5 17H3v-4h18v4h-2"/><circle cx="7.5" cy="17" r="1.7"/><circle cx="16.5" cy="17" r="1.7"/></svg>`,
    person: `<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.2"/><path d="M5 20c0-3.4 3-5.6 7-5.6s7 2.2 7 5.6"/></svg>`,
    play: `<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/></svg>`,
    layers: `<svg viewBox="0 0 24 24"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5M3 16l9 5 9-5"/></svg>`,
  };
  function renderStats(r) {
    const s = r.stats || {};
    const items = [
      [STAT_ICONS.car, s.vehicles || 0, "识别车辆"],
      [STAT_ICONS.person, s.confirmedSelfVehicles || 0, "本人车辆"],
      [STAT_ICONS.play, s.partsVideos || 0, "汽配视频"],
      [STAT_ICONS.layers, s.analyzedVideos || 0, "已分析视频"],
    ];
    $("#stats").innerHTML = items.map(([ico, num, label]) => `
      <div class="stat-card"><div class="stat-ico">${ico}</div>
      <div class="stat-num">${num}</div><div class="stat-label">${label}</div></div>`).join("");
  }

  /* ------------------------------ 车辆档案 ------------------------------ */
  function relClass(v) {
    if (v.relationship && v.relationship.conflict) return "amber";
    if (v.group === "self" || v.group === "project") return "green";
    if (v.status === "pending") return "amber";
    return "gray";
  }
  function vehicleCard(v) {
    const open = S.expanded.has(v.id);
    const name = [v.year !== "未确认" ? v.year : "", v.make, v.model].filter(Boolean).join(" ");
    const thumb = v.thumbnail
      ? `<img class="v-thumb" src="${esc(v.thumbnail)}" alt="" loading="lazy" onerror="this.classList.add('placeholder');this.removeAttribute('src');this.textContent='◈'">`
      : `<div class="v-thumb placeholder">◈</div>`;
    const chips = (v.parts || []).slice(0, 6).map((p) =>
      `<span class="chip" data-parts-vehicle="${esc(v.id)}">${esc(p.categoryLabel)} (${p.videoCount})</span>`).join("");
    const partsLine = (v.parts || []).length ? `
      <div class="v-parts-line">
        <div class="v-parts-title">相关汽配内容（${v.partsVideoCount || 0} 条视频）</div>
        <div class="chip-row">${chips}</div>
      </div>` : `<div class="v-parts-line"><div class="v-parts-title">暂未识别到关联汽配视频</div></div>`;
    return `
      <div class="vehicle-card ${open ? "open" : ""}" data-vehicle="${esc(v.id)}">
        <div class="vehicle-summary">
          ${thumb}
          <div class="v-main">
            <h3 class="v-title">${esc(name)}</h3>
            <div class="v-sub">Trim: <b>${esc(v.trim)}</b>　 Engine: <b>${esc(v.engine)}</b></div>
            ${v.vehicleType ? `<div class="v-type">${esc(v.vehicleType)}</div>` : ""}
            <div class="v-meta">
              <span class="pill ${relClass(v)}">${esc(v.relationLabel)}</span>
              <span class="v-date">▣ ${fmtMonth(v.firstSeen)} 首次出现 · ${fmtMonth(v.lastSeen)} 最近</span>
              <span class="pill blue">${v.videoCount} 个视频</span>
            </div>
            ${partsLine}
          </div>
          <span class="v-arrow">›</span>
        </div>
        ${open ? vehicleDetail(v) : ""}
      </div>`;
  }
  function vehicleDetail(v) {
    const fields = [
      ["Year 年份", v.year], ["Make 品牌", v.make], ["Model 车型", v.model],
      ["Trim 子型号", v.trim], ["Engine 发动机", v.engine], ["Generation 代际", v.generation],
      ["车辆关系", v.relationLabel], ["First Seen 首次出现", v.firstSeen],
      ["Last Seen 最近出现", v.lastSeen], ["关联视频", v.videoCount + " 个"],
      ["原始证据", v.evidenceCount + " 条"], ["状态", v.status === "confirmed" ? "已确认" : (v.status === "conflict" ? "冲突待确认" : "待确认")],
    ];
    const notes = [];
    if (v.statusNote) notes.push(v.statusNote);
    if (v.relationship && v.relationship.note) notes.push(v.relationship.note);
    const evidenceHtml = (v.evidences || []).slice(0, 14).map((e) => `
      <div class="evidence">
        <div class="ev-top">
          <span class="pill ${e.source === "标题" ? "blue" : "gray"}">${esc(e.source)}</span>
          <span class="ev-src">${esc(e.publishedAt || "日期未确认")}</span>
        </div>
        <div class="ev-snippet">“${esc(e.snippet)}”</div>
        <button class="ev-link" data-open="${esc(e.url)}">▶ ${esc(e.title || e.url)}</button>
      </div>`).join("");
    const partsHtml = (v.parts || []).map((p) => `
      <div class="category-head"><span class="dot"></span>${esc(p.categoryLabel)}
        <span class="cnt">${p.videoCount} 个视频${p.products.length ? " · " + esc(p.products.slice(0, 2).join(" / ")) : ""}</span></div>
      ${p.videos.slice(0, 6).map(videoRow).join("")}`).join("");
    return `
      <div class="v-detail">
        ${notes.length ? `<div class="detail-note">⚠ ${notes.map(esc).join("；")}</div>` : ""}
        <dl class="detail-grid">${fields.map(([k, val]) =>
          `<div class="detail-item"><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join("")}</dl>
        <div class="detail-h">原始证据（标题 / 描述 / 字幕）</div>
        ${evidenceHtml || `<div class="notice">暂无可展示的原始证据</div>`}
        ${partsHtml ? `<div class="detail-h">关联汽配视频</div>${partsHtml}` : ""}
      </div>`;
  }
  function renderVehicles() {
    const r = S.result;
    const groups = r.groups || {};
    let html = "";
    for (const code of GROUP_ORDER) {
      const g = groups[code];
      if (!g || !g.vehicles.length) continue;
      const collapsed = S.collapsed.has(code);
      html += `
        <section class="group ${collapsed ? "collapsed" : ""}" data-group="${code}">
          <button class="group-head" data-toggle-group="${code}">
            <span class="g-ico">${GROUP_ICON[code] || "◈"}</span>
            <span>${esc(g.label)} <span class="g-count">(${g.vehicles.length})</span></span>
            <span class="chev">⌄</span>
          </button>
          <div class="group-body">${g.vehicles.map(vehicleCard).join("")}</div>
        </section>`;
    }
    if (!html) html = `<div class="notice">未在已分析的视频中识别到车辆。可尝试：刷新分析、增大分页页数，或确认该频道确实包含车辆相关内容。</div>`;
    $("#tab-vehicles").innerHTML = html;
  }

  /* ------------------------------ 汽配视频 ------------------------------ */
  function videoRow(p) {
    const thumb = p.thumbnail
      ? `<img class="video-thumb" src="${esc(p.thumbnail)}" alt="" loading="lazy" onerror="this.classList.add('placeholder');this.removeAttribute('src');this.textContent='▶'">`
      : `<div class="video-thumb placeholder">▶</div>`;
    return `
      <div class="video-row">
        ${thumb}
        <div class="video-info">
          <div class="video-title" data-open="${esc(p.url)}">${esc(p.title || "（标题不可用）")}</div>
          <div class="video-meta">
            <span class="pill blue">${esc(p.action || "内容展示")}</span>
            <span class="pill gray">${esc(p.publishedAt || "日期未确认")}</span>
            ${p.brand && p.brand !== "未确认" ? `<span class="pill amber">${esc(p.brand)}</span>` : ""}
          </div>
          ${p.evidence ? `<div class="video-evidence">识别证据：“${esc(p.evidence)}”</div>` : ""}
          ${p.product ? `<div class="video-evidence">识别到的产品/配件：${esc(p.product)}</div>` : ""}
        </div>
      </div>`;
  }
  function renderParts() {
    const r = S.result;
    const focus = S.partsVehicle;
    const list = focus ? (r.vehicles || []).filter((v) => v.id === focus) : (r.vehicles || []);
    let html = "";
    if (focus) {
      html += `<button class="btn ghost" id="btn-parts-back" style="margin-bottom:11px">← 返回全部车辆</button>`;
    }
    let count = 0;
    for (const v of list) {
      if (!(v.parts || []).length) continue;
      count++;
      const name = [v.year !== "未确认" ? v.year : "", v.make, v.model].filter(Boolean).join(" ");
      html += `<section class="group" data-pgroup="${esc(v.id)}">
        <button class="group-head" data-toggle-pgroup="${esc(v.id)}">
          <span class="g-ico">◈</span><span>${esc(name)} <span class="g-count">(${v.partsVideoCount || 0} 条视频)</span></span>
          <span class="chev">⌄</span>
        </button>
        <div class="group-body">`;
      for (const p of v.parts) {
        html += `<div class="category-head"><span class="dot"></span>${esc(p.categoryLabel)}
          <span class="cnt">${p.videoCount} 个视频${p.products.length ? " · " + esc(p.products.slice(0, 3).join(" / ")) : ""}</span></div>`;
        html += p.videos.slice(0, 12).map(videoRow).join("");
      }
      html += `</div></section>`;
    }
    const unlinked = (r.partsVideos || []).filter((p) => !(p.vehicleIds || []).length);
    if (unlinked.length) {
      html += `<section class="group"><button class="group-head"><span class="g-ico">◌</span>
        <span>未关联到具体车辆 <span class="g-count">(${unlinked.length})</span></span><span class="chev">⌄</span></button>
        <div class="group-body">${unlinked.slice(0, 40).map(videoRow).join("")}</div></section>`;
    }
    if (!count && !unlinked.length) html += `<div class="notice">暂未识别到汽配相关视频。</div>`;
    $("#tab-parts").innerHTML = html;
  }

  /* ------------------------------ 全部视频 ------------------------------ */
  function renderVideos() {
    const all = (S.result.videos || []);
    const q = S.videoFilter.trim().toLowerCase();
    const list = q ? all.filter((v) => (v.title || "").toLowerCase().includes(q) ||
      (v.vehicleNames || []).join(" ").toLowerCase().includes(q)) : all;
    const shown = list.slice(0, S.videoLimit);
    let html = `
      <div class="search-box"><span>⌕</span>
        <input id="video-search" type="text" placeholder="搜索视频标题或车型…" value="${esc(S.videoFilter)}">
        <span>${list.length} / ${all.length}</span>
      </div>
      <div class="notice">共采集 ${all.length} 个公开视频；其中 ${S.result.stats.videosWithDescription} 个补全了描述、
        ${S.result.stats.videosWithTranscript} 个获取到字幕。其余视频依据标题与列表摘要分析，缺失数据已如实标记。</div>`;
    html += shown.map((v) => `
      <div class="video-row" style="margin-bottom:8px">
        ${v.thumbnail ? `<img class="video-thumb" src="${esc(v.thumbnail)}" alt="" loading="lazy">` : `<div class="video-thumb placeholder">▶</div>`}
        <div class="video-info">
          <div class="video-title" data-open="${esc(v.url)}">${esc(v.title || "（标题不可用）")}</div>
          <div class="video-meta">
            <span class="pill gray">${esc(v.publishedAt || v.publishedText || "日期未确认")}</span>
            ${v.hasDescription ? `<span class="pill blue">有描述</span>` : ""}
            ${v.hasTranscript ? `<span class="pill green">有字幕</span>` : ""}
            ${!v.captionsAvailable ? `<span class="pill gray">字幕不可用</span>` : ""}
          </div>
          ${(v.vehicleNames || []).length ? `<div class="video-evidence">关联车辆：${esc(v.vehicleNames.slice(0, 3).join(" / "))}</div>` : ""}
          ${(v.categories || []).length ? `<div class="video-evidence">汽配品类：${esc(v.categories.slice(0, 4).join(" / "))}</div>` : ""}
        </div>
      </div>`).join("");
    if (list.length > shown.length) html += `<button class="btn ghost" id="btn-more-videos" style="width:100%">显示更多（还有 ${list.length - shown.length} 个）</button>`;
    if (!list.length) html += `<div class="notice">没有匹配的视频。</div>`;
    $("#tab-videos").innerHTML = html;
    const input = $("#video-search");
    if (input) {
      input.addEventListener("input", (e) => { S.videoFilter = e.target.value; S.videoLimit = 80; renderVideos(); $("#video-search").focus(); });
    }
  }

  /* ------------------------------ 分析概览 ------------------------------ */
  function renderOverview() {
    const r = S.result, s = r.stats || {}, d = r.diagnostics || {}, e = r.engine || {};
    const kv = (k, v) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`;
    const dict = e.dictionary || {};
    const mode = e.aiMode === "rules+local-ai" ? "规则引擎 + 浏览器本地 AI（无需密钥）" : "本地规则引擎（无需密钥）";
    $("#tab-overview").innerHTML = `
      <div class="notice"><b>识别引擎：</b>${esc(mode)}<br>
      ${e.aiReason ? esc(e.aiReason) : "所有分析均在本机完成，数据不上传第三方服务。"}</div>
      <div class="section-title">分析统计</div>
      <div class="kv-list">
        ${kv("实际分析视频数", s.analyzedVideos || 0)}
        ${kv("识别车辆数", s.vehicles || 0)}
        ${kv("已确认本人车辆数", s.confirmedSelfVehicles || 0)}
        ${kv("汽配相关视频数", s.partsVideos || 0)}
        ${kv("覆盖汽配品类数", s.partsCategories || 0)}
        ${kv("车辆提及次数", s.mentions || 0)}
        ${kv("补全描述的视频", s.videosWithDescription || 0)}
        ${kv("获取到字幕的视频", s.videosWithTranscript || 0)}
        ${kv("字幕/描述不可用的视频", s.videosCaptionUnavailable || 0)}
      </div>
      <div class="section-title" style="margin-top:14px">采集诊断</div>
      <div class="kv-list">
        ${kv("已读取分页数", d.pages || 0)}
        ${kv("历史分页能力", d.pagingAvailable ? "可用" : "不可用")}
        ${kv("分页密钥来源", d.apiKeyFromPage ? "来自当前公开页面（未硬编码）" : "未获取到")}
        ${kv("是否被上限截断", d.truncated ? "是 · " + (d.truncatedReason || "") : "否")}
        ${kv("采集时间", d.collectedAt ? new Date(d.collectedAt).toLocaleString("zh-CN") : "—")}
      </div>
      ${d.pagingError ? `<div class="notice warn" style="margin-top:10px">${esc(d.pagingError)}</div>` : ""}
      <div class="section-title" style="margin-top:14px">本地车型知识库</div>
      <div class="kv-list">
        ${kv("品牌", dict.makes || 0)} ${kv("车型", dict.models || 0)}
        ${kv("车型别名", dict.aliases || 0)} ${kv("Trim / 配置", dict.trims || 0)}
        ${kv("汽配品类", dict.partCategories || 0)} ${kv("已知配件品牌", dict.partBrands || 0)}
      </div>
      <div class="section-title" style="margin-top:14px">数据边界与限制</div>
      <ul class="ul">${(r.limitations || []).map((x) => `<li>${esc(x)}</li>`).join("")}
        <li>不使用任何硬编码的服务商私有 API Key；不绕过平台访问权限。</li>
        <li>不得伪造字幕、视频画面或识别结果；无法获取的数据标记为「不可用 / 未确认」。</li>
      </ul>`;
  }

  function renderTab() {
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === S.tab));
    ["vehicles", "parts", "videos", "overview"].forEach((name) => {
      $("#tab-" + name).classList.toggle("hidden", name !== S.tab);
    });
    if (!S.result) return;
    if (S.tab === "vehicles") renderVehicles();
    else if (S.tab === "parts") renderParts();
    else if (S.tab === "videos") renderVideos();
    else renderOverview();
  }

  /* ------------------------------ 设置 ------------------------------ */
  function fillSettings() {
    if (!S.settings) return;
    const map = {
      "set-maxPages": "maxPages", "set-maxVideos": "maxVideos",
      "set-enrichLimit": "enrichLimit", "set-transcriptLimit": "transcriptLimit",
      "set-cacheHours": "cacheHours",
    };
    for (const [id, key] of Object.entries(map)) {
      const el = $("#" + id);
      if (el) el.value = S.settings[key];
    }
    $("#set-useTranscript").checked = !!S.settings.useTranscript;
    $("#set-useLocalAI").checked = !!S.settings.useLocalAI;
    const note = $("#engine-note");
    if (S.aiStatus) note.textContent = "本地 AI 状态：" + S.aiStatus.state + " — " + S.aiStatus.reason;
    else note.textContent = "主链路为本地规则引擎，无需 API Key、无需联网模型。";
  }
  function openSettings() {
    fillSettings();
    $("#settings-mask").classList.remove("hidden");
    $("#settings-sheet").classList.remove("hidden");
  }
  function closeSettings() {
    $("#settings-mask").classList.add("hidden");
    $("#settings-sheet").classList.add("hidden");
  }

  /* ------------------------------ 事件 ------------------------------ */
  document.addEventListener("click", (ev) => {
    const t = ev.target;
    const open = t.closest("[data-open]");
    if (open) {
      const url = open.getAttribute("data-open");
      if (url && /^https:\/\/(www\.)?youtube\.com\//.test(url)) send({ type: "VF_OPEN_VIDEO", url });
      return;
    }
    const tab = t.closest(".tab");
    if (tab) { S.tab = tab.dataset.tab; S.partsVehicle = null; renderTab(); return; }
    const vg = t.closest("[data-toggle-group]");
    if (vg) {
      const code = vg.getAttribute("data-toggle-group");
      S.collapsed.has(code) ? S.collapsed.delete(code) : S.collapsed.add(code);
      renderVehicles(); return;
    }
    const pg = t.closest("[data-toggle-pgroup]");
    if (pg) { pg.closest(".group").classList.toggle("collapsed"); return; }
    const vc = t.closest("[data-vehicle]");
    if (vc) {
      const id = vc.getAttribute("data-vehicle");
      S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id);
      renderVehicles(); return;
    }
    const chip = t.closest("[data-parts-vehicle]");
    if (chip) {
      S.partsVehicle = chip.getAttribute("data-parts-vehicle");
      S.tab = "parts"; renderTab(); window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }
    if (t.closest("#btn-parts-back")) { S.partsVehicle = null; renderTab(); return; }
    if (t.closest("#btn-more-videos")) { S.videoLimit += 80; renderVideos(); return; }
  });

  $("#btn-refresh").addEventListener("click", () => {
    $("#btn-refresh").classList.add("spinning");
    S.error = null;
    send({ type: "VF_REFRESH" });
  });
  $("#btn-settings").addEventListener("click", openSettings);
  $("#btn-settings-close").addEventListener("click", closeSettings);
  $("#settings-mask").addEventListener("click", closeSettings);
  $("#btn-save-settings").addEventListener("click", () => {
    const num = (id, def, min, max) => {
      const n = parseInt($("#" + id).value, 10);
      return isNaN(n) ? def : Math.max(min, Math.min(max, n));
    };
    send({
      type: "VF_SETTINGS_SET",
      value: {
        maxPages: num("set-maxPages", 25, 1, 80),
        maxVideos: num("set-maxVideos", 800, 30, 2000),
        enrichLimit: num("set-enrichLimit", 60, 10, 300),
        transcriptLimit: num("set-transcriptLimit", 15, 0, 100),
        cacheHours: num("set-cacheHours", 24, 1, 168),
        useTranscript: $("#set-useTranscript").checked,
        useLocalAI: $("#set-useLocalAI").checked,
      },
    });
    toast("设置已保存，下次刷新分析时生效");
    closeSettings();
  });
  $("#btn-clear-cache").addEventListener("click", () => {
    send({ type: "VF_CLEAR_CACHE" });
    closeSettings();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !port && IS_EXTENSION) connect();
  });

  /* --------------------------- 离线演示模式 ---------------------------
   * 直接在浏览器里打开 panel.html 时用样例数据渲染完整界面，方便评审 UI。
   * 真实扩展环境（chrome.runtime.connect 存在）下完全不会执行。
   * ------------------------------------------------------------------ */
  function demoThumb(label, c1, c2) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140" viewBox="0 0 240 140">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
      <rect width="240" height="140" fill="url(#g)"/>
      <path d="M28 96h184v14H28z" fill="#ffffff" opacity=".18"/>
      <path d="M46 92l14-28a16 16 0 0 1 15-10h86a16 16 0 0 1 14 9l18 29z" fill="#f4f8ff" opacity=".92"/>
      <path d="M70 68h96l12 24H58z" fill="#2b4c86" opacity=".55"/>
      <circle cx="76" cy="98" r="13" fill="#1b2b48"/><circle cx="168" cy="98" r="13" fill="#1b2b48"/>
      <circle cx="76" cy="98" r="6" fill="#9ab2d8"/><circle cx="168" cy="98" r="6" fill="#9ab2d8"/>
      <rect x="48" y="82" width="16" height="7" rx="3" fill="#ffd166"/><rect x="180" y="82" width="16" height="7" rx="3" fill="#ffd166"/>
      <text x="120" y="130" font-size="10" fill="#eaf1ff" text-anchor="middle" font-family="sans-serif">${esc(label)}</text>
    </svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
  function loadDemo() {
    const thumbA = demoThumb("F-150 Lariat", "#2f5c9e", "#0d2547");
    const thumbB = demoThumb("Kubota RTV", "#c7471f", "#5b2410");
    const thumbC = demoThumb("John Deere 1025R", "#2f7a34", "#12401b");
    const thumbD = demoThumb("Tacoma Project", "#3c5375", "#101e33");
    const ev = (id, title, snippet, date, source) => ({
      videoId: id, title, url: "https://www.youtube.com/watch?v=" + id,
      publishedAt: date, source, snippet, confidence: 0.9,
      relation: { ownership: "self", usage: null, cues: [], conflict: false },
      thumbnail: thumbA,
    });
    const base = (o) => Object.assign({
      trim: "未确认", engine: "未确认", generation: "未确认", vehicleType: "",
      relationship: { ownership: "self", usage: null, conflict: false, cues: [], note: "" },
      relationLabel: "本人拥有", group: "self", firstSeen: "2021-03", lastSeen: "2025-10",
      videoCount: 12, evidenceCount: 8, confidence: 0.9, status: "confirmed", statusNote: "",
      thumbnail: thumbA, evidences: [], parts: [], partsVideoCount: 0, trimCandidates: [],
      possibleDuplicateOf: "",
    }, o);
    const V = [
      base({ id: "v1", year: "2021", make: "Ford", model: "F-150", trim: "Lariat", engine: "5.0L V8",
        thumbnail: thumbA, firstSeen: "2021-03", lastSeen: "2025-11", videoCount: 12, partsVideoCount: 12,
        evidences: [ev("d0000000001", "Installing LED headlights on my 2021 Ford F-150 Lariat", "Finally upgrading the headlights on my own 2021 F-150 Lariat", "2023-05-12", "标题")] }),
      base({ id: "v2", year: "未确认", make: "Kubota", model: "RTV-X1100C", vehicleType: "多功能车 / 农机",
        relationLabel: "本人使用", thumbnail: thumbB, firstSeen: "2022-06", lastSeen: "2025-10", videoCount: 6, partsVideoCount: 6 }),
      base({ id: "v3", year: "未确认", make: "John Deere", model: "1025R", vehicleType: "拖拉机 / 多功能车",
        thumbnail: thumbC, firstSeen: "2021-08", lastSeen: "2025-10", videoCount: 4, partsVideoCount: 4 }),
      base({ id: "v4", year: "1995", make: "Toyota", model: "Tacoma", group: "project",
        relationLabel: "本人拥有 · 长期改装 / 修复项目车", thumbnail: thumbD,
        relationship: { ownership: "self", usage: "project", conflict: false, cues: [], note: "" },
        firstSeen: "2020-02", lastSeen: "2025-09", videoCount: 9, partsVideoCount: 3 }),
      base({ id: "v5", year: "2019", make: "Chevrolet", model: "Silverado 1500", group: "customer",
        relationLabel: "客户车辆", relationship: { ownership: "customer", usage: null, conflict: false, cues: [], note: "" },
        thumbnail: demoThumb("Customer Silverado", "#4a5570", "#171d2c"), firstSeen: "2022-01", lastSeen: "2024-08", videoCount: 5, partsVideoCount: 2 }),
      base({ id: "v6", year: "2017", make: "Ford", model: "F-250", group: "customer",
        relationLabel: "客户车辆", relationship: { ownership: "customer", usage: null, conflict: false, cues: [], note: "" },
        thumbnail: demoThumb("F-250 Service", "#5b4a6e", "#20182e"), firstSeen: "2021-11", lastSeen: "2023-12", videoCount: 3, partsVideoCount: 1 }),
      base({ id: "v7", year: "未确认", make: "Jeep", model: "Wrangler", group: "unknown",
        relationLabel: "归属未确认", relationship: { ownership: "unknown", usage: null, conflict: false, cues: [], note: "" },
        thumbnail: demoThumb("Wrangler", "#2f6b4f", "#102d21"), status: "pending",
        statusNote: "证据不足，暂列为待确认车辆", firstSeen: "2023-04", lastSeen: "2024-02", videoCount: 2, partsVideoCount: 1 }),
      base({ id: "v8", year: "2023", make: "Ford", model: "Bronco", group: "unknown",
        relationLabel: "仅展示或评测", relationship: { ownership: "unknown", usage: "review", conflict: false, cues: [], note: "" },
        thumbnail: demoThumb("Bronco Review", "#7a5a2e", "#2e2110"), status: "pending",
        firstSeen: "2023-09", lastSeen: "2023-09", videoCount: 1, partsVideoCount: 0 }),
    ];
    const catMap = [
      ["led_headlight", "LED 大灯灯泡", 3], ["fog_light", "雾灯", 2],
      ["battery_electrical", "电瓶及电气系统", 2], ["wheels_tires", "轮胎及轮毂", 2],
      ["exterior_accessory", "外饰配件", 3], ["offroad_light", "越野灯 / 工作灯 / 灯条", 2],
      ["detailing", "汽车清洁及养护用品", 1], ["tools", "汽车维修工具", 2],
      ["suspension", "悬挂系统", 1], ["interior_accessory", "内饰配件", 1],
      ["brake_light", "刹车灯", 1], ["other", "其他汽车配件", 1],
    ];
    const partsVideos = [];
    V.forEach((v, vi) => {
      const start = vi % 4;
      catMap.slice(start, start + 4).forEach(([cid, label], ci) => {
        const vid = "demo" + String(vi * 10 + ci).padStart(6, "0");
        const row = {
          categoryId: cid, categoryLabel: label,
          matchWords: [label], product: ci % 3 === 0 ? "Diode Dynamics " + label : label,
          brand: ci % 3 === 0 ? "Diode Dynamics" : "未确认",
          action: ["安装 / 改装", "测评", "维修", "对比"][ci % 4],
          actionCode: ["install", "review", "repair", "compare"][ci % 4],
          evidence: "Original title/description snippet used as recognition evidence",
          videoId: vid,
          title: ["Installing LED headlight bulbs on my " + v.make + " " + v.model,
                  "Fog light upgrade and review",
                  "Replacing the tail lights and wiring",
                  "Comparing LED bulbs H11 vs 9005"][ci % 4],
          url: "https://www.youtube.com/watch?v=" + vid,
          publishedAt: ["2025-11-20", "2025-06-11", "2024-09-03", "2023-05-12"][ci % 4],
          thumbnail: v.thumbnail, vehicleIds: [v.id],
        };
        partsVideos.push(row);
        let p = v.parts.find((x) => x.categoryId === cid);
        if (!p) { p = { categoryId: cid, categoryLabel: label, videoCount: 0, products: [], videos: [] }; v.parts.push(p); }
        p.videoCount++; p.videos.push(row);
      });
      v.partsVideoCount = new Set(v.parts.flatMap((p) => p.videos.map((x) => x.videoId))).size;
      if (!v.evidences.length) v.evidences = [ev("demo" + String(vi).padStart(6, "0"),
        "Working on the " + v.make + " " + v.model,
        "my " + v.make + " " + v.model + " in the shop", "2024-01-01", "标题")];
    });
    const groups = {};
    for (const [code, label] of Object.entries({ self: "本人车辆", project: "项目车辆", family: "家人 / 朋友车辆", customer: "客户车辆", review: "仅展示 / 评测", unknown: "其他 / 未确认车辆" })) {
      groups[code] = { label, icon: "◈", order: 1, vehicles: V.filter((v) => v.group === code) };
    }
    const titles = [
      "Installing LED headlight bulbs on my 2021 Ford F-150 Lariat",
      "Fog light upgrade - Diode Dynamics SS3 review",
      "Kubota RTV-X1100C work light install",
      "John Deere 1025R oil change and filter service",
      "1995 Toyota Tacoma project part 12 - lift kit",
      "Customer Silverado tail light replacement",
      "Comparing H11 vs 9005 LED bulbs",
      "Best jump starter for trucks - NOCO vs Viair",
    ];
    const videos = Array.from({ length: 128 }, (_, i) => ({
      videoId: "demoV" + String(i).padStart(6, "0"),
      title: titles[i % titles.length] + (i > 7 ? " #" + (i + 1) : ""),
      url: "https://www.youtube.com/watch?v=demoV" + String(i).padStart(6, "0"),
      thumbnail: [thumbA, thumbB, thumbC, thumbD][i % 4],
      publishedAt: "202" + (i % 6) + "-" + String((i % 12) + 1).padStart(2, "0") + "-" + String((i % 27) + 1).padStart(2, "0"),
      publishedText: "2 years ago", viewText: "12K views",
      hasDescription: i % 3 === 0, hasTranscript: i % 9 === 0, captionsAvailable: i % 4 === 0,
      detailStatus: i % 9 === 0 ? "ok" : "not_fetched",
      categories: i % 3 === 0 ? ["LED 大灯灯泡"] : [],
      vehicleNames: i % 2 === 0 ? ["2021 Ford F-150"] : [],
    }));
    const result = {
      schemaVersion: 1,
      channel: { channelId: "UCdemo0000000000000000", title: "Brothers Stump Grinding",
        handle: "@BrothersStumpGrinding", avatar: "../icons/icon128.png",
        subscriberText: "128K subscribers", videoCountText: "128 videos" },
      analyzedAt: new Date().toISOString(),
      stats: { analyzedVideos: 128, vehicles: 8, confirmedSelfVehicles: 3, partsVideos: 42,
        partsCategories: 12, videosWithDescription: 60, videosWithTranscript: 15,
        videosCaptionUnavailable: 53, mentions: 214 },
      groups, vehicles: V, partsVideos, videos,
      diagnostics: { pages: 7, pagingAvailable: true, pagingError: "", apiKeyFromPage: true,
        truncated: false, truncatedReason: "", collectedAt: new Date().toISOString(),
        sourceUrl: "https://www.youtube.com/channel/UCdemo0000000000000000/videos" },
      engine: { dictionary: { makes: 70, models: 408, aliases: 949, trims: 456, partCategories: 21, partBrands: 96 },
        aiMode: "rules", aiReason: "演示数据：主链路为本地规则引擎，无需 API Key。", schemaVersion: 1 },
      limitations: [
        "演示模式使用本地样例数据，安装扩展后会自动分析真实 YouTube 频道",
        "视频发布时间多由页面相对文本推算，为近似日期，非精确发布时间戳",
        "未提供视频画面识别：缩略图仅作展示，不用于推断车型或配件",
        "未确认字段表示原文无明确证据，插件不会根据常见配置自行补全",
      ],
    };
    S.settings = { maxPages: 25, maxVideos: 800, enrichLimit: 60, transcriptLimit: 15,
      useTranscript: true, useLocalAI: false, cacheHours: 24 };
    S.aiStatus = { state: "unsupported", mode: "rules", reason: "当前 Chrome 未提供内置 Prompt API，已使用本地规则引擎。" };
    fillSettings();
    setResult(result, false, Date.now());
    $("#ch-updated").textContent = "演示数据（样例）";
  }

  if (IS_EXTENSION) connect(); else loadDemo();
})();
