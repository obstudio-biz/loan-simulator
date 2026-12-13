/**
 * UIの配線: フォーム入力 -> calc.js呼び出し -> 画面描画（サマリー・グラフ・償還表）
 */
(function () {
  "use strict";

  const F = window.LoanFormat;

  // ---------------- 動的リストの内部状態 ----------------
  let rateChangeRows = []; // [{id, month, rate}]
  let prepaymentRows = []; // [{id, month, amount, type}]
  let rowIdSeq = 1;

  let latestResult = { rows: [], summary: null };
  let latestInput = null;

  // ---------------- DOM取得ヘルパー ----------------
  const el = (id) => document.getElementById(id);

  function debounce(fn, wait) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  }

  // ---------------- フォーム <-> state ----------------
  function readFormState() {
    const repaymentType = document.querySelector('input[name="repaymentType"]:checked').value;
    const loan2RepaymentTypeEl = document.querySelector('input[name="loan2RepaymentType"]:checked');
    const loan2AmountRaw = el("loan2Amount").value;
    return {
      propertyPrice: Number(el("propertyPrice").value) || 0,
      renovationCost: Number(el("renovationCost").value) || 0,
      loanAmount: Number(el("loanAmount").value) || 0,
      annualRate: Number(el("annualRate").value) || 0,
      startMonth: el("startMonth").value || "",
      termYears: Number(el("termYears").value) || 0,
      termMonthsExtra: Number(el("termMonthsExtra").value) || 0,
      repaymentType,
      loan2Amount: loan2AmountRaw === "" ? 0 : Number(loan2AmountRaw) || 0,
      loan2AnnualRate: Number(el("loan2AnnualRate").value) || 0,
      loan2TermYears: Number(el("loan2TermYears").value) || 0,
      loan2TermMonthsExtra: Number(el("loan2TermMonthsExtra").value) || 0,
      loan2RepaymentType: loan2RepaymentTypeEl ? loan2RepaymentTypeEl.value : "equalPrincipal",
      graceMonths: Number(el("graceMonths").value) || 0,
      graceRate: el("graceRate").value === "" ? null : Number(el("graceRate").value),
      rateChanges: rateChangeRows.map((r) => ({ month: Number(r.month) || 1, annualRatePercent: Number(r.rate) || 0 })),
      prepayments: prepaymentRows.map((r) => ({ month: Number(r.month) || 1, amount: Number(r.amount) || 0, type: r.type })),
      scenarioDelta1: Number(el("scenarioDelta1").value) || 0,
      scenarioDelta2: Number(el("scenarioDelta2").value) || 0,
      scenarioDelta3: Number(el("scenarioDelta3").value) || 0,
      monthlyRent: Number(el("monthlyRent").value) || 0,
    };
  }

  function migrateLegacyState(state) {
    if (!state) return state;
    if (state.ownFunds == null && state.downPayment != null) state.ownFunds = state.downPayment;
    if (state.propertyPrice == null && state.loanAmount != null && state.ownFunds != null) {
      state.propertyPrice = state.loanAmount;
      state.loanAmount = null;
    }
    if (state.loanAmount == null && state.propertyPrice != null) {
      const acquisition = (Number(state.propertyPrice) || 0) + (Number(state.renovationCost) || 0);
      const own = Number(state.ownFunds) || 0;
      state.loanAmount = Math.max(acquisition - own, 0);
    }
    if (state.loan2Amount == null) state.loan2Amount = 0;
    if (state.loan2AnnualRate == null) state.loan2AnnualRate = state.annualRate != null ? state.annualRate : 3;
    if (state.loan2TermYears == null) state.loan2TermYears = state.termYears != null ? state.termYears : 20;
    if (state.loan2TermMonthsExtra == null) state.loan2TermMonthsExtra = state.termMonthsExtra != null ? state.termMonthsExtra : 0;
    if (state.loan2RepaymentType == null) state.loan2RepaymentType = state.repaymentType || "equalPrincipal";
    return state;
  }

  function applyStateToForm(state) {
    if (!state) return;
    state = migrateLegacyState(state);
    if (state.propertyPrice != null) el("propertyPrice").value = state.propertyPrice;
    el("renovationCost").value = state.renovationCost ? state.renovationCost : "";
    if (state.loanAmount != null) el("loanAmount").value = state.loanAmount;
    if (state.annualRate != null) el("annualRate").value = state.annualRate;
    if (state.startMonth != null) el("startMonth").value = state.startMonth;
    if (state.termYears != null) el("termYears").value = state.termYears;
    if (state.termMonthsExtra != null) el("termMonthsExtra").value = state.termMonthsExtra;
    if (state.repaymentType) {
      const radio = document.querySelector(`input[name="repaymentType"][value="${state.repaymentType}"]`);
      if (radio) radio.checked = true;
    }
    el("loan2Amount").value = state.loan2Amount ? state.loan2Amount : "";
    if (state.loan2AnnualRate != null) el("loan2AnnualRate").value = state.loan2AnnualRate;
    if (state.loan2TermYears != null) el("loan2TermYears").value = state.loan2TermYears;
    if (state.loan2TermMonthsExtra != null) el("loan2TermMonthsExtra").value = state.loan2TermMonthsExtra;
    if (state.loan2RepaymentType) {
      const radio2 = document.querySelector(`input[name="loan2RepaymentType"][value="${state.loan2RepaymentType}"]`);
      if (radio2) radio2.checked = true;
    }
    const loan2Panel = el("loan2Panel");
    if (loan2Panel) loan2Panel.open = Number(state.loan2Amount) > 0;
    if (state.graceMonths != null) el("graceMonths").value = state.graceMonths;
    el("graceRate").value = state.graceRate == null ? "" : state.graceRate;
    if (state.scenarioDelta1 != null) el("scenarioDelta1").value = state.scenarioDelta1;
    if (state.scenarioDelta2 != null) el("scenarioDelta2").value = state.scenarioDelta2;
    if (state.scenarioDelta3 != null) el("scenarioDelta3").value = state.scenarioDelta3;
    el("monthlyRent").value = state.monthlyRent ? state.monthlyRent : "";

    rateChangeRows = (state.rateChanges || []).map((r) => ({ id: rowIdSeq++, month: r.month, rate: r.annualRatePercent }));
    prepaymentRows = (state.prepayments || []).map((p) => ({ id: rowIdSeq++, month: p.month, amount: p.amount, type: p.type }));
    renderRateChangeList();
    renderPrepaymentList();
  }

  // ---------------- 動的リスト: 金利変更 ----------------
  function renderRateChangeList() {
    const container = el("rateChangeList");
    if (rateChangeRows.length === 0) {
      container.innerHTML = '<p class="empty-hint">登録されている金利変更はありません。</p>';
      return;
    }
    container.innerHTML = "";
    for (const row of rateChangeRows) {
      const div = document.createElement("div");
      div.className = "dynamic-row";
      div.innerHTML = `
        <label class="field">
          <span class="field__label">何ヶ月目から</span>
          <input type="number" inputmode="numeric" min="1" step="1" value="${row.month ?? ""}" data-role="month" />
        </label>
        <label class="field">
          <span class="field__label">変更後の年利 <span class="field__unit">%</span></span>
          <input type="number" inputmode="decimal" min="0" step="0.01" value="${row.rate ?? ""}" data-role="rate" />
        </label>
        <button type="button" class="btn btn--danger" data-role="remove">削除</button>
      `;
      div.querySelector('[data-role="month"]').addEventListener("input", (e) => {
        row.month = e.target.value;
        scheduleRecalc();
      });
      div.querySelector('[data-role="rate"]').addEventListener("input", (e) => {
        row.rate = e.target.value;
        scheduleRecalc();
      });
      div.querySelector('[data-role="remove"]').addEventListener("click", () => {
        rateChangeRows = rateChangeRows.filter((r) => r.id !== row.id);
        renderRateChangeList();
        scheduleRecalc();
      });
      container.appendChild(div);
    }
  }

  function addRateChangeRow() {
    rateChangeRows.push({ id: rowIdSeq++, month: 12, rate: (Number(el("annualRate").value) || 0) + 1 });
    renderRateChangeList();
    scheduleRecalc();
  }

  // ---------------- 動的リスト: 繰り上げ返済 ----------------
  function renderPrepaymentList() {
    const container = el("prepaymentList");
    if (prepaymentRows.length === 0) {
      container.innerHTML = '<p class="empty-hint">登録されている繰り上げ返済はありません。</p>';
      return;
    }
    container.innerHTML = "";
    for (const row of prepaymentRows) {
      const div = document.createElement("div");
      div.className = "dynamic-row dynamic-row--triple";
      div.innerHTML = `
        <label class="field">
          <span class="field__label">実行月（何ヶ月目）</span>
          <input type="number" inputmode="numeric" min="1" step="1" value="${row.month ?? ""}" data-role="month" />
        </label>
        <label class="field">
          <span class="field__label">繰上げ額 <span class="field__unit">円</span></span>
          <input type="number" inputmode="numeric" min="0" step="10000" value="${row.amount ?? ""}" data-role="amount" />
        </label>
        <label class="field">
          <span class="field__label">種別</span>
          <select data-role="type">
            <option value="shortenTerm" ${row.type === "shortenTerm" ? "selected" : ""}>期間短縮型</option>
            <option value="reducePayment" ${row.type === "reducePayment" ? "selected" : ""}>返済額軽減型</option>
          </select>
        </label>
        <button type="button" class="btn btn--danger" data-role="remove">削除</button>
      `;
      div.querySelector('[data-role="month"]').addEventListener("input", (e) => {
        row.month = e.target.value;
        scheduleRecalc();
      });
      div.querySelector('[data-role="amount"]').addEventListener("input", (e) => {
        row.amount = e.target.value;
        scheduleRecalc();
      });
      div.querySelector('[data-role="type"]').addEventListener("change", (e) => {
        row.type = e.target.value;
        scheduleRecalc();
      });
      div.querySelector('[data-role="remove"]').addEventListener("click", () => {
        prepaymentRows = prepaymentRows.filter((r) => r.id !== row.id);
        renderPrepaymentList();
        scheduleRecalc();
      });
      container.appendChild(div);
    }
  }

  function addPrepaymentRow() {
    prepaymentRows.push({ id: rowIdSeq++, month: 24, amount: 1000000, type: "shortenTerm" });
    renderPrepaymentList();
    scheduleRecalc();
  }

  // ---------------- 計算入力の組み立て ----------------
  function acquisitionCostFrom(state) {
    return (Number(state.propertyPrice) || 0) + (Number(state.renovationCost) || 0);
  }

  function loan2Active(state) {
    return (Number(state.loan2Amount) || 0) > 0;
  }

  function totalLoanAmount(state) {
    return Math.max(Number(state.loanAmount) || 0, 0) + (loan2Active(state) ? Math.max(Number(state.loan2Amount) || 0, 0) : 0);
  }

  function ownFundsFrom(state, acquisitionCost) {
    const acq = acquisitionCost != null ? acquisitionCost : acquisitionCostFrom(state);
    return Math.max(acq - totalLoanAmount(state), 0);
  }

  function repaymentTypeLabel(type) {
    return type === "equalPayment" ? "元利均等返済" : "元金均等返済";
  }

  function buildLoan1CalcInput(state, rateOverridePercent) {
    const delta = rateOverridePercent || 0;
    return {
      principal: Math.max(Number(state.loanAmount) || 0, 0),
      annualRatePercent: state.annualRate + delta,
      termMonths: state.termYears * 12 + state.termMonthsExtra,
      repaymentType: state.repaymentType,
      graceMonths: state.graceMonths,
      graceAnnualRatePercent: state.graceRate == null ? null : state.graceRate + delta,
      rateChanges: state.rateChanges
        .filter((r) => r.month >= 1)
        .map((r) => ({ month: r.month, annualRatePercent: r.annualRatePercent + delta })),
      prepayments: state.prepayments.filter((p) => p.month >= 1 && p.amount > 0),
    };
  }

  function buildLoan2CalcInput(state, rateOverridePercent) {
    if (!loan2Active(state)) return null;
    const delta = rateOverridePercent || 0;
    return {
      principal: Math.max(Number(state.loan2Amount) || 0, 0),
      annualRatePercent: state.loan2AnnualRate + delta,
      termMonths: state.loan2TermYears * 12 + state.loan2TermMonthsExtra,
      repaymentType: state.loan2RepaymentType,
      graceMonths: 0,
      graceAnnualRatePercent: null,
      rateChanges: [],
      prepayments: [],
    };
  }

  function buildCalcBundle(state, rateOverridePercent) {
    const acquisitionCost = acquisitionCostFrom(state);
    const loan1 = buildLoan1CalcInput(state, rateOverridePercent);
    const loan2 = buildLoan2CalcInput(state, rateOverridePercent);
    const principal = totalLoanAmount(state);
    const dual = !!loan2;
    return {
      acquisitionCost,
      ownFunds: ownFundsFrom(state, acquisitionCost),
      principal,
      dual,
      loan1,
      loan2,
      termMonths: Math.max(loan1.termMonths, loan2 ? loan2.termMonths : 0),
      annualRatePercent: loan1.annualRatePercent,
      repaymentType: dual ? "combined" : loan1.repaymentType,
      graceMonths: loan1.graceMonths,
      graceAnnualRatePercent: loan1.graceAnnualRatePercent,
      rateChanges: loan1.rateChanges,
      prepayments: loan1.prepayments,
    };
  }

  /** 後方互換: 単体計算用。シナリオ表などから呼ばれる場合は合算結果を返す */
  function buildCalcInput(state, rateOverridePercent) {
    return buildCalcBundle(state, rateOverridePercent);
  }

  function runCombinedSchedule(state, rateOverridePercent) {
    const bundle = buildCalcBundle(state, rateOverridePercent);
    const inputs = [bundle.loan1];
    if (bundle.loan2) inputs.push(bundle.loan2);
    const result = window.LoanCalc.generateCombinedSchedule(inputs);
    return { bundle, result };
  }

  function annualPaymentFromSummary(summary) {
    return summary.firstPayment * 12;
  }

  function repaymentRatio(summary, monthlyRent) {
    if (!(monthlyRent > 0)) return null;
    const annualRent = monthlyRent * 12;
    if (!(annualRent > 0)) return null;
    return (annualPaymentFromSummary(summary) / annualRent) * 100;
  }

  // 表面利回り = 月額家賃収入 × 12 ÷ 取得費用（物件価格 + リフォーム費用）
  function grossYield(state) {
    if (!(state.monthlyRent > 0)) return null;
    const acquisitionCost = acquisitionCostFrom(state);
    if (!(acquisitionCost > 0)) return null;
    const annualRent = state.monthlyRent * 12;
    return (annualRent / acquisitionCost) * 100;
  }

  // ---------------- 描画 ----------------
  function summaryCardHtml(c) {
    const accent = c.accent ? " summary-card--accent" : "";
    return `
      <div class="summary-card${accent}">
        <div class="summary-card__label">${c.label}</div>
        ${c.hint ? `<div class="summary-card__hint">${c.hint}</div>` : ""}
        <div class="summary-card__value">${c.value}</div>
      </div>
    `;
  }

  function summaryCardsHtml(cards) {
    return cards.map(summaryCardHtml).join("");
  }

  function renderSummary(state, calcInput, result) {
    const { summary } = result;
    const dual = !!calcInput.dual;
    const parts = result.parts || [];
    const s1 = parts[0] && parts[0].summary ? parts[0].summary : null;
    const s2 = parts[1] && parts[1].summary ? parts[1].summary : null;
    const isEqualPayment = !dual && state.repaymentType === "equalPayment";
    const hasVariability =
      dual ||
      calcInput.rateChanges.length > 0 ||
      calcInput.prepayments.some((p) => p.type === "reducePayment") ||
      state.repaymentType === "equalPrincipal";

    let html;
    if (dual && s1 && s2) {
      const loan1Cards = [
        { label: "借入金額", value: F.formatYen(calcInput.loan1.principal) },
        { label: "毎月の返済額（初回）", value: F.formatYen(s1.firstPayment) },
        { label: "総返済額", value: F.formatYen(s1.totalPayment) },
      ];
      const loan2Cards = [
        { label: "借入金額", value: F.formatYen(calcInput.loan2.principal) },
        { label: "毎月の返済額（初回）", value: F.formatYen(s2.firstPayment) },
        { label: "総返済額", value: F.formatYen(s2.totalPayment) },
      ];
      const totalCards = [
        {
          label: "月額返済の合計（初回）",
          hint: "ローン1 + ローン2",
          value: F.formatYen(summary.firstPayment),
          accent: true,
        },
        {
          label: "総返済額の合計",
          hint: "ローン1 + ローン2",
          value: F.formatYen(summary.totalPayment),
          accent: true,
        },
        { label: "総利息の合計", value: F.formatYen(summary.totalInterest) },
        {
          label: "完済までの期間",
          value: summary.payoffMonth ? `${F.formatMonthsToYM(summary.payoffMonth)}　・${summary.payoffMonth}回` : "-",
        },
      ];
      const yieldPct = grossYield(state);
      if (yieldPct != null) {
        totalCards.push({ label: "表面利回り", hint: "年額家賃 ÷ 取得費用", value: F.formatPercent(yieldPct) });
      }
      const ratio = repaymentRatio(summary, state.monthlyRent);
      if (ratio != null) {
        totalCards.push({ label: "返済比率", value: F.formatRatio(ratio) });
      }

      html = `
        <div class="summary-stack">
          <section class="summary-loan-block">
            <h3 class="summary-loan-block__title">ローン1</h3>
            <div class="summary-grid summary-grid--loan">${summaryCardsHtml(loan1Cards)}</div>
          </section>
          <section class="summary-loan-block">
            <h3 class="summary-loan-block__title">ローン2</h3>
            <div class="summary-grid summary-grid--loan">${summaryCardsHtml(loan2Cards)}</div>
          </section>
          <section class="summary-loan-block summary-loan-block--total">
            <h3 class="summary-loan-block__title">合計サマリー</h3>
            <div class="summary-grid summary-grid--total">${summaryCardsHtml(totalCards)}</div>
          </section>
        </div>
      `;
    } else {
      const cards = [
        { label: "借入金額", value: F.formatYen(calcInput.principal) },
        {
          label: isEqualPayment && !hasVariability ? "毎月の返済額" : "毎月の返済額（初回）",
          value: F.formatYen(summary.firstPayment),
        },
      ];
      if (!isEqualPayment || hasVariability) {
        cards.push({ label: "毎月の返済額（最終回）", value: F.formatYen(summary.lastPayment) });
      }
      cards.push(
        { label: "総返済額", value: F.formatYen(summary.totalPayment) },
        { label: "総利息", value: F.formatYen(summary.totalInterest) },
        {
          label: "完済までの期間",
          value: summary.payoffMonth ? `${F.formatMonthsToYM(summary.payoffMonth)}　・${summary.payoffMonth}回` : "-",
        }
      );
      const yieldPct = grossYield(state);
      if (yieldPct != null) {
        cards.push({ label: "表面利回り", hint: "年額家賃 ÷ 取得費用", value: F.formatPercent(yieldPct) });
      }
      const ratio = repaymentRatio(summary, state.monthlyRent);
      if (ratio != null) {
        cards.push({ label: "返済比率", value: F.formatRatio(ratio) });
      }
      html = summaryCardsHtml(cards);
    }

    el("summaryGrid").innerHTML = html;
  }

  function renderScenarioTable(state) {
    const scenarios = [
      { label: "現在の金利", delta: 0 },
      { label: `+${state.scenarioDelta1.toFixed(2)}%上昇`, delta: state.scenarioDelta1 },
      { label: `+${state.scenarioDelta2.toFixed(2)}%上昇`, delta: state.scenarioDelta2 },
      { label: `+${state.scenarioDelta3.toFixed(2)}%上昇`, delta: state.scenarioDelta3 },
    ];
    const showRatio = state.monthlyRent > 0;
    const dual = loan2Active(state);
    const table = el("scenarioTable");
    table.classList.toggle("hide-ratio", !showRatio);

    const tbody = table.querySelector("tbody");
    tbody.innerHTML = scenarios
      .map((s) => {
        const { result } = runCombinedSchedule(state, s.delta);
        const { summary } = result;
        const annualPay = annualPaymentFromSummary(summary);
        const ratio = repaymentRatio(summary, state.monthlyRent);
        const rateLabel = dual
          ? `${F.formatPercent(state.annualRate + s.delta)} / ${F.formatPercent(state.loan2AnnualRate + s.delta)}`
          : F.formatPercent(state.annualRate + s.delta);
        return `
          <tr>
            <td>${s.label}</td>
            <td>${rateLabel}</td>
            <td>${F.formatYen(summary.firstPayment)}</td>
            <td>${F.formatYen(annualPay)}</td>
            <td class="col-ratio">${ratio == null ? "-" : F.formatRatio(ratio)}</td>
            <td>${F.formatYen(summary.totalPayment)}</td>
            <td>${F.formatYen(summary.totalInterest)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderScheduleYearsHtml(rows, startMonth) {
    if (!rows || !rows.length) {
      return '<p class="empty-hint">該当する返済はありません。</p>';
    }
    const showDate = !!startMonth;
    const years = window.LoanChart.groupByYear(rows);
    return years
      .map((yearRows, idx) => {
        const yearNo = idx + 1;
        const startM = yearRows[0].month;
        const endM = yearRows[yearRows.length - 1].month;
        const yearInterest = yearRows.reduce((s, r) => s + r.interest, 0);
        const yearPrincipal = yearRows.reduce((s, r) => s + r.principal, 0);

        const bodyRows = yearRows
          .map((r) => {
            const cls = r.prepayment > 0 ? "row--prepay" : r.phase === "grace" ? "row--grace" : "";
            const dateCell = showDate ? `<td>${F.formatCalendarMonth(startMonth, r.month) || "-"}</td>` : "";
            return `<tr class="${cls}"><td>${r.month}</td>${dateCell}<td>${F.formatYen(r.payment)}</td><td>${F.formatYen(r.principal)}</td><td>${F.formatYen(r.interest)}</td><td>${F.formatYen(r.balance)}</td></tr>`;
          })
          .join("");

        return `
          <details class="year-group">
            <summary>
              <span>${yearNo}年目（${startM}〜${endM}回）</span>
              <span class="year-group__sub">元金 ${F.formatYen(yearPrincipal)} / 利息 ${F.formatYen(yearInterest)}</span>
            </summary>
            <div class="table-scroll">
              <table class="schedule-table">
                <thead>
                  <tr>
                    <th>回</th>
                    ${showDate ? "<th>年月</th>" : ""}
                    <th>返済額</th>
                    <th>元金</th>
                    <th>利息</th>
                    <th>残高</th>
                  </tr>
                </thead>
                <tbody>${bodyRows}</tbody>
              </table>
            </div>
          </details>
        `;
      })
      .join("");
  }

  function renderScheduleTable(result, startMonth, dual) {
    const wrap = el("scheduleTable");
    const rows = result && result.rows ? result.rows : [];
    if (!rows.length) {
      wrap.innerHTML = '<p class="empty-hint">条件を入力すると償還表が表示されます。</p>';
      return;
    }

    if (dual && result.parts && result.parts.length >= 2) {
      const p1 = result.parts[0].rows || [];
      const p2 = result.parts[1].rows || [];
      wrap.innerHTML = `
        <section class="schedule-block">
          <h3 class="schedule-block__title">合計（ローン1 + ローン2）</h3>
          ${renderScheduleYearsHtml(rows, startMonth)}
        </section>
        <section class="schedule-block">
          <h3 class="schedule-block__title">ローン1</h3>
          ${renderScheduleYearsHtml(p1, startMonth)}
        </section>
        <section class="schedule-block">
          <h3 class="schedule-block__title">ローン2</h3>
          ${renderScheduleYearsHtml(p2, startMonth)}
        </section>
      `;
      return;
    }

    wrap.innerHTML = renderScheduleYearsHtml(rows, startMonth);
  }

  function buildPdfInputSnapshot(state, calcInput) {
    const dual = !!calcInput.dual;
    const rateChangeLabels = state.rateChanges
      .filter((r) => r.month >= 1)
      .map((r) => `${r.month}ヶ月目〜 ${F.formatPercent(r.annualRatePercent)}`);
    const prepaymentLabels = state.prepayments
      .filter((p) => p.month >= 1 && p.amount > 0)
      .map((p) => `${p.month}ヶ月目 ${F.formatYen(p.amount)}（${p.type === "shortenTerm" ? "期間短縮型" : "返済額軽減型"}）`);

    return {
      propertyPrice: state.propertyPrice,
      renovationCost: state.renovationCost,
      acquisitionCost: calcInput.acquisitionCost,
      ownFunds: calcInput.ownFunds,
      principal: calcInput.principal,
      dual,
      annualRate: state.annualRate,
      termMonths: calcInput.loan1.termMonths,
      repaymentType: state.repaymentType,
      repaymentTypeLabel: repaymentTypeLabel(state.repaymentType),
      loan1: {
        principal: calcInput.loan1.principal,
        annualRate: state.annualRate,
        termMonths: calcInput.loan1.termMonths,
        repaymentTypeLabel: repaymentTypeLabel(state.repaymentType),
      },
      loan2: dual
        ? {
            principal: calcInput.loan2.principal,
            annualRate: state.loan2AnnualRate,
            termMonths: calcInput.loan2.termMonths,
            repaymentTypeLabel: repaymentTypeLabel(state.loan2RepaymentType),
          }
        : null,
      loan1FirstPayment:
        latestResult.parts && latestResult.parts[0] && latestResult.parts[0].summary
          ? latestResult.parts[0].summary.firstPayment
          : null,
      loan1TotalPayment:
        latestResult.parts && latestResult.parts[0] && latestResult.parts[0].summary
          ? latestResult.parts[0].summary.totalPayment
          : null,
      loan2FirstPayment:
        dual && latestResult.parts && latestResult.parts[1] && latestResult.parts[1].summary
          ? latestResult.parts[1].summary.firstPayment
          : null,
      loan2TotalPayment:
        dual && latestResult.parts && latestResult.parts[1] && latestResult.parts[1].summary
          ? latestResult.parts[1].summary.totalPayment
          : null,
      graceMonths: state.graceMonths,
      graceAnnualRatePercent: state.graceRate,
      graceRateLabel: state.graceRate == null ? "" : F.formatPercent(state.graceRate),
      rateChanges: calcInput.rateChanges,
      prepayments: calcInput.prepayments,
      rateChangeLabels,
      prepaymentLabels,
      startMonth: state.startMonth,
      monthlyRent: state.monthlyRent,
      repaymentRatio: repaymentRatio(latestResult.summary, state.monthlyRent),
      grossYield: grossYield(state),
      scenarioDelta1: state.scenarioDelta1,
      scenarioDelta2: state.scenarioDelta2,
      scenarioDelta3: state.scenarioDelta3,
      hasPaymentVariability:
        dual ||
        calcInput.rateChanges.length > 0 ||
        calcInput.prepayments.some((p) => p.type === "reducePayment") ||
        state.repaymentType === "equalPrincipal",
    };
  }

  function renderLoanAmountReadout(state, calcInput) {
    el("acquisitionCostReadoutValue").textContent = F.formatYen(calcInput.acquisitionCost);
    el("ownFundsReadoutValue").textContent = F.formatYen(calcInput.ownFunds);
    const totalRow = el("loanTotalReadoutRow");
    if (totalRow) {
      totalRow.hidden = !calcInput.dual;
      if (calcInput.dual) el("loanTotalReadoutValue").textContent = F.formatYen(calcInput.principal);
    }
    const ownFormula = el("ownFundsFormula");
    if (ownFormula) {
      ownFormula.textContent = calcInput.dual ? "取得費用 − 借入合計" : "取得費用（物件） − 借入金額";
    }
    const warning = el("loanAmountWarning");
    const exceeds = totalLoanAmount(state) > calcInput.acquisitionCost && calcInput.acquisitionCost >= 0;
    warning.hidden = !exceeds;
    if (exceeds) {
      warning.textContent = calcInput.dual
        ? "借入合計が取得費用（物件）を超えているため、自己資金は0円として表示しています。"
        : "借入金額が取得費用（物件）を超えているため、自己資金は0円として表示しています。";
    }
  }

  // ---------------- メイン再計算 ----------------
  function recalcAndRender() {
    const state = readFormState();
    const { bundle: calcInput, result } = runCombinedSchedule(state, 0);

    renderLoanAmountReadout(state, calcInput);

    latestResult = result;
    latestInput = { state, calcInput };

    renderSummary(state, calcInput, result);
    renderScenarioTable(state);
    window.LoanChart.renderBalanceChart("balanceChart", result.rows);
    window.LoanChart.renderBreakdownChart("breakdownChart", result.rows);
    renderScheduleTable(result, state.startMonth, !!calcInput.dual);

    window.LoanShare.saveState(state);
  }

  const scheduleRecalc = debounce(recalcAndRender, 200);

  // ---------------- イベント配線 ----------------
  function wireEvents() {
    const inputIds = [
      "propertyPrice",
      "renovationCost",
      "loanAmount",
      "annualRate",
      "startMonth",
      "termYears",
      "termMonthsExtra",
      "loan2Amount",
      "loan2AnnualRate",
      "loan2TermYears",
      "loan2TermMonthsExtra",
      "graceMonths",
      "graceRate",
      "scenarioDelta1",
      "scenarioDelta2",
      "scenarioDelta3",
      "monthlyRent",
    ];
    inputIds.forEach((id) => el(id).addEventListener("input", scheduleRecalc));
    document.querySelectorAll('input[name="repaymentType"]').forEach((r) => r.addEventListener("change", scheduleRecalc));
    document.querySelectorAll('input[name="loan2RepaymentType"]').forEach((r) => r.addEventListener("change", scheduleRecalc));

    el("addRateChange").addEventListener("click", addRateChangeRow);
    el("addPrepayment").addEventListener("click", addPrepaymentRow);

    el("toggleAllYears").addEventListener("click", () => {
      const groups = document.querySelectorAll(".year-group");
      const shouldOpen = el("toggleAllYears").textContent === "すべて展開";
      groups.forEach((g) => (g.open = shouldOpen));
      el("toggleAllYears").textContent = shouldOpen ? "すべて折りたたむ" : "すべて展開";
    });

    el("copyShareLink").addEventListener("click", async () => {
      const state = readFormState();
      const url = window.LoanShare.buildShareUrl(state);
      try {
        await navigator.clipboard.writeText(url);
        showStatus("共有用リンクをコピーしました。");
      } catch (e) {
        showStatus(url, true);
      }
    });

    el("resetToDefaults").addEventListener("click", resetFormToDefaults);

    el("exportPdf").addEventListener("click", async () => {
      const btn = el("exportPdf");
      const original = btn.textContent;
      btn.disabled = true;
      btn.textContent = "PDFを作成中...";
      try {
        const snapshot = buildPdfInputSnapshot(latestInput.state, latestInput.calcInput);
        const result = await window.LoanPdf.exportSchedulePdf({
          rows: latestResult.rows,
          summary: latestResult.summary,
          input: snapshot,
          parts: latestResult.parts || [],
        });
        if (result && result.method === "share") {
          showStatus(`共有シートから保存できます（約${result.sizeKb || "?"}KB）`);
        } else if (result && result.method === "download") {
          showStatus(`PDFを保存しました（約${result.sizeKb || "?"}KB）`);
        }
      } catch (e) {
        console.error(e);
        alert("PDFの作成に失敗しました。もう一度お試しください。");
      } finally {
        btn.disabled = false;
        btn.textContent = original;
      }
    });
  }

  function resetFormToDefaults() {
    const ids = [
      "propertyPrice",
      "renovationCost",
      "loanAmount",
      "annualRate",
      "startMonth",
      "termYears",
      "termMonthsExtra",
      "loan2Amount",
      "loan2AnnualRate",
      "loan2TermYears",
      "loan2TermMonthsExtra",
      "graceMonths",
      "graceRate",
      "scenarioDelta1",
      "scenarioDelta2",
      "scenarioDelta3",
      "monthlyRent",
    ];
    ids.forEach((id) => {
      const input = el(id);
      input.value = input.defaultValue;
    });
    document.querySelectorAll('input[name="repaymentType"]').forEach((r) => {
      r.checked = r.defaultChecked;
    });
    document.querySelectorAll('input[name="loan2RepaymentType"]').forEach((r) => {
      r.checked = r.defaultChecked;
    });
    rateChangeRows = [];
    prepaymentRows = [];
    renderRateChangeList();
    renderPrepaymentList();
    document.querySelectorAll("details.card--collapsible").forEach((d) => {
      d.open = false;
    });
    const toggle = el("toggleAllYears");
    if (toggle) toggle.textContent = "すべて展開";
    if (window.location.search) {
      const url = new URL(window.location.href);
      url.search = "";
      history.replaceState(null, "", url.pathname + url.hash);
    }
    recalcAndRender();
    showStatus("入力を初期状態に戻しました。");
  }

  function showStatus(text) {
    const status = el("shareStatus");
    status.textContent = text;
    clearTimeout(showStatus._t);
    showStatus._t = setTimeout(() => {
      status.textContent = "";
    }, 4000);
  }

  // ---------------- 初期化 ----------------
  function init() {
    const fromQuery = window.LoanShare.decodeStateFromQuery(window.location.search);
    const fromStorage = window.LoanShare.loadState();
    const initial = fromQuery || fromStorage;
    if (initial) applyStateToForm(initial);
    else {
      renderRateChangeList();
      renderPrepaymentList();
    }

    wireEvents();
    recalcAndRender();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
