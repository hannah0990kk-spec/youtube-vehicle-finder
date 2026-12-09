/* =========================================================================
 * lib/yt.js — YouTube 公开页面数据解析
 *
 * 设计原则：
 * 1. 不使用任何私有 / 硬编码 API Key。所有请求都发往用户当前已登录（或匿名）
 *    可公开访问的 youtube.com 页面与页面自身使用的 innertube browse 端点，
 *    key / context / visitorData 均从「当次请求返回的公开页面 HTML」里读取。
 * 2. 不做任何绕过访问权限的事：不破解签名、不伪造字幕、不访问非公开内容。
 * 3. 所有解析都用「递归遍历 + 按 key 名取值」，避免依赖某一种固定的
 *    ytInitialData 结构（YouTube 会频繁在 videoRenderer / lockupViewModel 间切换）。
 * 4. 本文件是纯 classic script，可被 Service Worker(importScripts)、
 *    Content Script、Side Panel 共用。
 * ========================================================================= */
(function () {
  "use strict";
  const VF = (globalThis.VF = globalThis.VF || {});
  const Y = (VF.yt = {});

  /* ------------------------------ 基础工具 ------------------------------ */

  /** 从 start 起找到第一个完整的 {...} JSON 对象（正确处理字符串与转义） */
  function sliceJsonObject(text, start) {
    const begin = text.indexOf("{", start);
    if (begin < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = begin; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
      } else {
        if (c === '"') inStr = true;
        else if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (depth === 0) return text.slice(begin, i + 1);
        }
      }
    }
    return null;
  }

  /** 找到 `marker` 之后第一处 JSON 对象并解析。marker 形如 'var ytInitialData =' */
  function parseAssignment(html, marker) {
    const idx = html.indexOf(marker);
    if (idx < 0) return null;
    const raw = sliceJsonObject(html, idx + marker.length);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  /** 深度遍历对象（带循环保护），回调 (node, key, parent) */
  function walk(node, cb, seen, depth) {
    if (!node || typeof node !== "object" || depth > 40) return;
    seen = seen || new WeakSet();
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item, cb, seen, (depth || 0) + 1);
      return;
    }
    for (const k of Object.keys(node)) {
      cb(node, k);
      walk(node[k], cb, seen, (depth || 0) + 1);
    }
  }

  function text(v) {
    if (v == null) return "";
    if (typeof v === "string") return v;
    if (typeof v === "number") return String(v);
    if (v.simpleText) return String(v.simpleText);
    if (v.content && typeof v.content === "string") return v.content;
    if (Array.isArray(v.runs)) return v.runs.map((r) => r.text || "").join("");
    return "";
  }

  /* --------------------------- 页面级数据提取 --------------------------- */

  /** 从 HTML 中解析 ytInitialData（兼容 var / window["..."] / ytcfg 注入等多种写法） */
  Y.parseInitialData = function (html) {
    const markers = [
      "var ytInitialData =",
      "window[\"ytInitialData\"] =",
      "ytInitialData =",
      "\"ytInitialData\":",
    ];
    for (const m of markers) {
      const d = parseAssignment(html, m);
      if (d) return d;
    }
    return null;
  };

  /** 从 HTML 中解析 ytInitialPlayerResponse（watch 页） */
  Y.parsePlayerResponse = function (html) {
    const markers = [
      "var ytInitialPlayerResponse =",
      "ytInitialPlayerResponse =",
      "\"ytInitialPlayerResponse\":",
      "ytInitialPlayerResponse\":",
    ];
    for (const m of markers) {
      const d = parseAssignment(html, m);
      if (d && (d.videoDetails || d.captions)) return d;
    }
    // 某些页面把 playerResponse 塞在大 JSON 里
    const idx = html.indexOf("\"playerResponse\":");
    if (idx > 0) {
      const d = parseAssignment(html, "playerResponse\":");
      if (d && d.videoDetails) return d;
    }
    return null;
  };

  /**
   * 读取页面 ytcfg.set({...}) 中的公开客户端配置。
   * 这些值来自页面本身，不是我们硬编码的密钥。
   */
  Y.parseClientConfig = function (html) {
    let key = "", visitorData = "", clientVersion = "", hl = "en", gl = "US";
    const km = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
    if (km) key = km[1];
    const vm = html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/);
    if (vm) visitorData = vm[1];
    const cvm = html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
    if (cvm) clientVersion = cvm[1];
    const hm = html.match(/"HL"\s*:\s*"([^"]+)"/);
    if (hm) hl = hm[1];
    const gm = html.match(/"GL"\s*:\s*"([^"]+)"/);
    if (gm) gl = gm[1];
    // 从 ytcfg.set 的 INNERTUBE_CONTEXT 里补齐（更可靠）
    const ctxRaw = parseAssignment(html, "\"INNERTUBE_CONTEXT\":");
    const ctx = ctxRaw || null;
    const client = ctx && ctx.client ? ctx.client : null;
    if (client) {
      if (!clientVersion && client.clientVersion) clientVersion = client.clientVersion;
      if (client.hl) hl = client.hl;
      if (client.gl) gl = client.gl;
      if (client.visitorData) visitorData = client.visitorData;
    }
    return {
      apiKey: key,
      clientName: "WEB",
      clientVersion: clientVersion || "2.20250312.04.00",
      hl, gl, visitorData,
      usable: !!key,
    };
  };

  /** 构造 browse 请求所需的 context（与页面自身一致） */
  Y.buildContext = function (cfg) {
    const client = {
      clientName: "WEB",
      clientVersion: cfg.clientVersion,
      hl: cfg.hl,
      gl: cfg.gl,
    };
    if (cfg.visitorData) client.visitorData = cfg.visitorData;
    return { client };
  };

  /* ---------------------------- 频道元信息 ---------------------------- */

  /**
   * 从 ytInitialData / HTML 提取频道元信息。
   * 同时兼容 c4TabbedHeaderRenderer / pageHeaderViewModel / channelMetadataRenderer。
   */
  Y.extractChannelMeta = function (data, html, url) {
    const out = {
      channelId: "", title: "", avatar: "", handle: "",
      subscriberText: "", videoCountText: "", description: "", url: url || "",
    };
    // URL 里的 /channel/UCxxxx 最可靠
    const m = (url || "").match(/\/channel\/(UC[\w-]{20,})/);
    if (m) out.channelId = m[1];

    const found = {};
    walk(data, (node, key) => {
      if (!found.meta && key === "channelMetadataRenderer" && node[key]) {
        found.meta = node[key];
      }
      if (!found.header && key === "c4TabbedHeaderRenderer" && node[key]) found.header = node[key];
      if (!found.pageHeader && key === "pageHeaderViewModel" && node[key]) found.pageHeader = node[key];
      if (!found.micro && key === "microformatDataRenderer" && node[key]) found.micro = node[key];
    });

    if (found.meta) {
      const mm = found.meta;
      out.channelId = mm.externalId || out.channelId;
      out.title = text(mm.title) || out.title;
      out.description = text(mm.description) || out.description;
      const av = mm.avatar && mm.avatar.thumbnails;
      if (av && av.length) out.avatar = normalizeThumb(av[av.length - 1].url || av[0].url || "");
    }
    if (found.header && !out.title) {
      out.title = text(found.header.title) || out.title;
      out.channelId = (found.header.channelId || out.channelId);
      const av = found.header.avatar && found.header.avatar.thumbnails;
      if (av && av.length && !out.avatar) out.avatar = normalizeThumb(av[av.length - 1].url);
      if (found.header.subscriberCountText) out.subscriberText = text(found.header.subscriberCountText);
    }
    if (found.micro && !out.title) out.title = text(found.micro.title) || "";

    if (html && !out.channelId) {
      const cm = html.match(/"externalId"\s*:\s*"(UC[\w-]{20,})"/) ||
                 html.match(/"channelId"\s*:\s*"(UC[\w-]{20,})"/) ||
                 html.match(/<meta\s+itemprop="channelId"\s+content="(UC[\w-]{20,})"/);
      if (cm) out.channelId = cm[1];
    }
    if (html) {
      if (!out.title) {
        const tm = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/);
        if (tm) out.title = decodeEntities(tm[1]);
      }
      if (!out.avatar) {
        const im = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/);
        if (im) out.avatar = normalizeThumb(decodeEntities(im[1]));
      }
      const sm = html.match(/"subscriberCountText"\s*:\s*\{[^}]*?"simpleText"\s*:\s*"([^"]+)"/);
      if (sm) out.subscriberText = sm[1];
      const vm = html.match(/"videosCountText"\s*:\s*\{[^}]*?"simpleText"\s*:\s*"([^"]+)"/);
      if (vm) out.videoCountText = vm[1];
    }
    const hm = (url || "").match(/\/(@[\w.\-_%]+)/);
    if (hm) out.handle = decodeURIComponent(hm[1]);
    return out;
  };

  function decodeEntities(s) {
    return String(s || "")
      .replace(/&amp;/g, "&").replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  }

  /* ------------------------------ 视频列表 ------------------------------ */

  function normalizeThumb(src) {
    if (!src) return "";
    let s = String(src);
    if (s.indexOf("//") === 0) s = "https:" + s;       // 协议相对 URL
    return s.replace(/^http:\/\//, "https://");
  }

  function fromVideoRenderer(v) {
    const vid = v.videoId;
    if (!vid) return null;
    const thumbs = (v.thumbnail && v.thumbnail.thumbnails) || [];
    return {
      videoId: vid,
      title: text(v.title) || "",
      publishedText: text(v.publishedTimeText) || "",
      viewText: text(v.viewCountText) || "",
      descriptionSnippet: text(v.descriptionSnippet || v.detailedMetadataSnippets) || "",
      thumbnail: normalizeThumb(thumbs.length ? thumbs[thumbs.length - 1].url : ""),
      durationText: text(v.lengthText) || "",
      ownerText: text(v.ownerText) || "",
    };
  }

  function fromGridVideoRenderer(v) {
    const r = fromVideoRenderer(v);
    if (r) return r;
    return null;
  }

  /** YouTube 2024+ 的 lockupViewModel 结构 */
  function fromLockup(v) {
    const id = v.contentId || (v.contentMetadataViewModel && v.contentMetadataViewModel.videoId);
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    const md = (v.metadata && v.metadata.lockupMetadataViewModel) || {};
    const title = text(md.title) || "";
    let publishedText = "", viewText = "", ownerText = "";
    const rows = (md.metadata && md.metadata.contentMetadataViewModel &&
                  md.metadata.contentMetadataViewModel.metadataRows) || [];
    const parts = [];
    for (const row of rows) {
      const mp = row.metadataParts || [];
      for (const p of mp) {
        const t = text(p.text) || "";
        if (t) parts.push(t);
      }
    }
    for (const p of parts) {
      if (/\bago\b|\d{4}|Premiered|Streamed|hour|day|week|month|year/i.test(p) && !publishedText) publishedText = p;
      else if (/views|watching/i.test(p) && !viewText) viewText = p;
      else if (!ownerText) ownerText = p;
    }
    // 缩略图：新版在 contentImage / thumbnailViewModel
    let thumb = "";
    const img = (v.contentImage && v.contentImage.thumbnailViewModel) ||
                (v.thumbnail && v.thumbnail.thumbnailViewModel) || null;
    if (img && img.image && Array.isArray(img.image.sources) && img.image.sources.length) {
      thumb = img.image.sources[img.image.sources.length - 1].url;
    }
    if (!thumb) {
      walk(v, (node, key) => {
        if (!thumb && key === "thumbnails" && Array.isArray(node.thumbnails) && node.thumbnails.length) {
          thumb = node.thumbnails[node.thumbnails.length - 1].url;
        }
      });
    }
    return {
      videoId: id,
      title,
      publishedText,
      viewText,
      descriptionSnippet: text(md.description) || "",
      thumbnail: normalizeThumb(thumb),
      durationText: "",
      ownerText,
    };
  }

  /** 从任意 ytInitialData / continuation 响应里提取视频条目 */
  Y.extractVideos = function (data) {
    const out = [];
    const seen = new Set();
    walk(data, (node, key) => {
      if (key === "videoRenderer" && node[key] && node[key].videoId) {
        const v = fromVideoRenderer(node[key]);
        if (v && !seen.has(v.videoId)) { seen.add(v.videoId); out.push(v); }
      } else if (key === "gridVideoRenderer" && node[key] && node[key].videoId) {
        const v = fromGridVideoRenderer(node[key]);
        if (v && !seen.has(v.videoId)) { seen.add(v.videoId); out.push(v); }
      } else if (key === "lockupViewModel" && node[key] && node[key].contentId) {
        const v = fromLockup(node[key]);
        if (v && !seen.has(v.videoId)) { seen.add(v.videoId); out.push(v); }
      }
    });
    return out;
  };

  /** 提取下一页 continuation token（优先取 richGrid 末尾的 continuationItemRenderer） */
  Y.extractContinuation = function (data) {
    const candidates = [];
    walk(data, (node, key) => {
      if (key === "continuationItemRenderer" && node[key]) {
        const ep = node[key].continuationEndpoint;
        const cmd = ep && ep.continuationCommand;
        if (cmd && cmd.token) candidates.push({ token: cmd.token, preferred: true });
      }
      if (key === "continuationCommand" && node[key] && node[key].token) {
        candidates.push({ token: node[key].token, preferred: false });
      }
    });
    const preferred = candidates.filter((c) => c.preferred);
    const pick = preferred.length ? preferred[preferred.length - 1] : candidates[candidates.length - 1];
    return pick ? pick.token : "";
  };

  /** 从 watch 页 player response 里取描述与字幕轨 */
  Y.extractVideoDetails = function (player, videoId) {
    const out = {
      videoId,
      title: "",
      description: "",
      author: "",
      channelId: "",
      captionsAvailable: false,
      captionTracks: [],
      status: "ok",
    };
    if (!player) { out.status = "unavailable"; return out; }
    const vd = player.videoDetails || {};
    out.title = vd.title || "";
    out.description = vd.shortDescription || "";
    out.author = vd.author || "";
    out.channelId = vd.channelId || "";
    if (vd.isPrivate) out.status = "private";
    const tracks = player.captions &&
      player.captions.playerCaptionsTracklistRenderer &&
      player.captions.playerCaptionsTracklistRenderer.captionTracks;
    if (Array.isArray(tracks) && tracks.length) {
      out.captionsAvailable = true;
      out.captionTracks = tracks
        .filter((t) => t.baseUrl)
        .map((t) => ({
          baseUrl: t.baseUrl,
          lang: (t.languageCode || "").toLowerCase(),
          name: text(t.name) || t.languageCode || "",
          kind: t.kind || "",
        }));
    }
    if (player.playabilityStatus && player.playabilityStatus.status !== "OK" && !out.description) {
      out.status = player.playabilityStatus.status || "unavailable";
    }
    return out;
  };

  /** 解析 YouTube 官方 json3 字幕为纯文本（只使用页面给出的公开字幕 URL） */
  Y.parseTranscriptJson3 = function (json) {
    if (!json || !Array.isArray(json.events)) return "";
    const chunks = [];
    for (const ev of json.events) {
      if (!ev.segs) continue;
      const line = ev.segs.map((s) => String(s.utf8 || "").replace(/[\r\n]+/g, " ")).join("").trim();
      if (line && !/^\[[^\]]*\]$/.test(line)) chunks.push(line);
    }
    return chunks.join(" ").replace(/\s{2,}/g, " ").slice(0, 60000);
  };

  /** 解析 xml 字幕（servo / ttml 兼容） */
  Y.parseTranscriptXml = function (xml) {
    if (!xml || xml.indexOf("<") !== 0) return "";
    const out = [];
    const re = /<text[^>]*>([\s\S]*?)<\/text>/g;
    let m;
    while ((m = re.exec(xml))) {
      out.push(decodeEntities(m[1].replace(/<[^>]+>/g, " ")).trim());
    }
    return out.join(" ").replace(/\s{2,}/g, " ").slice(0, 60000);
  };

  /* ------------------------------ 时间解析 ------------------------------ */

  /** 把 "3 days ago" / "Jun 5, 2021" / "Streamed 2 years ago" 转成 ISO 日期 */
  Y.parsePublishedText = function (raw, nowMs) {
    const now = nowMs ? new Date(nowMs) : new Date();
    const s = String(raw || "").trim();
    if (!s) return "";
    // 绝对日期：Jun 5, 2021 / 5 Jun 2021 / 2021-06-05
    const abs = s.match(/\b([A-Z][a-z]{2,8})\s+(\d{1,2}),?\s+(\d{4})\b/) ||
                s.match(/\b(\d{1,2})\s+([A-Z][a-z]{2,8})\s+(\d{4})\b/) ||
                s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (abs) {
      const d = new Date(s.replace(/^(Streamed|Premiered|Published)\s*/i, ""));
      if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
    const m = s.match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/i);
    if (m) {
      const n = parseInt(m[1], 10);
      const unit = m[2].toLowerCase();
      const d = new Date(now.getTime());
      if (unit === "second") d.setSeconds(d.getSeconds() - n);
      else if (unit === "minute") d.setMinutes(d.getMinutes() - n);
      else if (unit === "hour") d.setHours(d.getHours() - n);
      else if (unit === "day") d.setDate(d.getDate() - n);
      else if (unit === "week") d.setDate(d.getDate() - n * 7);
      else if (unit === "month") d.setMonth(d.getMonth() - n);
      else if (unit === "year") d.setFullYear(d.getFullYear() - n);
      return d.toISOString().slice(0, 10);
    }
    return "";
  };

  Y.walk = walk;
  Y.text = text;
  Y.decodeEntities = decodeEntities;
  Y.sliceJsonObject = sliceJsonObject;
})();
