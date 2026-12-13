/**
 * 入力状態の永続化・共有まわり
 *  - localStorage への自動保存/復元（端末ごと）
 *  - URLクエリパラメータへのエンコード/デコード（PC/スマホ間の共有用リンク）
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "loanSimulator.state.v4";

  const QUERY_KEY_MAP = {
    propertyPrice: "pr",
    renovationCost: "rf",
    loanAmount: "ln",
    annualRate: "ar",
    startMonth: "sm",
    termYears: "ty",
    termMonthsExtra: "tm",
    repaymentType: "rt",
    loan2Amount: "l2n",
    loan2AnnualRate: "l2r",
    loan2TermYears: "l2y",
    loan2TermMonthsExtra: "l2m",
    loan2RepaymentType: "l2t",
    graceMonths: "gm",
    graceRate: "gr",
    rateChanges: "rc",
    prepayments: "pp",
    scenarioDelta1: "d1",
    scenarioDelta2: "d2",
    scenarioDelta3: "d3",
    monthlyRent: "mr",
  };

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("localStorageへの保存に失敗しました", e);
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
      // 旧キーからの移行
      const legacy = localStorage.getItem("loanSimulator.state.v3") || localStorage.getItem("loanSimulator.state.v2");
      return legacy ? JSON.parse(legacy) : null;
    } catch (e) {
      return null;
    }
  }

  function encodeStateToQuery(state) {
    const params = new URLSearchParams();
    for (const [key, shortKey] of Object.entries(QUERY_KEY_MAP)) {
      const value = state[key];
      if (value === undefined || value === null || value === "") continue;
      if (Array.isArray(value)) {
        if (value.length === 0) continue;
        params.set(shortKey, JSON.stringify(value));
      } else {
        params.set(shortKey, String(value));
      }
    }
    return params.toString();
  }

  function decodeStateFromQuery(search) {
    const params = new URLSearchParams(search);

    const reverseMap = {};
    for (const [key, shortKey] of Object.entries(QUERY_KEY_MAP)) reverseMap[shortKey] = key;
    reverseMap.la = "propertyPrice";
    reverseMap.dp = "ownFunds";
    reverseMap.of = "ownFunds";

    const hasKnownKey = [...params.keys()].some((k) => !!reverseMap[k]);
    if (!hasKnownKey) return null;

    const state = {};
    for (const [shortKey, rawValue] of params.entries()) {
      const key = reverseMap[shortKey];
      if (!key) continue;
      if (key === "rateChanges" || key === "prepayments") {
        try {
          state[key] = JSON.parse(rawValue);
        } catch (e) {
          state[key] = [];
        }
      } else if (key === "startMonth" || key === "repaymentType" || key === "loan2RepaymentType") {
        state[key] = rawValue;
      } else {
        const num = Number(rawValue);
        state[key] = Number.isNaN(num) ? rawValue : num;
      }
    }
    return state;
  }

  function buildShareUrl(state) {
    const query = encodeStateToQuery(state);
    const url = new URL(global.location.href);
    url.search = query;
    return url.toString();
  }

  global.LoanShare = {
    saveState,
    loadState,
    encodeStateToQuery,
    decodeStateFromQuery,
    buildShareUrl,
  };
})(window);
