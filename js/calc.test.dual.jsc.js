/**
 * macOS JavaScriptCore 用テスト
 * 実行: jsc js/calc.test.dual.jsc.js  （cwd = loan_simulator）
 */
/* global load, LoanCalc, debug, quit */

load("./js/calc.js");

var failed = 0;
function assertClose(actual, expected, tol, label) {
  var ok = Math.abs(Number(actual) - Number(expected)) <= tol;
  debug((ok ? "OK  " : "NG !!") + " " + label + ": actual=" + actual + " expected≈" + expected);
  if (!ok) failed += 1;
}
function assert(cond, label) {
  debug((cond ? "OK  " : "NG !!") + " " + label);
  if (!cond) failed += 1;
}

function pmt(rate, nper, pv) {
  if (Math.abs(rate) < 1e-12) return pv / nper;
  return (rate * pv) / (1 - Math.pow(1 + rate, -nper));
}

debug("=== 単独: 元利均等 数式一致 ===");
{
  var principal = 30000000;
  var annual = 3;
  var months = 240;
  var monthlyRate = annual / 1200;
  var expectedPay = pmt(monthlyRate, months, principal);
  var res = LoanCalc.generateSchedule({
    principal: principal,
    annualRatePercent: annual,
    termMonths: months,
    repaymentType: "equalPayment",
  });
  assertClose(res.rows[0].payment, expectedPay, 0.02, "初回返済額 = PMT");
  assertClose(res.rows.length, months, 0, "回数");
  assertClose(res.rows[res.rows.length - 1].balance, 0, 1, "完済残高");
  assertClose(res.summary.totalPrincipal, principal, 2, "元金合計");
  assertClose(res.summary.firstPayment, res.rows[0].payment, 0.01, "summary.firstPayment");
}

debug("\n=== 単独: 元金均等 ===");
{
  var principal2 = 30000000;
  var months2 = 240;
  var monthlyPrincipal = principal2 / months2;
  var res2 = LoanCalc.generateSchedule({
    principal: principal2,
    annualRatePercent: 3,
    termMonths: months2,
    repaymentType: "equalPrincipal",
  });
  assertClose(res2.rows[0].principal, monthlyPrincipal, 0.02, "初回元金");
  assertClose(res2.rows[0].interest, principal2 * (3 / 1200), 0.02, "初回利息");
  assertClose(res2.rows[0].payment, monthlyPrincipal + principal2 * (3 / 1200), 0.02, "初回返済額");
  assertClose(res2.rows[res2.rows.length - 1].balance, 0, 1, "完済残高");
  assertClose(res2.summary.totalPrincipal, principal2, 2, "元金合計");
  assert(res2.rows[res2.rows.length - 1].payment < res2.rows[0].payment, "元金均等は返済額が逓減");
}

debug("\n=== 2本合算: 同じ条件の2本 = 2倍 ===");
{
  var one = {
    principal: 10000000,
    annualRatePercent: 2.5,
    termMonths: 120,
    repaymentType: "equalPayment",
  };
  var a = LoanCalc.generateSchedule(one);
  var combined = LoanCalc.generateCombinedSchedule([one, Object.assign({}, one)]);
  assert(combined.parts.length === 2, "parts が2本");
  assertClose(combined.rows.length, a.rows.length, 0, "合算回数 = 単体回数");
  assertClose(combined.summary.firstPayment, a.summary.firstPayment * 2, 0.05, "初回返済 = 2倍");
  assertClose(combined.summary.totalPayment, a.summary.totalPayment * 2, 0.1, "総返済 = 2倍");
  assertClose(combined.summary.totalInterest, a.summary.totalInterest * 2, 0.1, "総利息 = 2倍");
  assertClose(combined.summary.totalPrincipal, 20000000, 2, "元金合計 = 2本分");
  for (var i = 0; i < a.rows.length; i += 17) {
    var m = a.rows[i].month;
    var cr = null;
    for (var j = 0; j < combined.rows.length; j++) {
      if (combined.rows[j].month === m) {
        cr = combined.rows[j];
        break;
      }
    }
    assertClose(cr.payment, a.rows[i].payment * 2, 0.05, "月" + m + " 返済2倍");
    assertClose(cr.balance, a.rows[i].balance * 2, 0.05, "月" + m + " 残高2倍");
  }
}

debug("\n=== 2本合算: 異なる条件でも月次加算が一致 ===");
{
  var loan1 = {
    principal: 27000000,
    annualRatePercent: 3.2,
    termMonths: 264,
    repaymentType: "equalPrincipal",
  };
  var loan2 = {
    principal: 8000000,
    annualRatePercent: 1.8,
    termMonths: 120,
    repaymentType: "equalPayment",
  };
  var r1 = LoanCalc.generateSchedule(loan1);
  var r2 = LoanCalc.generateSchedule(loan2);
  var combined2 = LoanCalc.generateCombinedSchedule([loan1, loan2]);

  assertClose(combined2.parts[0].summary.totalPrincipal, 27000000, 2, "parts[0] 元金");
  assertClose(combined2.parts[1].summary.totalPrincipal, 8000000, 2, "parts[1] 元金");
  assertClose(combined2.summary.firstPayment, r1.summary.firstPayment + r2.summary.firstPayment, 0.05, "初回 = L1+L2");
  assertClose(combined2.summary.totalPayment, r1.summary.totalPayment + r2.summary.totalPayment, 0.2, "総返済 = L1+L2");
  assertClose(combined2.summary.totalInterest, r1.summary.totalInterest + r2.summary.totalInterest, 0.2, "総利息 = L1+L2");
  assertClose(combined2.rows.length, Math.max(r1.rows.length, r2.rows.length), 0, "回数 = 長い方");

  var map1 = {};
  for (var i1 = 0; i1 < r1.rows.length; i1++) map1[r1.rows[i1].month] = r1.rows[i1];
  var map2 = {};
  for (var i2 = 0; i2 < r2.rows.length; i2++) map2[r2.rows[i2].month] = r2.rows[i2];

  var sampleFails = 0;
  for (var k = 0; k < combined2.rows.length; k++) {
    var row = combined2.rows[k];
    var aa = map1[row.month];
    var bb = map2[row.month];
    var pay = (aa ? aa.payment : 0) + (bb ? bb.payment : 0);
    var bal = (aa ? aa.balance : 0) + (bb ? bb.balance : 0);
    var prin = (aa ? aa.principal : 0) + (bb ? bb.principal : 0);
    var int_ = (aa ? aa.interest : 0) + (bb ? bb.interest : 0);
    if (
      Math.abs(row.payment - pay) > 0.05 ||
      Math.abs(row.balance - bal) > 0.05 ||
      Math.abs(row.principal - prin) > 0.05 ||
      Math.abs(row.interest - int_) > 0.05
    ) {
      sampleFails += 1;
      if (sampleFails <= 3) {
        debug("NG !! 月" + row.month + " 合算不一致");
      }
    }
  }
  assert(sampleFails === 0, "全" + combined2.rows.length + "月の L1+L2 加算一致");

  var afterL2 = r2.rows[r2.rows.length - 1].month + 1;
  if (afterL2 <= combined2.rows.length) {
    var c = null;
    for (var t = 0; t < combined2.rows.length; t++) {
      if (combined2.rows[t].month === afterL2) {
        c = combined2.rows[t];
        break;
      }
    }
    var aOnly = map1[afterL2];
    assertClose(c.balance, aOnly.balance, 0.05, "L2完済後(月" + afterL2 + ") 残高=L1のみ");
    assertClose(c.payment, aOnly.payment, 0.05, "L2完済後(月" + afterL2 + ") 返済=L1のみ");
  }
}

debug("\n=== 2本合算: 片方だけ = 単独と同じ ===");
{
  var loanOnly = {
    principal: 15000000,
    annualRatePercent: 2,
    termMonths: 180,
    repaymentType: "equalPayment",
  };
  var only = LoanCalc.generateCombinedSchedule([loanOnly]);
  var single = LoanCalc.generateSchedule(loanOnly);
  assertClose(only.summary.totalPayment, single.summary.totalPayment, 0.01, "1本だけ総返済");
  assertClose(only.summary.firstPayment, single.summary.firstPayment, 0.01, "1本だけ初回");
  assert(only.parts.length === 1, "parts長さ1");
}

debug("\n=== 借入合計の元金 ===");
{
  var l1 = { principal: 20000000, annualRatePercent: 3, termMonths: 240, repaymentType: "equalPrincipal" };
  var l2 = { principal: 5000000, annualRatePercent: 4, termMonths: 60, repaymentType: "equalPayment" };
  var comb = LoanCalc.generateCombinedSchedule([l1, l2]);
  assertClose(comb.summary.totalPrincipal, 25000000, 2, "借入合計2500万が元金合計");
}

debug("\n--------------------");
if (failed) {
  debug("FAILED: " + failed + " assertion(s)");
  quit(1);
}
debug("ALL PASSED");
quit(0);
