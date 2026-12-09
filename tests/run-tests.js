/* =========================================================================
 * tests/run-tests.js — 离线结构测试（无需网络）
 *
 * 这些测试用「与 YouTube 真实 ytInitialData / lockupViewModel /
 * ytInitialPlayerResponse / json3 字幕一致的合成结构」验证解析与识别链路。
 * 由于本开发环境无法访问 youtube.com，真机联网验收需在可上网的 Chrome 中执行，
 * 步骤见 README「验收清单」。
 *
 * 运行：node tests/run-tests.js
 * ========================================================================= */
"use strict";
const path = require("path");
const root = path.join(__dirname, "..");
require(path.join(root, "lib", "yt.js"));
require(path.join(root, "lib", "dict.js"));
require(path.join(root, "lib", "analyzer.js"));

const VF = globalThis.VF;
let passed = 0, failed = 0;
function ok(cond, label, extra) {
  if (cond) { passed++; console.log("  ✓ " + label); }
  else { failed++; console.log("  ✗ " + label + (extra ? " → " + extra : "")); }
}
function section(name) { console.log("\n" + name); }

/* ---------------------- 构造模拟的 YouTube 页面数据 ---------------------- */
function videoRenderer(id, title, published, views, snippet) {
  return {
    richItemRenderer: {
      content: {
        videoRenderer: {
          videoId: id,
          title: { runs: [{ text: title }] },
          publishedTimeText: { simpleText: published },
          viewCountText: { simpleText: views },
          descriptionSnippet: snippet ? { runs: [{ text: snippet }] } : undefined,
          thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg" }] },
        },
      },
    },
  };
}
function lockup(id, title, views, published) {
  return {
    richItemRenderer: {
      content: {
        lockupViewModel: {
          contentId: id,
          metadata: {
            lockupMetadataViewModel: {
              title: { content: title },
              metadata: {
                contentMetadataViewModel: {
                  metadataRows: [
                    { metadataParts: [{ text: { content: views } }] },
                    { metadataParts: [{ text: { content: published } }] },
                  ],
                },
              },
            },
          },
          contentImage: {
            thumbnailViewModel: {
              image: { sources: [{ url: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" }] },
            },
          },
        },
      },
    },
  };
}
function continuationItem(token) {
  return { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } };
}

const CHANNEL_ID = "UCabcdefghijklmnopqrstu"; // 22 chars after UC? 仅用于结构测试
const initialData = {
  metadata: {
    channelMetadataRenderer: {
      externalId: CHANNEL_ID,
      title: "Brothers Truck & Equipment",
      description: "Truck builds, work lights and equipment repairs.",
      avatar: { thumbnails: [{ url: "https://yt3.ggpht.com/avatar-small.jpg" }, { url: "https://yt3.ggpht.com/avatar-large.jpg" }] },
    },
  },
  contents: {
    twoColumnBrowseResultsRenderer: {
      tabs: [{
        tabRenderer: {
          selected: true,
          content: {
            richGridRenderer: {
              contents: [
                videoRenderer("vid00000001", "Installing LED headlights on my 2021 Ford F-150 Lariat", "3 years ago", "120K views", "Upgrading my truck"),
                videoRenderer("vid00000002", "1995 Toyota Tacoma project part 12", "4 years ago", "88K views", ""),
                videoRenderer("vid00000003", "Customer 2019 Chevy Silverado brake light fix", "5 years ago", "42K views", ""),
                continuationItem("TOKEN_PAGE_2"),
              ],
            },
          },
        },
      }],
    },
  },
};

const pageHtml = `<!doctype html><html><head>
<link rel="canonical" href="https://www.youtube.com/channel/${CHANNEL_ID}">
<meta property="og:title" content="Brothers Truck &amp; Equipment">
<meta property="og:image" content="https://yt3.ggpht.com/og-avatar.jpg">
</head><body><script>
ytcfg.set({"INNERTUBE_API_KEY":"AIzaSyFAKE_KEY_READ_FROM_PUBLIC_PAGE","INNERTUBE_CLIENT_VERSION":"2.20250312.04.00","INNERTUBE_CONTEXT":{"client":{"clientName":"WEB","clientVersion":"2.20250312.04.00","hl":"en","gl":"US","visitorData":"CgtAbc123"}},"VISITOR_DATA":"CgtAbc123","HL":"en","GL":"US"});
var ytInitialData = ${JSON.stringify(initialData)};
</script></body></html>`;

const continuationResponse = {
  onResponseReceivedActions: [{
    appendContinuationItemsAction: {
      continuationItems: [
        lockup("vid00000004", "Kubota RTV-X1100C LED work light upgrade", "15K views", "2 years ago"),
        lockup("vid00000005", "John Deere 1025R oil change", "9K views", "3 years ago"),
        continuationItem("TOKEN_PAGE_3"),
      ],
    },
  }],
};

const watchHtml = `<!doctype html><html><body><script>
var ytInitialPlayerResponse = ${JSON.stringify({
  videoDetails: {
    videoId: "vid00000001",
    title: "Installing LED headlights on my 2021 Ford F-150 Lariat",
    shortDescription: "Today we install Diode Dynamics SS3 fog lights on my own 2021 F-150 Lariat 5.0L V8.",
    author: "Brothers Truck & Equipment",
    channelId: CHANNEL_ID,
  },
  playabilityStatus: { status: "OK" },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [{
        baseUrl: "https://www.youtube.com/api/timedtext?v=vid00000001&lang=en&fmt=srv3",
        languageCode: "en",
        name: { simpleText: "English" },
        kind: "asr",
      }],
    },
  },
})};
</script></body></html>`;

const transcriptJson3 = {
  events: [
    { segs: [{ utf8: "Today we're installing " }, { utf8: "LED headlights on my 2021 F-150." }] },
    { segs: [{ utf8: "[Music]" }] },
    { segs: [{ utf8: "This is my own truck, bought it last year." }] },
  ],
};

/* ------------------------------ 测试 1：解析层 ------------------------------ */
section("1) YouTube 页面解析（ytInitialData / ytcfg / continuation / watch / 字幕）");
const data = VF.yt.parseInitialData(pageHtml);
ok(!!data, "能从 HTML 中解析 ytInitialData");
const cfg = VF.yt.parseClientConfig(pageHtml);
ok(cfg.usable && cfg.apiKey === "AIzaSyFAKE_KEY_READ_FROM_PUBLIC_PAGE", "从公开页面读取 innertube 客户端配置（非硬编码）", cfg.apiKey);
ok(cfg.clientVersion === "2.20250312.04.00" && cfg.visitorData === "CgtAbc123", "clientVersion / visitorData 来自页面");
const meta = VF.yt.extractChannelMeta(data, pageHtml, "https://www.youtube.com/channel/" + CHANNEL_ID + "/videos");
ok(meta.channelId === CHANNEL_ID, "提取频道 ID", meta.channelId);
ok(meta.title === "Brothers Truck & Equipment", "提取频道名称", meta.title);
ok(/avatar-large/.test(meta.avatar), "提取频道头像");
const v1 = VF.yt.extractVideos(data);
ok(v1.length === 3, "videoRenderer 结构提取 3 个视频", String(v1.length));
ok(v1[0].title.indexOf("2021 Ford F-150") >= 0, "提取视频标题");
ok(v1[0].publishedText === "3 years ago", "提取发布时间文本");
ok(/i.ytimg.com/.test(v1[0].thumbnail), "提取公开缩略图");
const token1 = VF.yt.extractContinuation(data);
ok(token1 === "TOKEN_PAGE_2", "提取第一页 continuation token", token1);
const ctx = VF.yt.buildContext(cfg);
ok(ctx.client.clientName === "WEB" && ctx.client.visitorData === "CgtAbc123", "构造与页面一致的 browse context");
const v2 = VF.yt.extractVideos(continuationResponse);
ok(v2.length === 2, "lockupViewModel（新版结构）提取 2 个视频", String(v2.length));
ok(v2[0].videoId === "vid00000004" && /Kubota/.test(v2[0].title), "新版结构标题与 videoId 正确");
ok(v2[0].publishedText === "2 years ago", "新版结构发布时间正确");
ok(VF.yt.extractContinuation(continuationResponse) === "TOKEN_PAGE_3", "续页 token 提取");
const player = VF.yt.parsePlayerResponse(watchHtml);
const wd = VF.yt.extractVideoDetails(player, "vid00000001");
ok(/Diode Dynamics/.test(wd.description), "从 watch 页提取完整描述");
ok(wd.captionsAvailable && wd.captionTracks.length === 1, "识别公开字幕轨");
const transcript = VF.yt.parseTranscriptJson3(transcriptJson3);
ok(/my 2021 F-150/.test(transcript) && !/\[Music\]/.test(transcript), "json3 字幕解析并过滤标签");
ok(VF.yt.parsePublishedText("3 years ago", Date.UTC(2026, 11, 8)).startsWith("2023"), "相对发布时间转 ISO 日期");
ok(VF.yt.parsePublishedText("Jun 5, 2021").startsWith("2021-06"), "绝对日期解析");
ok(VF.yt.parsePublishedText("不可用") === "", "无法解析的时间返回空（不伪造）");

/* ------------------------------ 测试 2：识别层 ------------------------------ */
section("2) 车辆实体识别 / 关系 / 去重 / 汽配归类");
const videos = [
  { videoId: "vid00000001", title: "Installing LED headlight bulbs on my 2021 Ford F-150 Lariat 5.0L V8", url: "https://www.youtube.com/watch?v=vid00000001", publishedAt: "2023-05-12", publishedText: "3 years ago", thumbnail: "https://i.ytimg.com/vi/vid00000001/hqdefault.jpg" },
  { videoId: "vid00000002", title: "Upgrading fog lights on my F-150", url: "https://www.youtube.com/watch?v=vid00000002", publishedAt: "2024-02-02" },
  { videoId: "vid00000003", title: "1995 Toyota Tacoma project part 12 - suspension lift kit", url: "https://www.youtube.com/watch?v=vid00000003", publishedAt: "2022-06-01" },
  { videoId: "vid00000004", title: "Customer 2019 Chevy Silverado 1500 brake light replacement", url: "https://www.youtube.com/watch?v=vid00000004", publishedAt: "2021-08-03" },
  { videoId: "vid00000005", title: "Kubota RTV-X1100C LED work light upgrade on my utility vehicle", url: "https://www.youtube.com/watch?v=vid00000005", publishedAt: "2022-06-06" },
  { videoId: "vid00000006", title: "John Deere 1025R maintenance - oil change and filters", url: "https://www.youtube.com/watch?v=vid00000006", publishedAt: "2021-08-08" },
  { videoId: "vid00000007", title: "Review: 2023 Ford Bronco Raptor test drive", url: "https://www.youtube.com/watch?v=vid00000007", publishedAt: "2023-09-09" },
  { videoId: "vid00000008", title: "My wife's 2018 Jeep Wrangler Sahara gets new all terrain tires", url: "https://www.youtube.com/watch?v=vid00000008", publishedAt: "2020-04-04" },
  { videoId: "vid00000009", title: "2021 Ford F-150 Platinum ceramic coating and detail", url: "https://www.youtube.com/watch?v=vid00000009", publishedAt: "2025-11-20" },
  { videoId: "vid00000010", title: "NOCO jump starter review on the Tacoma", url: "https://www.youtube.com/watch?v=vid00000010", publishedAt: "2024-03-03" },
  { videoId: "vid00000011", title: "Comparing LED headlight bulbs H11 vs 9005", url: "https://www.youtube.com/watch?v=vid00000011", publishedAt: "2022-01-01" },
  { videoId: "vid00000012", title: "Baja Designs light bar install on my Bronco", url: "https://www.youtube.com/watch?v=vid00000012", publishedAt: "2024-07-07" },
];
const details = {
  vid00000001: { description: "Today we install Diode Dynamics SS3 fog lights on my own 2021 F-150 Lariat 5.0L V8.", transcript, captionsAvailable: true, status: "ok" },
  vid00000002: { description: "Finally upgrading the fog lights on my own 2021 F-150 Lariat.", captionsAvailable: false, status: "ok" },
  vid00000003: { description: "My long term Tacoma build gets a Rough Country lift kit and BFGoodrich all terrain tires.", captionsAvailable: false, status: "ok" },
  vid00000004: { description: "This customer truck came in for a tail light fix.", captionsAvailable: false, status: "ok" },
  vid00000005: { description: "My Kubota RTV-X1100C 4x4 gets new LED work lights and a switch panel.", captionsAvailable: false, status: "ok" },
  vid00000006: { description: "My 1025R compact tractor gets an oil change and new filters.", captionsAvailable: false, status: "ok" },
  vid00000007: { description: "We drove a press loaner Bronco Raptor for a first look review.", captionsAvailable: false, status: "ok" },
  vid00000008: { description: "Working on my wife's Wrangler Sahara, new all terrain tires.", captionsAvailable: false, status: "ok" },
  vid00000009: { description: "Ceramic coating and full detail on my 2021 F-150 Platinum.", captionsAvailable: false, status: "ok" },
  vid00000012: { description: "Installing a Baja Designs light bar on my own Bronco build.", captionsAvailable: false, status: "ok" },
};

const r = VF.analyzer.analyzeChannel({
  channel: { channelId: CHANNEL_ID, title: "Brothers Truck & Equipment", handle: "@brotherstruck" },
  videos, details,
});
const findV = (pred) => r.vehicles.find(pred);
const f150 = findV((v) => v.make === "Ford" && v.model === "F-150" && v.year === "2021");
const tacoma = findV((v) => v.model === "Tacoma" && v.year === "1995");
const silverado = findV((v) => v.model === "Silverado 1500");
const kubota = findV((v) => v.make === "Kubota");
const deere = findV((v) => v.make === "John Deere");
const wrangler = findV((v) => v.model === "Wrangler");
const bronco = findV((v) => v.model === "Bronco");

ok(r.stats.analyzedVideos === 12, "显示实际分析视频数量 = 12", String(r.stats.analyzedVideos));
ok(!!f150, "识别 2021 Ford F-150");
ok(f150 && f150.engine === "5.0L V8", "仅在原文明确出现时提取发动机", f150 && f150.engine);
ok(f150 && f150.status === "conflict", "Lariat / Platinum 同年份同车型 → 保留待确认（不擅自合并）", f150 && f150.status);
ok(f150 && /待确认/.test(f150.trim), "Trim 冲突显示为待确认", f150 && f150.trim);
ok(f150 && f150.relationship.ownership === "self" && f150.group === "self", "F-150 判为本人拥有");
ok(f150 && f150.firstSeen === "2023-05-12" && f150.lastSeen === "2025-11-20", "First Seen / Last Seen 取自证据日期", f150 && f150.firstSeen + "~" + f150.lastSeen);
ok(!!tacoma && tacoma.trim === "未确认", "无证据的 Trim 显示未确认（不按常见配置补全）", tacoma && tacoma.trim);
ok(tacoma && tacoma.group === "project" && /项目/.test(tacoma.relationLabel), "Tacoma 判为长期项目车", tacoma && tacoma.relationLabel);
ok(!!silverado && silverado.group === "customer", "维修过的 Silverado 不判为本人所有，归为客户车辆", silverado && silverado.group);
ok(!!kubota && kubota.model === "RTV-X1100C", "识别 Kubota RTV-X1100C（参考界面示例）");
ok(kubota && !!kubota.vehicleType, "非乘用车补充中文类型说明", kubota && kubota.vehicleType);
ok(!!deere && deere.model === "1025R", "识别 John Deere 1025R（参考界面示例）");
ok(!!wrangler && wrangler.group === "family", "「my wife's Wrangler」判为家人车辆", wrangler && wrangler.group);
const broncoReview = findV((v) => v.model === "Bronco" && v.year === "2023");
const broncoOwn = findV((v) => v.model === "Bronco" && v.year === "未确认");
ok(!!broncoReview && broncoReview.group === "review" && broncoReview.relationship.ownership !== "self",
  "评测/借用车不判为本人所有", broncoReview && broncoReview.relationLabel);
ok(!!broncoOwn && broncoOwn.relationship.ownership === "self",
  "「my Bronco」与评测车保留为不同档案、不擅自合并", broncoOwn && broncoOwn.relationLabel);
ok(r.vehicles.every((v) => v.evidences.length > 0 && v.evidences.every((e) => /^https:\/\/www\.youtube\.com\/watch\?v=/.test(e.url))), "每辆车都挂可跳转的原始视频证据");
ok(r.vehicles.every((v) => v.year !== "" && v.make !== "" && v.model !== ""), "车辆核心字段不为空");

const cats = new Set(r.partsVideos.map((p) => p.categoryId));
["led_headlight", "fog_light", "suspension", "wheels_tires", "brake_light", "offroad_light", "jump_starter", "detailing"].forEach((c) => {
  ok(cats.has(c), "汽配品类识别：" + c);
});
ok(r.partsVideos.every((p) => p.evidence && p.title && p.url), "每条汽配内容都带原始识别证据与视频链接");
ok(r.partsVideos.some((p) => p.actionCode === "compare"), "识别对比类内容");
ok(r.partsVideos.some((p) => p.brand !== "未确认"), "提取到明确的配件品牌");
ok(r.partsVideos.every((p) => !/适配|推荐|可能/.test(p.product)), "不根据车型推荐适配产品");
ok(r.stats.partsVideos > 0 && r.stats.partsCategories >= 8, "统计汽配视频数与品类数");
ok(Array.isArray(r.limitations) && r.limitations.length >= 3, "输出数据边界与限制说明");
ok(Object.values(r.groups).reduce((n, g) => n + g.vehicles.length, 0) === r.vehicles.length, "车辆分组无遗漏/重复");

/* ------------------------------ 测试 3：字典 ------------------------------ */
section("3) 本地知识库完整性");
ok(VF.dict.stats.makes >= 60, "品牌数 >= 60", String(VF.dict.stats.makes));
ok(VF.dict.stats.models >= 380, "车型数 >= 380", String(VF.dict.stats.models));
ok(VF.dict.stats.aliases >= 900, "车型别名数 >= 900", String(VF.dict.stats.aliases));
ok(VF.dict.stats.partCategories === 21, "汽配品类 = 21");
ok(!!VF.dict.equipmentTypes["Kubota"] && !!VF.dict.equipmentTypes["John Deere"], "农机 / UTV 品牌类型标签");
ok(!!VF.dict.aliasMap.get("f150"), "F-150 / F150 / F 150 归一到同一别名键");
ok(!!VF.dict.aliasMap.get("rtvx1100c"), "RTV-X1100C 别名归一");

/* ------------------------- 测试 4：识别回归（真实标题样例） ------------------------- */
section("4) 真实标题识别回归");
function one(title) {
  const out = VF.analyzer.analyzeChannel({
    channel: { title: "bench" },
    videos: [{ videoId: "v" + Math.random().toString(36).slice(2, 13), title, url: "https://www.youtube.com/watch?v=x", publishedAt: "2024-01-01" }],
    details: {},
  });
  return out;
}
function veh(title) { return one(title).vehicles[0] || null; }

ok(veh("TRD Pro 4Runner fog light upgrade (2020)") && veh("TRD Pro 4Runner fog light upgrade (2020)").trim === "TRD Pro", "多词 Trim「TRD Pro」能绑定到 4Runner（不被更短的 Pro 抢走）");
ok((veh("2022 Silverado Trail Boss Z71 cold air intake install") || {}).trim === "Trail Boss", "Trail Boss 绑定到 Silverado 1500");
ok((veh("2023 Tundra 1794 Edition ceramic coating") || {}).trim === "1794 Edition", "1794 Edition 识别");
ok((veh("Honda Civic Type R coilover install") || {}).trim === "Type R", "Type R 识别");
ok((veh("Nissan Frontier Pro-4X rear bumper install") || {}).trim === "Pro-4X", "Pro-4X 识别");

const airCase = one("2022 Silverado Trail Boss Z71 cold air intake install");
ok(!airCase.vehicles.some((v) => v.make === "Lucid"), "「cold air intake」不会被误判为 Lucid Air");
ok(!airCase.vehicles.some((v) => v.trim === "Z71" && v.make !== "Chevrolet"), "通配 Trim 不会挂到句子里的其他车型上");

const hilux = veh("Hilux vs Ranger Raptor offroad test");
ok(hilux && hilux.make === "Toyota" && hilux.trim !== "Raptor", "同句多车型时存在归属的 Trim 不跨车型误挂");

ok((one("Bronco Badlands Sasquatch 35 inch tires").partsVideos[0] || {}).categoryId === "wheels_tires", "「35 inch tires」归入轮胎及轮毂");
ok(one("F-150 3.5 EcoBoost catch can install").partsVideos.some((p) => p.categoryId === "engine_perf"), "「catch can」归入发动机性能配件");
ok(one("John Deere 1025R pallet forks review").partsVideos.some((p) => p.categoryId === "tools"), "「pallet forks」归入维修/作业工具");
ok(one("Rivian R1T tonneau cover and bed liner").partsVideos.some((p) => p.categoryId === "exterior_accessory"), "「tonneau cover」归入外饰配件");

ok(!!VF.dict.makeIndex.get("kioti") && !!VF.dict.makeIndex.get("yanmar"), "农机品牌 Kioti / Yanmar 已收录");
ok(!!VF.dict.makeIndex.get("scag") && !!VF.dict.makeIndex.get("seadoo"), "园林/水上动力品牌 Scag / Sea-Doo 已收录");
ok((veh("Honda Talon 1000R long travel kit") || {}).model === "Talon", "Honda Talon（UTV）识别");
ok((veh("Yanmar YT235 vs Kioti CK2610 — compact tractor compare") || {}).make === "Yanmar", "Yanmar YT235 识别");

/* ------------------------- 测试 5：噪声防误判 ------------------------- */
section("5) 噪声文本不产生假车");
const noiseCases = [
  "tiger woods swing analysis",
  "imagine dragons concert vlog",
  "classic car show walkaround",
  "ocean waves relaxing video",
  "scout troop camping gear",
  "view from my balcony",
  "cat back exhaust sound test",
  "cold air intake install on my truck",
];
let noiseFp = [];
for (const t of noiseCases) {
  const v = one(t).vehicles;
  if (v.length) noiseFp.push(t + " → " + v.map((x) => x.make + " " + x.model).join("/"));
}
ok(noiseFp.length === 0, "常见英文词不误判为车型", noiseFp.join(" ; "));

/* ------------------------------ 结果 ------------------------------ */
console.log("\n---------------------------------------------");
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
console.log(`分析示例结果：车辆 ${r.stats.vehicles} 辆 / 本人确认 ${r.stats.confirmedSelfVehicles} 辆 / 汽配视频 ${r.stats.partsVideos} 条 / 品类 ${r.stats.partsCategories} 类`);
console.log("车辆清单：");
for (const v of r.vehicles) {
  console.log(`  · ${[v.year, v.make, v.model].join(" ")} | ${v.relationLabel} | ${v.group} | ${v.status} | 汽配 ${v.partsVideoCount} 条`);
}
process.exit(failed ? 1 : 0);
