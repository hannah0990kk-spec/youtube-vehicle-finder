/* =========================================================================
 * lib/ai.js — 可选的「浏览器内置 AI」增强层（无需任何用户配置 API Key）
 *
 * 事实与限制（见 README 第 9 节）：
 *  - Chrome 138+ 在部分平台提供内置 Prompt API（LanguageModel / Gemini Nano）。
 *    它随浏览器分发、本地推理，不需要用户申请密钥，也不把数据发到云端。
 *  - 该 API 目前并非在所有 Chrome 安装 / 操作系统 / 语言环境下可用，
 *    且首次使用可能需要下载模型。因此它只能是「可选增强」，不能成为主链路。
 *  - 主链路永远是 lib/dict.js + lib/analyzer.js 的确定性规则引擎。
 *  - 本层只做两件低风险的事：
 *      (1) 对归属仍为「未确认」的车辆，依据原文片段辅助判断关系；
 *      (2) 对未归类的疑似汽配视频辅助归类。
 *    不生成车型、不补字段、不编造证据；AI 输出一律标注「AI 辅助，建议复核」。
 * ========================================================================= */
(function () {
  "use strict";
  const VF = (globalThis.VF = globalThis.VF || {});
  const AI = (VF.ai = {});

  function getLM() {
    return globalThis.LanguageModel ||
      (globalThis.ai && globalThis.ai.languageModel) ||
      (globalThis.chrome && globalThis.chrome.ai && globalThis.chrome.ai.languageModel) || null;
  }

  /** 探测能力，返回 {available, state, reason, mode} */
  AI.detect = async function () {
    const LM = getLM();
    if (!LM) {
      return {
        available: false, state: "unsupported", mode: "rules",
        reason: "当前 Chrome 未提供内置 Prompt API（LanguageModel），已使用本地规则引擎。",
      };
    }
    try {
      let state = "unknown";
      if (typeof LM.availability === "function") state = await LM.availability();
      else if (typeof LM.capabilities === "function") state = (await LM.capabilities()).available || "unknown";
      else state = "available";
      const ok = state === "available" || state === "downloadable" || state === "downloading";
      return {
        available: ok, state, mode: ok ? "rules+local-ai" : "rules",
        reason: ok
          ? (state === "available" ? "浏览器内置 AI 可用，将辅助判断归属。" : "内置 AI 模型可下载，将尝试启用。")
          : "浏览器内置 AI 当前不可用，已使用本地规则引擎。",
      };
    } catch (e) {
      return { available: false, state: "error", mode: "rules", reason: "内置 AI 探测失败：" + (e && e.message) };
    }
  };

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("本地 AI 响应超时")), ms)),
    ]);
  }

  function parseJsonLoose(text) {
    if (!text) return null;
    let s = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
    try { return JSON.parse(s); } catch (e) { return null; }
  }

  const SYSTEM = [
    "You are a careful automotive content analyst. You ONLY use the supplied text snippets.",
    "Task: decide the OWNERSHIP relationship between a YouTube creator and a vehicle.",
    "Allowed ownership values: self (creator owns it), family (family/friend's), customer (client's / came in for service), review (only displayed/reviewed/borrowed), unknown.",
    "Allowed usage values: project (long-term build/restoration), daily (daily driver), review (showcase/review), none.",
    "CRITICAL RULES: working on / repairing / installing parts on a vehicle does NOT prove ownership.",
    "A vehicle mentioned only in a customer job, a test drive, or a review is NOT the creator's own vehicle.",
    "If the snippets are insufficient, answer unknown / none. Never invent facts.",
    "Return ONLY a JSON array: [{\"key\":\"...\",\"ownership\":\"...\",\"usage\":\"...\",\"reason\":\"short english phrase\"}]",
    "Note: this API currently supports English/Japanese/Spanish/German/French input best; keep the reason in English.",
  ].join(" ");

  /**
   * @param {Array} items [{key, snippets:[string], hint:{make,model,year}}]
   * @returns {Object} {key: {ownership, usage, note}}
   */
  AI.adjudicate = async function (items) {
    const result = {};
    const status = await AI.detect();
    if (!status.available || !items.length) return { hints: result, status };
    const LM = getLM();
    let session = null;
    try {
      const options = { initialPrompts: [{ role: "system", content: SYSTEM }] };
      if (typeof LM.create === "function") session = await withTimeout(LM.create(options), 25000);
      else if (typeof LM.createTextSession === "function") session = await withTimeout(LM.createTextSession(options), 25000);
      if (!session) return { hints: result, status: { ...status, available: false } };

      // 分批，避免一次输入过长
      for (let i = 0; i < items.length; i += 8) {
        const batch = items.slice(i, i + 8);
        const payload = batch.map((it) => ({
          key: it.key,
          vehicle: [it.hint && it.hint.year, it.hint && it.hint.make, it.hint && it.hint.model].filter(Boolean).join(" "),
          snippets: it.snippets.slice(0, 5).map((s) => s.slice(0, 220)),
        }));
        const prompt = "Analyze these vehicles. Return ONLY the JSON array.\n" + JSON.stringify(payload);
        let answer = "";
        const constraint = {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              ownership: { type: "string", enum: ["self", "family", "customer", "review", "unknown"] },
              usage: { type: "string", enum: ["project", "daily", "review", "none"] },
              reason: { type: "string" },
            },
            required: ["key", "ownership", "usage"],
          },
        };
        if (typeof session.prompt === "function") {
          try { answer = await withTimeout(session.prompt(prompt, { responseConstraint: constraint }), 30000); }
          catch (e) { answer = await withTimeout(session.prompt(prompt), 30000); }
        } else if (typeof session.execute === "function") {
          answer = await withTimeout(session.execute(prompt), 30000);
        }
        const parsed = parseJsonLoose(answer);
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            if (!row || !row.key) continue;
            const allowed = ["self", "family", "customer", "review", "unknown"];
            const usageAllowed = ["project", "daily", "review", "none"];
            result[row.key] = {
              ownership: allowed.includes(row.ownership) ? row.ownership : "unknown",
              usage: usageAllowed.includes(row.usage) && row.usage !== "none" ? row.usage : null,
              note: "AI 辅助判断（" + String(row.reason || "依据原文上下文").slice(0, 60) + "），建议人工复核",
            };
          }
        }
      }
    } catch (e) {
      status.available = false;
      status.reason = "本地 AI 调用失败，已回退规则引擎：" + (e && e.message);
      status.mode = "rules";
    } finally {
      try { if (session && typeof session.destroy === "function") session.destroy(); } catch (e) {}
    }
    return { hints: result, status };
  };

  AI.enabledInSettings = async function () {
    if (!VF.db) return true;
    try {
      const r = await VF.db.getMeta("useLocalAI");
      return r ? r.value !== false : true;
    } catch (e) { return true; }
  };
})();
