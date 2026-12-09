/* =========================================================================
 * lib/analyzer.js — 车辆实体识别 / 标准化 / 关系判断 / 汽配内容归类
 *
 * 纯本地、纯规则、可重现、无网络、无密钥。
 * 设计红线（对应需求）：
 *  - 不根据常见配置"补齐"任何字段：Trim / Engine / Generation 只在原文
 *    明确出现时才赋值，否则一律 "未确认"。
 *  - 不因为博主维修过某辆车就判定为本人所有（serviceOnly 线索会降权）。
 *  - 不因为年份+品牌+车型相同就合并成同一辆实车（Trim 冲突 → 待确认）。
 *  - 每条结论都必须挂原始证据（标题 / 描述 / 字幕片段 + 视频链接）。
 * ========================================================================= */
(function () {
  "use strict";
  const VF = (globalThis.VF = globalThis.VF || {});
  const D = VF.dict;
  const A = (VF.analyzer = {});
  const UNKNOWN = "未确认";
  // 这些品牌别名本身是常见英文单词，只有首字母大写（专有名词写法）才算品牌线索
  const WEAK_MAKE_ALIASES = new Set(["case", "mini", "ram", "jd", "mg", "byd", "can", "cat", "gt",
    "echo", "indian", "triumph", "tank", "wright", "lotus", "jcb", "gehl", "asv", "hino", "fuso"]);
  const BOUND_L = "(?<![\\p{L}\\p{N}])";
  const BOUND_R = "(?![\\p{L}\\p{N}])";
  // 这些别名是高频普通英文词，无品牌上下文时直接丢弃（如 "all terrain tires" 里的 terrain）
  const STRICT_AMBIGUOUS = new Set([
    "terrain","edge","focus","escape","fusion","fit","element","accord","pilot","passport",
    "legacy","outback","ascent","baja","ram","gt","z","is","it","i4","ix","h2","h3",
    "300","500","1500","2500","3500",
    "journey","liberty","patriot","compass","renegade","commander","titan","frontier",
    "rogue","explorer","expedition","ranger","maverick","charger","challenger","durango",
    "dart","magnum","hornet","blazer","traverse","equinox","impala","avalanche","suburban",
    "yukon","acadia","canyon","sierra","tahoe","malibu","cruze","spark","volt","soul",
    "stinger","telluride","sportage","sorento","palisade","kona","elantra","sonata",
    "golf","jetta","passat","beetle","tiguan","atlas","taos","sprinter","cayenne",
    "macan","panamera","taycan","defender","discovery","evoque","velar","xf","xj",
    "cooper","countryman","giulia","stelvio","scout","ghost","ix","i4","q50","g35",
    "pacifica","firebird","gto","g8","h2","h3","outlander","lancer","montero","jimny",
    "samurai","sidekick","shark","seal","dolphin","cannon","model3","modely","models","modelx",
    // 这些都是常见英文词，单独出现多半是配件描述（cold air intake / light switch 等）
    "air","switch","lightning","talon","pioneer","ridge","ridgeline","trail","passport",
    "tiger","imagine","classic","ocean","scout","view","momentum","hunter","deluxe","zoom",
    "range","stander","zeroturn","automower","oasis","summit","atlas","radius","cheetah",
  ]);

  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  /** 把别名变成宽松正则：F-150 / F 150 / F150、ID.4 / ID4 都能命中 */
  function aliasPattern(alias) {
    // 先按分隔符切词再逐段转义，避免转义后的 "\." 被分隔符替换误伤
    const parts = D.norm(alias).split(/[\s.\-]+/).filter(Boolean);
    return parts.map(esc).join("[\\s.-]*");
  }
  function patternFromWords(words) {
    return words.map(aliasPattern).sort((a, b) => b.length - a.length);
  }

  /* ------------------------------------------------------------------ *
   * 预编译索引（只做一次）
   * ------------------------------------------------------------------ */
  let MODEL_BUCKETS = null, MAKE_RE = null, TRIM_RE = null, PART_RES = null, BRAND_RES = null;

  function buildIndex() {
    if (MODEL_BUCKETS) return;
    MODEL_BUCKETS = new Map();
    const seenPattern = new Set();
    for (const rec of D.modelIndex) {
      const p = aliasPattern(rec.alias);
      if (!p || p.length < 2 || seenPattern.has(rec.k + "|" + p)) continue;
      seenPattern.add(rec.k + "|" + p);
      const ch = rec.alias.charAt(0);
      if (!MODEL_BUCKETS.has(ch)) MODEL_BUCKETS.set(ch, []);
      MODEL_BUCKETS.get(ch).push(p);
    }
    for (const [ch, pats] of MODEL_BUCKETS) {
      pats.sort((a, b) => b.length - a.length);
      MODEL_BUCKETS.set(ch, new RegExp(BOUND_L + "(" + pats.join("|") + ")" + BOUND_R, "giu"));
    }

    const makeWords = [];
    for (const make of D.makes) for (const a of make.aliases) if (a.length > 1) makeWords.push(a);
    MAKE_RE = new RegExp(BOUND_L + "(" + patternFromWords([...new Set(makeWords)]).join("|") + ")" + BOUND_R, "giu");

    // Trim 正则必须用「原始写法」构建：trimIndex 的 key 去掉了空格和连字符，
    // 拿 key 当字面量会让 TRD Pro / Type R / Pro-4X / King Ranch 全部失配
    const trimWords = [];
    if (D.trimSurface && D.trimSurface.size) {
      for (const [k, surface] of D.trimSurface) {
        if (k.length > 1 && /[a-z]/i.test(k)) trimWords.push(surface);
      }
    } else {
      for (const k of D.trimIndex.keys()) if (k.length > 1 && /[a-z]/i.test(k)) trimWords.push(k);
    }
    TRIM_RE = new RegExp(BOUND_L + "(" + patternFromWords([...new Set(trimWords)]).join("|") + ")" + BOUND_R, "giu");

    // 汽配关键词：中文词无需词边界（"LED大灯"要能命中），英文词需要
    function partAlternatives(words) {
      return words.map((w) => {
        const p = aliasPattern(w);
        const hasCjk = /[\u3400-\u9fff]/.test(w);
        return hasCjk ? "(" + p + ")" : "(?<![a-z0-9])(" + p + ")(?![a-z0-9])";
      }).sort((a, b) => b.length - a.length);
    }
    PART_RES = D.partsCategories.map((cat) => ({
      id: cat.id,
      label: cat.label,
      re: new RegExp(partAlternatives(cat.words).join("|"), "giu"),
    }));
    BRAND_RES = new RegExp(BOUND_L + "(" + patternFromWords(D.partBrands).join("|") + ")" + BOUND_R, "giu");
  }

  /* ------------------------------------------------------------------ *
   * 通用文本工具
   * ------------------------------------------------------------------ */
  function sentences(text) {
    const out = [];
    // 保护小数点（5.0L V8 不应被拆成两句），掩码字符与 "." 等长，位置不变
    const masked = String(text).replace(/(\d)\.(\d)/g, "$1\u0001$2");
    const re = /[^.!?\n\r]+(?:[.!?]+|\n+|$)/g;
    let m;
    while ((m = re.exec(masked))) {
      const s = m[0].trim();
      if (s.length < 3) continue;
      out.push({ text: s.replace(/\u0001/g, "."), start: m.index, end: m.index + m[0].length });
      if (out.length > 400) break;
    }
    return out;
  }
  function allMatches(re, str) {
    re.lastIndex = 0;
    const out = [];
    let m;
    let guard = 0;
    while ((m = re.exec(str)) && guard++ < 200) {
      out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }
  function dedupeMatches(list) {
    list.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    const out = [];
    for (const m of list) {
      const last = out[out.length - 1];
      if (last && m.start < last.end) continue;
      out.push(m);
    }
    return out;
  }
  function nearest(list, pos, maxDist) {
    let best = null, bd = Infinity;
    for (const it of list) {
      const d = Math.abs(it.start - pos);
      if (d < bd && d <= (maxDist || 80)) { bd = d; best = it; }
    }
    return best;
  }

  /* ------------------------------------------------------------------ *
   * 车辆关系判断
   * ------------------------------------------------------------------ */
  function testAny(res, s) { return res.some((r) => r.test(s)); }
  function classifyRelation(context, opts) {
    const L = D.lex;
    const result = { ownership: "unknown", usage: null, cues: [] };
    // 顺序：先排除"他人的车"，再判本人所有
    if (testAny(L.family, context)) { result.ownership = "family"; result.cues.push("家人/朋友"); }
    else if (testAny(L.customer, context)) { result.ownership = "customer"; result.cues.push("客户/送修"); }
    else if (opts && opts.ownerNear) { result.ownership = "self"; result.cues.push("紧邻 my/our 指代"); }
    else if (testAny(L.owner, context)) { result.ownership = "self"; result.cues.push("本人所有"); }

    // 仅维修/施工描述不能推定归属
    if (testAny(L.serviceOnly, context) && result.ownership === "unknown") {
      result.cues.push("仅维修/施工");
    }
    if (testAny(L.project, context)) { result.usage = "project"; result.cues.push("项目/长期改装"); }
    else if (testAny(L.daily, context)) { result.usage = "daily"; result.cues.push("日常驾驶"); }
    else if (testAny(L.review, context)) { result.usage = "review"; result.cues.push("展示/评测"); }
    return result;
  }

  const OWN_PRIORITY = { self: 4, family: 3, customer: 2, other: 1, unknown: 0 };
  const GROUP_META = {
    self: { label: "本人车辆", icon: "car", order: 1 },
    project: { label: "项目车辆", icon: "wrench", order: 2 },
    family: { label: "家人 / 朋友车辆", icon: "users", order: 3 },
    customer: { label: "客户车辆", icon: "briefcase", order: 4 },
    review: { label: "仅展示 / 评测", icon: "eye", order: 5 },
    unknown: { label: "其他 / 未确认车辆", icon: "help", order: 6 },
  };

  function relationGroup(r) {
    if (r.conflict) return "unknown";
    if (r.ownership === "self" && r.usage === "project") return "project";
    if (r.ownership === "self") return "self";
    if (r.usage === "project") return "project";
    if (r.ownership === "family") return "family";
    if (r.ownership === "customer") return "customer";
    if (r.usage === "review") return "review";
    return "unknown";
  }
  function relationLabel(r) {
    if (r.conflict) return "归属待确认（证据冲突）";
    const own = {
      self: "本人拥有", family: "家人或朋友的车辆",
      customer: "客户车辆", unknown: "归属未确认", other: "归属未确认",
    }[r.ownership] || "归属未确认";
    const usage = { project: "长期改装 / 修复项目车", daily: "日常驾驶", review: "仅展示或评测" }[r.usage];
    if (r.ownership === "self" && usage) return own + " · " + usage;
    if (r.ownership === "unknown" && usage) return usage;
    if (r.ownership !== "self" && usage) return own + " · " + usage;
    return own;
  }

  /* ------------------------------------------------------------------ *
   * 单条文本 → 车辆 mentions
   * ------------------------------------------------------------------ */
  const YEAR_RE = /(?<![0-9])(19[5-9][0-9]|20[0-2][0-9])(?![0-9])/g;
  const ENGINE_RE = /(\d\.\d\s?(?:L|l)\s?(?:V\d{1,2}|I[46]|EcoBoost|Turbo|Diesel|TDI|Hybrid)?|\b\d\.\dL?\b|\b(?:coyote|hemi|power stroke|duramax|ecoboost|vortec|pentastar|twin turbo|supercharged|ls swap|ls3|lt1|v8|v6|i6)\b)/gi;

  function extractMentionsFromText(text, source, video, docSentences) {
    const out = [];
    const sents = docSentences || sentences(text);
    for (let si = 0; si < sents.length; si++) {
      const s = sents[si];
      const lower = s.text.toLowerCase();
      // 只跑可能命中的桶
      const modelHits = [];
      for (const [ch, re] of MODEL_BUCKETS) {
        if (!lower.includes(ch)) continue;
        for (const m of allMatches(re, s.text)) {
          const recs = D.aliasMap.get(D.key(m.text));
          if (recs && recs.length) modelHits.push({ ...m, recs });
        }
      }
      if (!modelHits.length) continue;
      const hits = dedupeMatches(modelHits);
      for (const hit of hits) {
        const makeHits = allMatches(MAKE_RE, s.text)
          .filter((m) => !WEAK_MAKE_ALIASES.has(D.key(m.text)) || /^[A-Z]/.test(m.text))
          .map((m) => {
            const names = D.makeIndex.get(D.key(m.text)) || [];
            return { ...m, names };
          });
        const years = allMatches(YEAR_RE, s.text);
        const trims = allMatches(TRIM_RE, s.text).map((m) => ({ ...m, k: D.key(m.text) }));
        const engines = allMatches(ENGINE_RE, s.text);
        const context = [sents[si - 1] ? sents[si - 1].text : "", s.text, sents[si + 1] ? sents[si + 1].text : ""]
          .join(" ").slice(0, 700);

        // 品牌消歧
        let chosen = null;
        const matchingMake = makeHits.find((mh) => mh.names.length && hit.recs.some((r) => mh.names.includes(r.make)));
        if (matchingMake) {
          chosen = hit.recs.filter((r) => matchingMake.names.includes(r.make));
        } else if (makeHits.length) {
          // 句子里出现了别的品牌，但当前别名不属于它 → 不采信（避免张冠李戴）
          continue;
        } else if (hit.recs.length === 1) {
          chosen = hit.recs;
        } else {
          continue; // 多品牌同名且无品牌上下文 → 放弃，宁缺勿滥
        }
        if (!chosen || !chosen.length) continue;
        const rec = chosen[0];
        const makeStrong = !!matchingMake;
        // 普通英文词型别名（terrain / tiger / ocean / imagine ...）必须有品牌同句佐证。
        // 注意：不能直接把词典的 AMBIGUOUS 并进来 —— 那份表是为了「多品牌同名消歧」，
        // 里面含 Wrangler / Mustang 这类品牌强指代词，并进来会误伤正常识别。
        if (!makeStrong && STRICT_AMBIGUOUS.has(D.key(rec.model))) continue;

        const yearHit = nearest(years, hit.start, 90);
        // Trim：按距离依次尝试候选，直到有一个能对上本车型
        // （"TRD Pro" 会同时命中更短的 "Pro"，只取最近的一个会误判成未确认）
        let trim = "";
        if (trims.length) {
          const candidates = trims
            .filter((t) => Math.abs(t.start - hit.start) < 90)
            .sort((a, b) =>
              (Math.abs(a.start - hit.end) - Math.abs(b.start - hit.end)) ||
              ((b.end - b.start) - (a.end - a.start)));
          for (const cand of candidates) {
            const models = D.trimIndex.get(cand.k);
            if (!models) continue;
            // 同一句里有多个车型时，Trim 只归最近的那个
            // （否则 "Hilux vs Ranger Raptor" 会把 Raptor 挂到 Hilux 上）
            const mine = Math.abs(cand.start - hit.start);
            const claimedByOther = hits.some(
              (h) => h !== hit && Math.abs(cand.start - h.start) < mine - 1
            );
            if (claimedByOther) continue;
            if (models.has(rec.model) || models.has("*")) { trim = cand.text; break; }
          }
        }
        const engineHit = engines.find((e) => Math.abs(e.start - hit.start) < 120);
        // 车型前 60 字符内出现 my/our，且不是 review / 家人 / 客户语境 → 强归属线索
        const before = s.text.slice(Math.max(0, hit.start - 60), hit.start);
        const ownerNear = /\b(?:my|our)\b/i.test(before) &&
          !/\b(?:review|customer|client|wife|husband|friend|buddy|dad|mom|son|daughter|loaner|test\s+drive)\b/i.test(before);
        const rel = classifyRelation(context, { ownerNear });
        const confidence = (source === "标题" ? 1 : source === "描述" ? 0.85 : source === "字幕" ? 0.7 : 0.6) *
          (makeStrong ? 1 : 0.75) * (yearHit ? 1 : 0.8) * (rel.ownership === "self" ? 1.1 : 1);

        out.push({
          make: rec.make, model: rec.model,
          year: yearHit ? yearHit.text : "",
          trim, engine: engineHit ? engineHit.text : "",
          generation: findGeneration(context, rec.model),
          vehicleType: D.equipmentTypes[rec.make] || "",
          relation: rel,
          source, field: source,
          snippet: s.text.slice(0, 260),
          context: context.slice(0, 400),
          video, confidence,
        });
      }
    }
    return out;
  }

  function findGeneration(text, model) {
    for (const g of D.generationHints) {
      if (g.match !== model) continue;
      if (g.re.test(text)) return g.value;
    }
    return "";
  }

  /* ------------------------------------------------------------------ *
   * 汽配内容识别
   * ------------------------------------------------------------------ */
  function classifyAction(text) {
    for (const r of D.actionRules) if (r.re.test(text)) return { code: r.code, label: r.label };
    return { code: "other", label: "内容展示" };
  }
  function brandNear(text, pos) {
    const window = text.slice(Math.max(0, pos - 90), pos + 120);
    BRAND_RES.lastIndex = 0;
    const m = BRAND_RES.exec(window);
    return m ? m[0] : "";
  }
  function extractParts(video, fullText) {
    const found = [];
    const sents = sentences(fullText);
    for (const cat of PART_RES) {
      const hits = [];
      for (const s of sents) {
        for (const m of allMatches(cat.re, s.text)) {
          hits.push({ ...m, start: s.start + m.start, end: s.start + m.end, sentence: s.text });
        }
      }
      if (!hits.length) continue;
      const dedup = dedupeMatches(hits);
      const first = dedup[0];
      const brand = brandNear(fullText, first.start);
      const action = classifyAction(video.title + " " + (first.sentence || ""));
      found.push({
        categoryId: cat.id,
        categoryLabel: cat.label,
        matchWords: dedup.slice(0, 4).map((d) => d.text),
        product: brand ? (brand + " " + dedup[0].text).trim() : dedup[0].text,
        brand: brand || UNKNOWN,
        action: action.label,
        actionCode: action.code,
        evidence: first.sentence.slice(0, 260),
        videoId: video.videoId,
        title: video.title,
        url: video.url,
        publishedAt: video.publishedAt || "",
        thumbnail: video.thumbnail || "",
        vehicleIds: [],
      });
    }
    // "其他汽车配件" 只在没有任何明确品类时使用，避免吞掉所有视频
    const concrete = found.filter((f) => f.categoryId !== "other");
    return concrete.length ? concrete : found.filter((f) => f.categoryId === "other");
  }

  /* ------------------------------------------------------------------ *
   * 主入口
   * ------------------------------------------------------------------ */
  /**
   * @param {Object} opts
   *   channel   频道元信息
   *   videos    视频元数据数组（含 videoId/title/url/thumbnail/publishedAt/descriptionSnippet）
   *   details   { videoId: { description, transcript, captionsAvailable, status } }
   *   aiHints   可选的本地 AI 关系修正 { clusterKey: {ownership, usage, note} }
   */
  A.analyzeChannel = function (opts) {
    buildIndex();
    const channel = opts.channel || {};
    const videos = (opts.videos || []).slice();
    const details = opts.details || {};
    const aiHints = opts.aiHints || {};
    const mentions = [];
    const partsRows = [];
    const videoDocs = [];

    for (const v of videos) {
      const d = details[v.videoId] || {};
      const video = {
        videoId: v.videoId,
        title: v.title || "",
        url: v.url || ("https://www.youtube.com/watch?v=" + v.videoId),
        thumbnail: v.thumbnail || "",
        publishedAt: v.publishedAt || "",
        publishedText: v.publishedText || "",
        viewText: v.viewText || "",
        descriptionSnippet: v.descriptionSnippet || "",
        description: d.description || v.descriptionSnippet || "",
        descriptionSource: d.description ? "视频页" : (v.descriptionSnippet ? "频道列表摘要" : ""),
        transcript: d.transcript || "",
        captionsAvailable: !!d.captionsAvailable,
        detailStatus: d.status || "not_fetched",
      };
      videoDocs.push(video);
      const fields = [
        ["标题", video.title, 0],
        ["描述", video.description || video.descriptionSnippet, 0],
        ["字幕", video.transcript, 0],
      ];
      const vm = [];
      for (const [label, body] of fields) {
        if (!body) continue;
        const cap = label === "字幕" ? body.slice(0, 24000) : body.slice(0, 12000);
        const ss = sentences(cap);
        const got = extractMentionsFromText(cap, label, video, ss);
        // 每条来源每视频最多保留 6 条，避免长字幕重复计数
        vm.push(...got.slice(0, 6));
        mentions.push(...got.slice(0, 6));
      }
      const fullText = [video.title, video.description || video.descriptionSnippet, video.transcript]
        .filter(Boolean).join(" . ").slice(0, 30000);
      if (fullText.trim()) partsRows.push(...extractParts(video, fullText, []));
    }

    /* ---------- 车辆聚类（不把"同年份+同品牌+同车型"直接当同一辆车） ---------- */
    const clusters = new Map();
    for (const m of mentions) {
      // 缺年份的证据按「品牌+车型+视频」暂存，避免不同视频里不同的实车被提前混在一起
      const k = m.year
        ? [D.key(m.make), D.key(m.model), m.year].join("|")
        : [D.key(m.make), D.key(m.model), "na", m.video.videoId].join("|");
      if (!clusters.has(k)) {
        clusters.set(k, {
          key: k, make: m.make, model: m.model, year: m.year,
          trims: new Set(), engines: new Set(), generations: new Set(),
          mentions: [], relations: [], videoIds: new Set(),
        });
      }
      const c = clusters.get(k);
      c.mentions.push(m);
      c.relations.push(m.relation);
      c.videoIds.add(m.video.videoId);
      if (m.trim) c.trims.add(m.trim);
      if (m.engine) c.engines.add(m.engine);
      if (m.generation) c.generations.add(m.generation);
    }

    function mergeInto(target, src) {
      target.mentions.push(...src.mentions);
      target.relations.push(...src.relations);
      for (const id of src.videoIds) target.videoIds.add(id);
      for (const t of src.trims) target.trims.add(t);
      for (const t of src.engines) target.engines.add(t);
      for (const t of src.generations) target.generations.add(t);
    }
    // 1) 「缺年份」证据只并入「含同一视频」的年份簇（同一视频里通常就是同一辆车）
    for (const [k, c] of [...clusters]) {
      if (c.year) continue;
      const candidates = [...clusters.values()].filter((x) =>
        x.year && x.make === c.make && x.model === c.model &&
        [...c.videoIds].some((id) => x.videoIds.has(id)));
      if (!candidates.length) continue;
      candidates.sort((a, b) => b.mentions.length - a.mentions.length);
      mergeInto(candidates[0], c);
      clusters.delete(k);
    }
    // 2) 剩余「缺年份」证据按品牌+车型合并成一张「未确认年份」档案
    const restByModel = new Map();
    for (const [k, c] of [...clusters]) {
      if (c.year) continue;
      const rk = [D.key(c.make), D.key(c.model), "na"].join("|");
      clusters.delete(k);
      if (restByModel.has(rk)) { mergeInto(restByModel.get(rk), c); continue; }
      c.key = rk;
      restByModel.set(rk, c);
      clusters.set(rk, c);
    }

    const vehicles = [];
    for (const c of clusters.values()) {
      // 归属聚合：取最强证据；出现互相冲突的归属 → 待确认
      let best = c.relations[0] || { ownership: "unknown", usage: null, cues: [] };
      for (const r of c.relations) {
        if (OWN_PRIORITY[r.ownership] > OWN_PRIORITY[best.ownership]) best = r;
      }
      const usageVotes = {};
      for (const r of c.relations) if (r.usage) usageVotes[r.usage] = (usageVotes[r.usage] || 0) + 1;
      const usage = Object.keys(usageVotes).sort((a, b) => usageVotes[b] - usageVotes[a])[0] || null;
      const ownershipSet = new Set(c.relations.map((r) => r.ownership).filter((o) => o !== "unknown"));
      const conflict = ownershipSet.size > 1;
      const relation = {
        ownership: conflict ? "unknown" : best.ownership,
        usage: conflict ? null : usage,
        conflict,
        cues: best.cues || [],
        note: conflict ? "同一车型同时出现「本人所有」与「客户/家人车辆」证据，按规则保留待确认" : "",
      };
      // 本地 AI 的修正仅在仍处于 unknown 时生效，不覆盖强规则结论
      const hint = aiHints[c.key];
      if (hint && relation.ownership === "unknown" && !conflict) {
        if (hint.ownership && OWN_PRIORITY[hint.ownership] !== undefined) relation.ownership = hint.ownership;
        if (hint.usage) relation.usage = hint.usage;
        relation.aiAssisted = true;
        relation.note = hint.note || "由浏览器本地 AI 辅助判断，建议人工复核";
      }

      const evidences = dedupeEvidences(c.mentions.map((m) => ({
        videoId: m.video.videoId,
        title: m.video.title,
        url: m.video.url,
        publishedAt: m.video.publishedAt,
        source: m.source,
        snippet: m.snippet,
        confidence: Math.round(m.confidence * 100) / 100,
        relation: m.relation,
        thumbnail: m.video.thumbnail,
      })));

      const dates = evidences.map((e) => e.publishedAt).filter(Boolean).sort();
      const trims = [...c.trims];
      const engines = [...c.engines];
      const generations = [...c.generations];
      const titleEvidences = evidences.filter((e) => e.source === "标题");
      const selfEvidences = evidences.filter((e) => e.relation.ownership === "self");
      const strong = (titleEvidences.length >= 2) || (selfEvidences.length >= 2) ||
        (c.year && titleEvidences.length >= 1 && selfEvidences.length >= 1);
      const status = trims.length > 1 || engines.length > 1 ? "conflict" : (strong ? "confirmed" : "pending");
      const statusNote = trims.length > 1
        ? "检测到多个 Trim 配置，可能是不同实车或改装前后，保留待确认"
        : engines.length > 1
          ? "检测到多个发动机描述，保留待确认"
          : !strong ? "证据不足，暂列为待确认车辆" : "";

      const thumb = (evidences.find((e) => e.thumbnail) || {}).thumbnail || "";
      vehicles.push({
        id: c.key,
        year: c.year || UNKNOWN,
        make: c.make,
        model: c.model,
        trim: trims.length === 1 ? trims[0] : (trims.length > 1 ? "待确认（" + trims.slice(0, 3).join(" / ") + "）" : UNKNOWN),
        trimCandidates: trims,
        engine: engines.length === 1 ? engines[0] : (engines.length > 1 ? "待确认（" + engines.slice(0, 3).join(" / ") + "）" : UNKNOWN),
        generation: generations.length === 1 ? generations[0] : (generations.length > 1 ? "待确认" : UNKNOWN),
        vehicleType: (c.mentions.find((m) => m.vehicleType) || {}).vehicleType || "",
        relationship: relation,
        relationLabel: relationLabel(relation),
        group: relationGroup(relation),
        firstSeen: dates[0] || UNKNOWN,
        lastSeen: dates[dates.length - 1] || UNKNOWN,
        videoCount: c.videoIds.size,
        evidenceCount: evidences.length,
        confidence: Math.round(Math.min(1, Math.max(...c.mentions.map((m) => m.confidence))) * 100) / 100,
        status, statusNote,
        thumbnail: thumb,
        evidences: evidences.slice(0, 40),
      });
    }

    /* ---------- 汽配视频与车辆关联 ---------- */
    const vehicleByVideo = new Map();
    for (const v of vehicles) for (const e of v.evidences) {
      if (!vehicleByVideo.has(e.videoId)) vehicleByVideo.set(e.videoId, new Set());
      vehicleByVideo.get(e.videoId).add(v.id);
    }
    for (const p of partsRows) {
      p.vehicleIds = [...(vehicleByVideo.get(p.videoId) || [])];
    }
    // 去重：同一视频 + 同一品类只保留一条
    const partMap = new Map();
    for (const p of partsRows) {
      const k = p.videoId + "|" + p.categoryId;
      if (!partMap.has(k)) partMap.set(k, p);
    }
    const partsVideos = [...partMap.values()].sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""));

    // 每辆车：按品类聚合
    for (const v of vehicles) {
      const related = partsVideos.filter((p) => p.vehicleIds.includes(v.id));
      const byCat = new Map();
      for (const p of related) {
        if (!byCat.has(p.categoryId)) byCat.set(p.categoryId, {
          categoryId: p.categoryId, categoryLabel: p.categoryLabel,
          videoIds: new Set(), products: new Set(), videos: [],
        });
        const g = byCat.get(p.categoryId);
        g.videoIds.add(p.videoId);
        if (p.brand && p.brand !== UNKNOWN) g.products.add(p.brand);
        g.videos.push(p);
      }
      v.parts = [...byCat.values()].map((g) => ({
        categoryId: g.categoryId,
        categoryLabel: g.categoryLabel,
        videoCount: g.videoIds.size,
        products: [...g.products].slice(0, 5),
        videos: g.videos.slice(0, 20),
      })).sort((a, b) => b.videoCount - a.videoCount);
      v.partsVideoCount = new Set(related.map((p) => p.videoId)).size;
    }

    // 缺年份档案若与某已知年份档案同品牌同车型，给出「可能为同一辆车」提示，但不自动合并
    for (const v of vehicles) {
      if (v.year !== UNKNOWN) continue;
      const dup = vehicles.find((x) => x !== v && x.make === v.make && x.model === v.model && x.year !== UNKNOWN);
      if (!dup) continue;
      v.possibleDuplicateOf = [dup.year, dup.make, dup.model].join(" ");
      v.statusNote = (v.statusNote ? v.statusNote + "；" : "") +
        "可能与「" + v.possibleDuplicateOf + "」为同一辆车，证据不足，保留为待确认档案";
    }

    const partsVideoIds = new Set(partsVideos.map((p) => p.videoId));
    const confirmedSelf = vehicles.filter((v) => v.relationship.ownership === "self" && !v.relationship.conflict).length;
    const groups = {};
    for (const [code, meta] of Object.entries(GROUP_META)) groups[code] = { ...meta, vehicles: [] };
    for (const v of vehicles) groups[v.group].vehicles.push(v);
    for (const code of Object.keys(groups)) {
      groups[code].vehicles.sort((a, b) =>
        (b.confidence - a.confidence) || (b.videoCount - a.videoCount) || a.make.localeCompare(b.make));
    }

    return {
      schemaVersion: 1,
      channel,
      analyzedAt: new Date().toISOString(),
      stats: {
        analyzedVideos: videos.length,
        vehicles: vehicles.length,
        confirmedSelfVehicles: confirmedSelf,
        partsVideos: partsVideoIds.size,
        partsCategories: new Set(partsVideos.map((p) => p.categoryId)).size,
        videosWithDescription: videoDocs.filter((v) => v.description).length,
        videosWithTranscript: videoDocs.filter((v) => v.transcript).length,
        videosCaptionUnavailable: videoDocs.filter((v) => v.detailStatus !== "ok" || !v.captionsAvailable).length,
        mentions: mentions.length,
      },
      groups,
      vehicles,
      partsVideos,
      videos: videoDocs.map((v) => ({
        videoId: v.videoId, title: v.title, url: v.url, thumbnail: v.thumbnail,
        publishedAt: v.publishedAt, publishedText: v.publishedText, viewText: v.viewText,
        hasDescription: !!v.description, hasTranscript: !!v.transcript,
        captionsAvailable: v.captionsAvailable, detailStatus: v.detailStatus,
        categories: [...new Set(partsVideos.filter((p) => p.videoId === v.videoId).map((p) => p.categoryLabel))],
        vehicleNames: vehicles.filter((x) => x.evidences.some((e) => e.videoId === v.videoId))
          .map((x) => [x.year, x.make, x.model].filter(Boolean).join(" ")),
      })),
      limitations: buildLimitations(videoDocs),
    };
  };

  function dedupeEvidences(list) {
    const seen = new Set();
    const out = [];
    for (const e of list) {
      const k = e.videoId + "|" + e.source + "|" + e.snippet.slice(0, 70);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(e);
    }
    return out.sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""));
  }

  function buildLimitations(videoDocs) {
    const out = [];
    const noDesc = videoDocs.filter((v) => !v.description).length;
    const noCap = videoDocs.filter((v) => !v.captionsAvailable).length;
    if (noDesc) out.push(`${noDesc} 个视频未获取到完整描述，仅使用标题/摘要分析`);
    if (noCap) out.push(`${noCap} 个视频无公开可访问字幕，字幕证据标记为不可用`);
    out.push("视频发布时间多由页面相对文本（如 3 years ago）推算，为近似日期，非精确发布时间戳");
    out.push("未提供视频画面识别：缩略图仅作展示，不用于推断车型或配件");
    out.push("未确认字段表示原文无明确证据，插件不会根据常见配置自行补全");
    return out;
  }

  A.GROUP_META = GROUP_META;
  A.UNKNOWN = UNKNOWN;
  A.classifyRelation = classifyRelation;
  A.extractParts = extractParts;
  A.buildIndex = buildIndex;
  A._extractMentionsFromText = extractMentionsFromText; // 供离线测试使用
})();
