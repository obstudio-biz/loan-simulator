/**
 * 単独ローン・2本合算の計算妥当性テスト
 * 実行: node js/calc.test.dual.js
 */
const LoanCalc = require("./calc.js");

let failed = 0;
function assertClose(actual, expected, tol, label) {
  const ok = Math.abs(Number(actual) - Number(expected)) <= tol;
  console.log(`${ok ? "OK  " : "NG !!"} ${label}: actual=${actual} expected≈${expected}`);
  if (!ok) failed += 1;
}
function assert(cond, label) {
  console.log(`${cond ? "OK  " : "NG !!"} ${label}`);
  if (!cond) failed += 1;
}

function pmt(rate, nper, pv) {
  if (Math.abs(rate) < 1e-12) return pv / nper;
  return (rate * pv) / (1 - Math.pow(1 + rate, -nper));
}

console.log("=== 単独: 元利均等 数式一致 ===");
{
  const principal = 30000000;
  const annual = 3;
  const months = 240;
  const monthlyRate = annual / 1200;
  const expectedPay = pmt(monthlyRate, months, principal);
  const { rows, summary } = LoanCalc.generateSchedule({
    principal,
    annualRatePercent: annual,
    termMonths: months,
    repaymentType: "equalPayment",
  });
  assertClose(rows[0].payment, expectedPay, 0.02, "初回返済額 = PMT");
  assertClose(rows.length, months, 0, "回数");
  assertClose(rows[rows.length - 1].balance, 0, 1, "完済残高");
  assertClose(summary.totalPrincipal, principal, 2, "元金合計");
  assertClose(summary.firstPayment, rows[0].payment, 0.01, "summary.firstPayment");
}

console.log("\n=== 単独: 元金均等 ===");
{
  const principal = 30000000;
  const months = 240;
  const monthlyPrincipal = principal / months;
  const { rows, summary } = LoanCalc.generateSchedule({
    principal,
    annualRatePercent: 3,
    termMonths: months,
    repaymentType: "equalPrincipal",
  });
  assertClose(rows[0].principal, monthlyPrincipal, 0.02, "初回元金");
  assertClose(rows[0].interest, principal * (3 / 1200), 0.02, "初回利息");
  assertClose(rows[0].payment, monthlyPrincipal + principal * (3 / 1200), 0.02, "初回返済額");
  assertClose(rows[rows.length - 1].balance, 0, 1, "完済残高");
  assertClose(summary.totalPrincipal, principal, 2, "元金合計");
  // 最終回の返済額は初回より小さい
  assert(rows[rows.length - 1].payment < rows[0].payment, "元金均等は返済額が逓減");
}

console.log("\n=== 2本合算: 同じ条件の2本 = 2倍 ===");
{
  const one = {
    principal: 10000000,
    annualRatePercent: 2.5,
    termMonths: 120,
    repaymentType: "equalPayment",
  };
  const a = LoanCalc.generateSchedule(one);
  const combined = LoanCalc.generateCombinedSchedule([one, { ...one }]);
  assert(combined.parts.length === 2, "parts が2本");
  assertClose(combined.rows.length, a.rows.length, 0, "合算回数 = 単体回数");
  assertClose(combined.summary.firstPayment, a.summary.firstPayment * 2, 0.05, "初回返済 = 2倍");
  assertClose(combined.summary.totalPayment, a.summary.totalPayment * 2, 0.1, "総返済 = 2倍");
  assertClose(combined.summary.totalInterest, a.summary.totalInterest * 2, 0.1, "総利息 = 2倍");
  assertClose(combined.summary.totalPrincipal, 20000000, 2, "元金合計 = 2本分");
  for (let i = 0; i < a.rows.length; i += 17) {
    const m = a.rows[i].month;
    const cr = combined.rows.find((r) => r.month === m);
    assertClose(cr.payment, a.rows[i].payment * 2, 0.05, `月${m} 返済2倍`);
    assertClose(cr.balance, a.rows[i].balance * 2, 0.05, `月${m} 残高2倍`);
  }
}

console.log("\n=== 2本合算: 異なる条件でも月次加算が一致 ===");
{
  const loan1 = {
    principal: 27000000,
    annualRatePercent: 3.2,
    termMonths: 264, // 22年
    repaymentType: "equalPrincipal",
  };
  const loan2 = {
    principal: 8000000,
    annualRatePercent: 1.8,
    termMonths: 120, // 10年（短い）
    repaymentType: "equalPayment",
  };
  const r1 = LoanCalc.generateSchedule(loan1);
  const r2 = LoanCalc.generateSchedule(loan2);
  const combined = LoanCalc.generateCombinedSchedule([loan1, loan2]);

  assertClose(combined.parts[0].summary.totalPrincipal, 27000000, 2, "parts[0] 元金");
  assertClose(combined.parts[1].summary.totalPrincipal, 8000000, 2, "parts[1] 元金");
  assertClose(
    combined.summary.firstPayment,
    r1.summary.firstPayment + r2.summary.firstPayment,
    0.05,
    "初回 = L1+L2"
  );
  assertClose(
    combined.summary.totalPayment,
    r1.summary.totalPayment + r2.summary.totalPayment,
    0.2,
    "総返済 = L1+L2"
  );
  assertClose(
    combined.summary.totalInterest,
    r1.summary.totalInterest + r2.summary.totalInterest,
    0.2,
    "総利息 = L1+L2"
  );
  assertClose(combined.rows.length, Math.max(r1.rows.length, r2.rows.length), 0, "回数 = 長い方");

  const map1 = new Map(r1.rows.map((r) => [r.month, r]));
  const map2 = new Map(r2.rows.map((r) => [r.month, r]));
  let sampleFails = 0;
  for (const row of combined.rows) {
    const a = map1.get(row.month);
    const b = map2.get(row.month);
    const pay = (a ? a.payment : 0) + (b ? b.payment : 0);
    const bal = (a ? a.balance : 0) + (b ? b.balance : 0);
    const prin = (a ? a.principal : 0) + (b ? b.principal : 0);
    const int_ = (a ? a.interest : 0) + (b ? b.interest : 0);
    if (
      Math.abs(row.payment - pay) > 0.05 ||
      Math.abs(row.balance - bal) > 0.05 ||
      Math.abs(row.principal - prin) > 0.05 ||
      Math.abs(row.interest - int_) > 0.05
    ) {
      sampleFails += 1;
      if (sampleFails <= 3) {
        console.log(`NG !! 月${row.month} 合算不一致`, { row, expect: { pay, bal, prin, int_ } });
      }
    }
  }
  assert(sampleFails === 0, `全${combined.rows.length}月の L1+L2 加算一致`);

  // ローン2完済後は L2 残高0のまま、合計残高 = L1残高
  const afterL2 = r2.rows[r2.rows.length - 1].month + 1;
  if (afterL2 <= combined.rows.length) {
    const c = combined.rows.find((r) => r.month === afterL2);
    const a = map1.get(afterL2);
    assertClose(c.balance, a.balance, 0.05, `L2完済後(月${afterL2}) 残高=L1のみ`);
    assertClose(c.payment, a.payment, 0.05, `L2完済後(月${afterL2}) 返済=L1のみ`);
  }
}

console.log("\n=== 2本合算: 片方だけ = 単独と同じ ===");
{
  const loan1 = {
    principal: 15000000,
    annualRatePercent: 2,
    termMonths: 180,
    repaymentType: "equalPayment",
  };
  const only = LoanCalc.generateCombinedSchedule([loan1]);
  const single = LoanCalc.generateSchedule(loan1);
  assertClose(only.summary.totalPayment, single.summary.totalPayment, 0.01, "1本だけ総返済");
  assertClose(only.summary.firstPayment, single.summary.firstPayment, 0.01, "1本だけ初回");
  assert(only.parts.length === 1, "parts長さ1");
}

console.log("\n=== 自己資金計算の前提チェック（借入合計） ===");
{
  // UI側: ownFunds = acquisition - (loan1+loan2) は app の責務。
  // ここでは合算元金が借入合計と一致することを確認。
  const loan1 = { principal: 20000000, annualRatePercent: 3, termMonths: 240, repaymentType: "equalPrincipal" };
  const loan2 = { principal: 5000000, annualRatePercent: 4, termMonths: 60, repaymentType: "equalPayment" };
  const combined = LoanCalc.generateCombinedSchedule([loan1, loan2]);
  assertClose(combined.summary.totalPrincipal, 25000000, 2, "借入合計2500万が元金合計");
}

console.log("\n--------------------");
if (failed) {
  console.log(`FAILED: ${failed} assertion(s)`);
  process.exit(1);
}
console.log("ALL PASSED");
