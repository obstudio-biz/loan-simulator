/**
 * 償還表PDF出力（A4縦・2ページ）
 *
 * jsPDF単体では日本語フォントを標準搭載していないため文字化けする。
 * そのため html2canvas でOfficeBananaカラーのHTMLをスナップショットし、
 * 画像としてjsPDFのページに配置する方式を採用している（サーバー不要・日本語も正しく表示される）。
 * ファイルサイズ: PDF上の表示サイズより巨大なピクセル画像をそのまま埋め込むと十数MBになるため、
 * A4印刷向けの解像度（約144dpi）にいったん縮小してからJPEG化する。
 *
 * 1ページ目: 結果サマリー（取得条件・借入条件・試算カード・金利上昇シナリオ比較・残高推移グラフ）
 * 2ページ目: 年次償還表（月次360行は1枚に収まらないため年次集計）
 */
(function (global) {
  "use strict";

  const DISCLAIMER = "本試算は概算です。実際の金融機関の計算・契約条件とは異なる場合があります。";
  const PDF_WIDTH_PX = 720;
  /** A4に貼る画像の実効解像度（pt→px は 72dpi 基準）。144だと文字が粗く見えるため高めに取る */
  const PDF_RASTER_DPI = 240;
  const PDF_JPEG_QUALITY = 0.9;
  /** 縮小せず引き伸ばすとボケるので、目標DPI以上のピクセル数で撮る（720×3 ≒ 2160px） */
  const PDF_HTML_CAPTURE_SCALE = 3;
  const PDF_CHART_WIDTH = 720;
  const PDF_CHART_HEIGHT = 400;
  const PDF_MAX_RASTER_EDGE_PX = 3200;
  const PDF_BUILD = "20261213k";

  function html2canvasScale() {
    return PDF_HTML_CAPTURE_SCALE;
  }

  function rasterizeCanvasForPdfPage(canvas, imgWidthPt, imgHeightPt) {
    const pxPerPt = PDF_RASTER_DPI / 72;
    let targetW = Math.max(1, Math.round(imgWidthPt * pxPerPt));
    let targetH = Math.max(1, Math.round(imgHeightPt * pxPerPt));
    const edgeCap = Math.min(1, PDF_MAX_RASTER_EDGE_PX / Math.max(targetW, targetH));
    targetW = Math.max(1, Math.round(targetW * edgeCap));
    targetH = Math.max(1, Math.round(targetH * edgeCap));

    if (canvas.width === targetW && canvas.height === targetH) {
      return canvas.toDataURL("image/jpeg", PDF_JPEG_QUALITY);
    }

    const out = document.createElement("canvas");
    out.width = targetW;
    out.height = targetH;
    const ctx = out.getContext("2d");
    if (!ctx) return canvas.toDataURL("image/jpeg", PDF_JPEG_QUALITY);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, targetW, targetH);
    return out.toDataURL("image/jpeg", PDF_JPEG_QUALITY);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function todayLabel() {
    const today = new Date();
    return `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日 作成`;
  }

  function logoSrc() {
    return new URL("assets/bana-loan-logo.png", global.location.href).href;
  }

  function conditionTable(rows) {
    const trs = rows
      .map(([label, value]) => `<tr><td class="label">${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`)
      .join("");
    return `<table class="pdf-condition-table"><tbody>${trs}</tbody></table>`;
  }

  function buildAcquisitionRows(input) {
    const F = global.LoanFormat;
    const rows = [
      ["物件価格", F.formatYen(input.propertyPrice)],
      ["リフォーム費用", F.formatYen(input.renovationCost || 0)],
      ["取得費用（物件）", F.formatYen(input.acquisitionCost)],
      [input.dual ? "借入合計" : "借入金額", F.formatYen(input.principal)],
      ["自己資金", F.formatYen(input.ownFunds)],
    ];
    if (input.monthlyRent > 0) {
      rows.push(["月額家賃収入", F.formatYen(input.monthlyRent)]);
    }
    return rows;
  }

  function buildLoanTermRows(loan, titleExtras) {
    const F = global.LoanFormat;
    if (!loan) return [];
    const rows = [
      ["借入金額", F.formatYen(loan.principal)],
      ["年利", F.formatPercent(loan.annualRate)],
      ["返済期間", F.formatMonthsToYM(loan.termMonths)],
      ["返済方式", loan.repaymentTypeLabel],
    ];
    if (titleExtras && titleExtras.length) rows.push(...titleExtras);
    return rows;
  }

  function buildTermRows(input) {
    const F = global.LoanFormat;
    if (input.dual && input.loan1) {
      const extras = [];
      if (input.graceMonths > 0) {
        extras.push([
          "元金据置（ローン1）",
          `${input.graceMonths}ヶ月${input.graceRateLabel ? "（据置金利 " + input.graceRateLabel + "）" : ""}`,
        ]);
      }
      return buildLoanTermRows(input.loan1, extras);
    }
    const rows = [
      ["年利", F.formatPercent(input.annualRate)],
      ["返済期間", F.formatMonthsToYM(input.termMonths)],
      ["返済方式", input.repaymentTypeLabel],
    ];
    if (input.graceMonths > 0) {
      rows.push([
        "元金据置期間",
        `${input.graceMonths}ヶ月${input.graceRateLabel ? "（据置金利 " + input.graceRateLabel + "）" : ""}`,
      ]);
    }
    if (input.rateChangeLabels && input.rateChangeLabels.length) {
      rows.push(["金利変更", input.rateChangeLabels.join(" / ")]);
    }
    if (input.prepaymentLabels && input.prepaymentLabels.length) {
      rows.push(["繰り上げ返済", input.prepaymentLabels.join(" / ")]);
    }
    return rows;
  }

  function buildLoan2TermRows(input) {
    if (!(input.dual && input.loan2)) return [];
    return buildLoanTermRows(input.loan2, []);
  }

  function monthlyPaymentLabel(input) {
    const isEqualPayment = input.repaymentType !== "equalPrincipal";
    if (!isEqualPayment || input.hasPaymentVariability) return "毎月の返済額（初回）";
    return "毎月の返済額";
  }

  function pdfSummaryItemsHtml(items) {
    return items
      .map(
        ([label, value]) =>
          `<div class="pdf-summary-item"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(value)}</div></div>`
      )
      .join("");
  }

  function buildDualAcquisitionHtml(input) {
    const loan1Extras = [];
    if (input.graceMonths > 0) {
      loan1Extras.push([
        "元金据置",
        `${input.graceMonths}ヶ月${input.graceRateLabel ? "（据置金利 " + input.graceRateLabel + "）" : ""}`,
      ]);
    }
    if (input.rateChangeLabels && input.rateChangeLabels.length) {
      loan1Extras.push(["金利変更", input.rateChangeLabels.join(" / ")]);
    }
    if (input.prepaymentLabels && input.prepaymentLabels.length) {
      loan1Extras.push(["繰り上げ返済", input.prepaymentLabels.join(" / ")]);
    }
    return `
      <div class="pdf-doc__section-title">取得条件</div>
      ${conditionTable(buildAcquisitionRows(input))}
      <table class="pdf-loan-pair" style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:6px;">
        <tr>
          <td style="width:50%;vertical-align:top;padding:0 5px 0 0;">
            <div class="pdf-doc__section-title">ローン1</div>
            ${conditionTable(buildLoanTermRows(input.loan1, loan1Extras))}
          </td>
          <td style="width:50%;vertical-align:top;padding:0 0 0 5px;">
            <div class="pdf-doc__section-title">ローン2</div>
            ${conditionTable(buildLoanTermRows(input.loan2, []))}
          </td>
        </tr>
      </table>
    `;
  }

  function buildDualResultsHtml(summary, input) {
    const F = global.LoanFormat;
    const totalItems = [
      ["月額返済の合計（初回）", F.formatYen(summary.firstPayment)],
      ["総返済額の合計", F.formatYen(summary.totalPayment)],
      ["総利息の合計", F.formatYen(summary.totalInterest)],
    ];
    if (input.grossYield != null) totalItems.push(["表面利回り", F.formatPercent(input.grossYield)]);
    if (input.repaymentRatio != null) totalItems.push(["返済比率", F.formatRatio(input.repaymentRatio)]);
    if (summary.payoffMonth) {
      totalItems.push([
        "完済までの期間",
        `${F.formatMonthsToYM(summary.payoffMonth)}　・${summary.payoffMonth}回`,
      ]);
    }

    const loan1Items = [
      ["毎月の返済額（初回）", F.formatYen(input.loan1FirstPayment)],
      ["総返済額", F.formatYen(input.loan1TotalPayment)],
    ];
    const loan2Items = [
      ["毎月の返済額（初回）", F.formatYen(input.loan2FirstPayment)],
      ["総返済額", F.formatYen(input.loan2TotalPayment)],
    ];

    return `
      <div class="pdf-doc__section-title">合計サマリー</div>
      <div class="pdf-summary-grid">${pdfSummaryItemsHtml(totalItems)}</div>
      <table class="pdf-loan-pair" style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:6px;">
        <tr>
          <td style="width:50%;vertical-align:top;padding:0 5px 0 0;">
            <div class="pdf-doc__section-title">ローン1 返済結果</div>
            <div class="pdf-summary-grid pdf-summary-grid--cols-2">${pdfSummaryItemsHtml(loan1Items)}</div>
          </td>
          <td style="width:50%;vertical-align:top;padding:0 0 0 5px;">
            <div class="pdf-doc__section-title">ローン2 返済結果</div>
            <div class="pdf-summary-grid pdf-summary-grid--cols-2">${pdfSummaryItemsHtml(loan2Items)}</div>
          </td>
        </tr>
      </table>
    `;
  }

  function buildSummaryGridHtml(summary, input) {
    const F = global.LoanFormat;
    const items = [
      [monthlyPaymentLabel(input), F.formatYen(summary.firstPayment)],
      ["総返済額", F.formatYen(summary.totalPayment)],
      ["総利息", F.formatYen(summary.totalInterest)],
    ];
    if (input && input.grossYield != null) items.push(["表面利回り", F.formatPercent(input.grossYield)]);
    if (input && input.repaymentRatio != null) items.push(["返済比率", F.formatRatio(input.repaymentRatio)]);
    const cols = items.length >= 5 ? "pdf-summary-grid pdf-summary-grid--cols-5" : "pdf-summary-grid";
    return `<div class="${cols}">${pdfSummaryItemsHtml(items)}</div>`;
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

  function buildScenarioLoanInputs(input, delta) {
    const grace = input.graceAnnualRatePercent;
    const loan1 = {
      principal: (input.loan1 && input.loan1.principal) || input.principal,
      annualRatePercent: input.annualRate + delta,
      termMonths: (input.loan1 && input.loan1.termMonths) || input.termMonths,
      repaymentType: input.repaymentType || "equalPayment",
      graceMonths: input.graceMonths || 0,
      graceAnnualRatePercent: grace == null ? null : grace + delta,
      rateChanges: (input.rateChanges || []).map((r) => ({
        month: r.month,
        annualRatePercent: r.annualRatePercent + delta,
      })),
      prepayments: input.prepayments || [],
    };
    const list = [loan1];
    if (input.dual && input.loan2 && input.loan2.principal > 0) {
      const type =
        input.loan2.repaymentTypeLabel === "元利均等返済" ? "equalPayment" : "equalPrincipal";
      list.push({
        principal: input.loan2.principal,
        annualRatePercent: input.loan2.annualRate + delta,
        termMonths: input.loan2.termMonths,
        repaymentType: type,
        graceMonths: 0,
        graceAnnualRatePercent: null,
        rateChanges: [],
        prepayments: [],
      });
    }
    return list;
  }

  function buildScenarioRows(input) {
    const F = global.LoanFormat;
    const d1 = Number(input.scenarioDelta1);
    const d2 = Number(input.scenarioDelta2);
    const d3 = Number(input.scenarioDelta3);
    const scenarios = [
      { label: "現在の金利", delta: 0 },
      { label: `+${(Number.isFinite(d1) ? d1 : 0).toFixed(2)}%上昇`, delta: Number.isFinite(d1) ? d1 : 0 },
      { label: `+${(Number.isFinite(d2) ? d2 : 0).toFixed(2)}%上昇`, delta: Number.isFinite(d2) ? d2 : 0 },
      { label: `+${(Number.isFinite(d3) ? d3 : 0).toFixed(2)}%上昇`, delta: Number.isFinite(d3) ? d3 : 0 },
    ];
    return scenarios.map((s) => {
      const { summary } = global.LoanCalc.generateCombinedSchedule(buildScenarioLoanInputs(input, s.delta));
      const rateLabel =
        input.dual && input.loan2
          ? `${F.formatPercent(input.annualRate + s.delta)} / ${F.formatPercent(input.loan2.annualRate + s.delta)}`
          : F.formatPercent(input.annualRate + s.delta);
      return {
        label: s.label,
        rateLabel,
        monthly: summary.firstPayment,
        annual: annualPaymentFromSummary(summary),
        ratio: repaymentRatio(summary, input.monthlyRent),
        totalPayment: summary.totalPayment,
        totalInterest: summary.totalInterest,
      };
    });
  }

  function buildScenarioTableHtml(input) {
    const F = global.LoanFormat;
    const showRatio = input.monthlyRent > 0;
    const rows = buildScenarioRows(input);
    const head = `
      <tr>
        <th>シナリオ</th>
        <th>金利</th>
        <th>月額返済額</th>
        <th>年間返済額</th>
        ${showRatio ? "<th>返済比率</th>" : ""}
        <th>総返済額</th>
        <th>総利息</th>
      </tr>
    `;
    const body = rows
      .map((r) => {
        return `<tr>
          <td>${escapeHtml(r.label)}</td>
          <td>${escapeHtml(r.rateLabel)}</td>
          <td>${escapeHtml(F.formatYen(r.monthly))}</td>
          <td>${escapeHtml(F.formatYen(r.annual))}</td>
          ${showRatio ? `<td>${escapeHtml(r.ratio == null ? "-" : F.formatRatio(r.ratio))}</td>` : ""}
          <td>${escapeHtml(F.formatYen(r.totalPayment))}</td>
          <td>${escapeHtml(F.formatYen(r.totalInterest))}</td>
        </tr>`;
      })
      .join("");
    return `<table class="pdf-scenario-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
  }

  function footerHtml() {
    return `<div class="pdf-doc__footer">${escapeHtml(DISCLAIMER)}</div>`;
  }

  function isUsableDataUrl(url) {
    return typeof url === "string" && url.startsWith("data:image") && url.length > 500;
  }

  function formatYenShort(v) {
    if (Math.abs(v) >= 10000) return `${Math.round(v / 10000).toLocaleString("ja-JP")}万`;
    return `${Math.round(v).toLocaleString("ja-JP")}`;
  }

  function captureScreenChart(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width < 16 || canvas.height < 16) return "";
    try {
      const url = canvas.toDataURL("image/png");
      return isUsableDataUrl(url) ? url : "";
    } catch (e) {
      return "";
    }
  }

  function renderOffscreenChart(width, height, config) {
    if (!global.Chart) return "";
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const holder = document.createElement("div");
    holder.style.position = "absolute";
    holder.style.left = "-99999px";
    holder.style.top = "0";
    holder.appendChild(canvas);
    document.body.appendChild(holder);

    try {
      const chart = new global.Chart(canvas, config);
      const url = canvas.toDataURL("image/png");
      chart.destroy();
      return isUsableDataUrl(url) ? url : "";
    } catch (e) {
      return "";
    } finally {
      document.body.removeChild(holder);
    }
  }

  function renderFallbackBalanceChart(rows) {
    if (!rows || !rows.length) return "";
    return renderOffscreenChart(PDF_CHART_WIDTH, PDF_CHART_HEIGHT, {
      type: "line",
      data: {
        labels: rows.map((r) => r.month),
        datasets: [
          {
            label: "残高（円）",
            data: rows.map((r) => r.balance),
            borderColor: "#B08D57",
            backgroundColor: "rgba(176, 141, 87, 0.12)",
            fill: true,
            pointRadius: 0,
            borderWidth: 2,
            tension: 0.1,
          },
        ],
      },
      options: {
        animation: false,
        responsive: false,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            title: { display: true, text: "返済回（月）", color: "#1F1F1F", font: { size: 10 } },
            grid: { color: "#B8B2A7" },
            ticks: { maxTicksLimit: 12, color: "#1F1F1F", font: { size: 9 } },
          },
          y: {
            title: { display: true, text: "残高（円）", color: "#1F1F1F", font: { size: 10 } },
            grid: { color: "#B8B2A7" },
            ticks: {
              color: "#1F1F1F",
              font: { size: 9 },
              callback: (v) => formatYenShort(v),
            },
          },
        },
      },
    });
  }

  function renderFallbackBreakdownChart(rows) {
    if (!rows || !rows.length) return "";
    const yearGroups = groupByYear(rows);
    return renderOffscreenChart(PDF_CHART_WIDTH, PDF_CHART_HEIGHT, {
      type: "bar",
      data: {
        labels: yearGroups.map((_, idx) => `${idx + 1}年目`),
        datasets: [
          { label: "元金", data: yearGroups.map((g) => g.reduce((s, r) => s + r.principal, 0)), backgroundColor: "#4A4F52" },
          { label: "利息", data: yearGroups.map((g) => g.reduce((s, r) => s + r.interest, 0)), backgroundColor: "#B08D57" },
        ],
      },
      options: {
        animation: false,
        responsive: false,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "top", labels: { color: "#1F1F1F", font: { size: 10 }, boxWidth: 10 } },
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            ticks: { color: "#1F1F1F", font: { size: 8 }, maxTicksLimit: 8 },
          },
          y: {
            stacked: true,
            grid: { color: "#B8B2A7" },
            ticks: {
              color: "#1F1F1F",
              font: { size: 9 },
              callback: (v) => formatYenShort(v),
            },
          },
        },
      },
    });
  }

  function captureChartImage(canvasId, fallbackFn, rows) {
    const canvas = document.getElementById(canvasId);
    // 画面チャートは横長のため、2カラム枠にそのまま縮小すると日本語軸が欠ける。
    // アスペクトが枠に近いときだけ toDataURL を使い、それ以外はコンパクト再描画する。
    if (canvas instanceof HTMLCanvasElement && canvas.width >= 16 && canvas.height >= 16) {
      const aspect = canvas.width / canvas.height;
      if (aspect <= 2.4) {
        const fromScreen = captureScreenChart(canvasId);
        if (fromScreen) return fromScreen;
      }
    }
    return fallbackFn(rows);
  }

  /** PDF用: Retinaの画面キャンバス（巨大PNG）を避け、固定サイズで再描画する */
  function captureChartsForPdf(rows) {
    return {
      balanceUrl: renderFallbackBalanceChart(rows),
      breakdownUrl: renderFallbackBreakdownChart(rows),
    };
  }

  function chartColumnHtml(title, dataUrl, alt) {
    if (!dataUrl) return "";
    return `
      <div class="pdf-chart-col">
        <div class="pdf-doc__section-title">${escapeHtml(title)}</div>
        <div class="pdf-chart-wrap">
          <img class="pdf-chart" src="${dataUrl}" alt="${escapeHtml(alt)}" />
        </div>
      </div>
    `;
  }

  function buildChartsHtml(balanceUrl, breakdownUrl) {
    const cols = chartColumnHtml("残高推移", balanceUrl, "残高推移グラフ") + chartColumnHtml("年間の元金・利息内訳", breakdownUrl, "年間の元金・利息内訳グラフ");
    if (!cols.trim()) return "";
    return `<div class="pdf-charts">${cols}</div>`;
  }

  function buildFirstPageHtml(input, summary, charts) {
    const balanceUrl = charts && charts.balanceUrl;
    const breakdownUrl = charts && charts.breakdownUrl;
    return `
      <div class="pdf-doc pdf-doc--page1">
        <img class="pdf-doc__logo" src="${escapeHtml(logoSrc())}" alt="バナローン" />
        <div class="pdf-doc__title">バナローン 試算結果サマリー</div>
        <div class="pdf-doc__subtitle">${escapeHtml(todayLabel())}</div>

        ${
          input.dual
            ? `${buildDualAcquisitionHtml(input)}${buildDualResultsHtml(summary, input)}`
            : `<div class="pdf-doc__section-title">取得条件</div>
        ${conditionTable(buildAcquisitionRows(input))}
        <div class="pdf-doc__section-title">借入条件</div>
        ${conditionTable(buildTermRows(input))}
        <div class="pdf-doc__section-title">試算サマリー</div>
        ${buildSummaryGridHtml(summary, input)}`
        }

        <div class="pdf-doc__section-title">金利上昇シナリオ比較</div>
        ${buildScenarioTableHtml(input)}

        ${buildChartsHtml(balanceUrl, breakdownUrl)}

        ${footerHtml()}
      </div>
    `;
  }

  function groupByYear(rows) {
    if (global.LoanChart && typeof global.LoanChart.groupByYear === "function") {
      return global.LoanChart.groupByYear(rows);
    }
    const years = [];
    for (let i = 0; i < rows.length; i += 12) {
      years.push(rows.slice(i, i + 12));
    }
    return years;
  }

  function buildYearlyRows(rows) {
    return groupByYear(rows).map((yearRows, idx) => ({
      yearIndex: idx + 1,
      startMonthNo: yearRows[0].month,
      endMonthNo: yearRows[yearRows.length - 1].month,
      payment: yearRows.reduce((s, r) => s + r.payment, 0),
      principal: yearRows.reduce((s, r) => s + r.principal, 0),
      interest: yearRows.reduce((s, r) => s + r.interest, 0),
      balance: yearRows[yearRows.length - 1].balance,
      hasGrace: yearRows.some((r) => r.phase === "grace"),
      hasPrepay: yearRows.some((r) => r.prepayment > 0),
    }));
  }

  function yearLabel(yearRow, startMonth) {
    const F = global.LoanFormat;
    if (!startMonth) return `${yearRow.yearIndex}年目`;
    const from = F.formatCalendarMonth(startMonth, yearRow.startMonthNo);
    const to = F.formatCalendarMonth(startMonth, yearRow.endMonthNo);
    if (from && to) return `${yearRow.yearIndex}年目（${from}〜${to}）`;
    return `${yearRow.yearIndex}年目`;
  }

  function yearMark(yearRow) {
    const marks = [];
    if (yearRow.hasGrace) marks.push("据置");
    if (yearRow.hasPrepay) marks.push("繰上");
    return marks.length ? ` ${marks.join("・")}` : "";
  }

  function yearlyTableHtml(yearRows, startMonth, compact) {
    const F = global.LoanFormat;
    const cls = compact ? "pdf-schedule-table pdf-yearly-table pdf-yearly-table--compact" : "pdf-schedule-table pdf-yearly-table";
    const head = `
      <tr>
        <th>年</th>
        <th>返済額合計</th>
        <th>元金</th>
        <th>利息</th>
        <th>期末残高</th>
      </tr>
    `;
    const body = yearRows
      .map((y) => {
        const rowCls = y.hasPrepay ? "row--prepay" : y.hasGrace ? "row--grace" : "";
        const label = `${yearLabel(y, startMonth)}${yearMark(y)}`;
        return `<tr class="${rowCls}">
          <td class="year-cell">${escapeHtml(label)}</td>
          <td>${escapeHtml(F.formatYen(y.payment))}</td>
          <td>${escapeHtml(F.formatYen(y.principal))}</td>
          <td>${escapeHtml(F.formatYen(y.interest))}</td>
          <td>${escapeHtml(F.formatYen(y.balance))}</td>
        </tr>`;
      })
      .join("");
    return `<table class="${cls}"><thead>${head}</thead><tbody>${body}</tbody></table>`;
  }

  function splitYearColumns(years) {
    if (years.length <= 35) return [years];
    const mid = Math.ceil(years.length / 2);
    return [years.slice(0, mid), years.slice(mid)];
  }

  function yearlyTablesHtml(rows, input) {
    const years = buildYearlyRows(rows);
    const compact = years.length > 18;
    const columns = splitYearColumns(years);
    if (columns.length === 1) return yearlyTableHtml(columns[0], input.startMonth, compact);
    return `<div class="pdf-yearly-columns">${columns
      .map((col) => yearlyTableHtml(col, input.startMonth, true))
      .join("")}</div>`;
  }

  function buildYearlyPageHtml(rows, input, parts) {
    const dual = !!(input && input.dual && parts && parts.length >= 2);
    let body;
    if (dual) {
      const loan1Years = buildYearlyRows(parts[0].rows || []);
      const loan2Years = buildYearlyRows(parts[1].rows || []);
      body = `
        <div class="pdf-doc__section-title">合計（ローン1 + ローン2）</div>
        ${yearlyTablesHtml(rows, input)}
        <table class="pdf-loan-pair" style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:8px;">
          <tr>
            <td style="width:50%;vertical-align:top;padding:0 5px 0 0;">
              <div class="pdf-doc__section-title">ローン1</div>
              ${yearlyTableHtml(loan1Years, input.startMonth, true)}
            </td>
            <td style="width:50%;vertical-align:top;padding:0 0 0 5px;">
              <div class="pdf-doc__section-title">ローン2</div>
              ${yearlyTableHtml(loan2Years, input.startMonth, true)}
            </td>
          </tr>
        </table>
      `;
    } else {
      body = `
        <div class="pdf-doc__section-title">年次償還表</div>
        ${yearlyTablesHtml(rows, input)}
      `;
    }

    return `
      <div class="pdf-doc pdf-doc--page2">
        <img class="pdf-doc__logo pdf-doc__logo--small" src="${escapeHtml(logoSrc())}" alt="バナローン" />
        <div class="pdf-doc__title">バナローン 償還表（年次）</div>
        <div class="pdf-doc__subtitle">${escapeHtml(todayLabel())}</div>
        ${body}
        ${footerHtml()}
      </div>
    `;
  }

  function addCanvasAsPage(doc, canvas, margin, pageWidth, pageHeight, isFirst) {
    if (!isFirst) doc.addPage();
    const maxWidth = pageWidth - margin * 2;
    const maxHeight = pageHeight - margin * 2;
    const scale = Math.min(maxWidth / canvas.width, maxHeight / canvas.height, 1);
    const imgWidth = canvas.width * scale;
    const imgHeight = canvas.height * scale;
    const x = margin + (maxWidth - imgWidth) / 2;
    const y = margin;
    const dataUrl = rasterizeCanvasForPdfPage(canvas, imgWidth, imgHeight);
    doc.addImage(dataUrl, "JPEG", x, y, imgWidth, imgHeight, undefined, "MEDIUM");
  }

  function isIOS() {
    const ua = global.navigator && global.navigator.userAgent ? global.navigator.userAgent : "";
    return /iPad|iPhone|iPod/.test(ua) || (global.navigator.platform === "MacIntel" && global.navigator.maxTouchPoints > 1);
  }

  async function savePdfDocument(doc, filename) {
    const blob = doc.output("blob");
    if (!(blob instanceof Blob) || blob.size < 100) {
      throw new Error("PDF blob invalid");
    }
    const file = new File([blob], filename, { type: "application/pdf" });

    const sizeKb = Math.round(blob.size / 1024);
    if (isIOS() && global.navigator.share && global.navigator.canShare) {
      try {
        if (global.navigator.canShare({ files: [file] })) {
          await global.navigator.share({ files: [file], title: "バナローン" });
          return { method: "share", sizeKb, build: PDF_BUILD };
        }
      } catch (e) {
        if (e && e.name === "AbortError") return { method: "share-cancel", sizeKb, build: PDF_BUILD };
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    return { method: "download", sizeKb, build: PDF_BUILD };
  }

  function waitForImages(root) {
    const imgs = [...root.querySelectorAll("img")];
    return Promise.all(
      imgs.map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
        });
      })
    );
  }

  async function renderHtmlToCanvas(container, html) {
    container.innerHTML = html;
    await waitForImages(container);
    const target = container.firstElementChild || container;
    return global.html2canvas(target, {
      scale: html2canvasScale(),
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });
  }

  async function createSchedulePdf({ rows, summary, input, parts }) {
    if (!global.jspdf || !global.html2canvas) {
      throw new Error("PDF libraries missing");
    }

    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 18;

    const container = document.createElement("div");
    container.style.position = "absolute";
    container.style.left = "-99999px";
    container.style.top = "0";
    container.style.width = `${PDF_WIDTH_PX}px`;
    container.style.background = "#ffffff";
    document.body.appendChild(container);

    try {
      const charts = captureChartsForPdf(rows);
      const firstCanvas = await renderHtmlToCanvas(container, buildFirstPageHtml(input, summary, charts));
      addCanvasAsPage(doc, firstCanvas, margin, pageWidth, pageHeight, true);

      const secondCanvas = await renderHtmlToCanvas(container, buildYearlyPageHtml(rows, input, parts));
      addCanvasAsPage(doc, secondCanvas, margin, pageWidth, pageHeight, false);

      return {
        doc,
        pageCount: doc.internal.getNumberOfPages(),
        canvases: [firstCanvas, secondCanvas],
      };
    } finally {
      document.body.removeChild(container);
    }
  }

  function formatManYenForFilename(amount) {
    const yen = Math.round(Number(amount) || 0);
    const man = yen / 10000;
    const display = Number.isInteger(man) ? man : Math.round(man * 10) / 10;
    // カンマ入りだと iPhone の共有先（OneDrive等）で保存エラーになりやすい
    return `${display}万`;
  }

  function formatRateForFilename(rate) {
    const n = Number(rate);
    if (Number.isNaN(n)) return "0pct";
    const trimmed = String(n)
      .replace(/(\.\d*?)0+$/, "$1")
      .replace(/\.$/, "");
    return `${trimmed}pct`;
  }

  function buildPdfFilename(input) {
    const F = global.LoanFormat;
    const amount = formatManYenForFilename(input && input.principal);
    const term = F.formatMonthsToYM(Number(input && input.termMonths) || 0);
    const rate = formatRateForFilename(input && input.annualRate);
    const safe = (s) =>
      String(s)
        .replace(/[\\/:*?"<>|%]/g, "-")
        .replace(/,/g, "")
        .replace(/\s+/g, "");
    return `banaloan_${safe(amount)}_${safe(term)}_${safe(rate)}.pdf`;
  }

  async function exportSchedulePdf(args) {
    if (!global.jspdf || !global.html2canvas) {
      alert("PDF出力に必要なライブラリの読み込みに失敗しました。インターネット接続をご確認のうえ、再読み込みしてください。");
      return;
    }
    const { doc } = await createSchedulePdf(args);
    return savePdfDocument(doc, buildPdfFilename(args && args.input));
  }

  global.LoanPdf = {
    exportSchedulePdf,
    createSchedulePdf,
    buildFirstPageHtml,
    buildYearlyPageHtml,
    buildPdfFilename,
    PDF_BUILD,
  };
})(window);
