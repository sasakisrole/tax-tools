"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// 既存の仮画面のみを再利用し、試験は重複登録しない。
const read = name => fs.readFileSync(path.join(__dirname, name), "utf8");
const loadPage = vm.runInNewContext(read("snapshot.test.js").split("\ntest(")[0] + "\nloadPage", { require, __dirname, console });
const stub = read("calculator-import.test.js").match(/function calculator\(saved[^]*?\n  }/)[0];
const calculator = vm.runInNewContext(stub + "\ncalculator", {
  vm, script: require("./page-scripts.cjs")(read("../calc.html")).join("\n")
});

function imported() {
  const page = loadPage("beta.html");
  const source = loadPage("index.html");
  const api = page.context;
  const storage = api.localStorage = source.context.localStorage;
  page.edit("furusato-year", "R7");
  source.setValues({ "yakuin-year": "R8", "yakuin-age": "under40", "yakuin-dependents": "0",
    "yakuin-salary": "500000", "yakuin-client-name": "架空A" });
  source.context.calcYakuin();
  api.importFromYakuin();
  api.calcFurusato();
  assert.equal(api._furusatoData.juuminTaxBase, 304500);
  assert.equal(page.alerts.length, 0);
  return { api, page, source, storage, field: id => page.document.getElementById("furusato-" + id) };
}

test("保存容量不足の後に前の人で再計算・印刷できず、次の取込で復帰", () => {
  const { api, source, storage, field } = imported();
  let prints = 0;
  api.print = () => prints++;
  const save = storage.setItem;
  storage.setItem = () => { throw Error("容量不足"); };
  source.setValues({ "yakuin-salary": "90000", "yakuin-client-name": "架空B" });
  source.context.calcYakuin();
  api.importFromYakuin();
  api.calcFurusato();
  api.printFurusato();
  assert.equal(prints, 0);
  assert.equal(api._furusatoData, null);
  assert.equal(field("print-area").innerHTML, "");
  assert.equal(field("print-btn").style.display, "none");
  for (const id of ["income", "deduction", "client", "jumin-shotokuwari"]) assert.equal(field(id).value, "");
  assert.equal(field("year").value, "R7");
  storage.setItem = save;
  source.setValues({ "yakuin-salary": "600000" });
  source.context.calcYakuin();
  api.importFromYakuin();
  api.calcFurusato();
  assert.equal(field("client").value, "架空B");
  assert.notEqual(api._furusatoData.juuminTaxBase, 304500);
  api.printFurusato();
  assert.equal(prints, 1);
});

test("不完全な保存内容でも同額の手入力は保持し、再入力で計算できる", () => {
  for (const bad of ["{", '{"kyuyoShotoku":4500000,"shotokuKojo":1000000}', '{"year":"R1"}']) {
    const { page, api, field, storage } = imported();
    page.edit("furusato-jumin-shotokuwari", "304500");
    page.edit("furusato-client", "架空C");
    page.edit("furusato-year", "R6");
    page.edit("furusato-income", "4000000");
    page.edit("furusato-deduction", "1300000");
    storage.setItem("yakuin_furusato", bad);
    api.importFromYakuin();
    assert.equal(field("client").value, "架空C");
    assert.equal(field("income").value, "4000000");
    assert.equal(field("deduction").value, "1300000");
    assert.equal(field("jumin-shotokuwari").value, "304500");
    assert.equal(field("year").value, "R6");
    api.calcFurusato();
    assert.equal(api._furusatoData, null);
    page.edit("furusato-income", "4100000");
    api.calcFurusato();
    assert.equal(api._furusatoData.juuminMode, "exact");
  }
});

test("16桁の途中結果に100%を掛けても差額と源泉税が変わらない", () => {
  const a = "999999999999999";
  for (const n of [19, 20, 1]) {
    const c = calculator();
    c.keys(a + "+" + n + "*100%-" + a + "=");
    assert.equal(c.el("main").textContent, String(n));
    assert.equal(JSON.parse(c.history())[1].value, Number(a) + n);
    c.press("withholding");
    assert.equal(c.el("main").textContent, String(Math.floor(n * 0.1021)));
  }
});

test("割合の加減・乗除、通常の小数と桁超過", () => {
  const a = "999999999999999+19";
  for (const [keys, expected] of [[a + "-100%", "0"], [a + "+100%", "2,000,000,000,000,036"],
    [a + "*50%", "500,000,000,000,009"], [a + "/50%", "2,000,000,000,000,036"],
    ["999999999999999+1*512.2%", "5,122,000,000,000,000"],
    ["200*12.5%", "25"], ["19*5%", "0.95"], ["200/0%", "エラー"], [a + "*1000%", "エラー"]]) {
    const c = calculator();
    c.keys(keys);
    assert.equal(c.el("main").textContent, expected, keys);
    if (expected === "エラー") assert.equal(c.history(), null);
  }
});

test("小数を掛けても割っても、割り切れる結果の1円がずれない", () => {
  for (const [keys, want] of [["800000000000000*10.2=", "8,160,000,000,000,000"], ["10.2*800000000000000=", "8,160,000,000,000,000"],
    ["800000000000000*10.3=", "8,240,000,000,000,000"], ["816000000000000/10.2=", "80,000,000,000,000"], ["80000000000000.1/0.01=", "8,000,000,000,000,010"], ["0.0000001*10000000=", "1"], ["0.1*3=", "0.3"],
    ["1.1*1.1=", "1.21"], ["10/4=", "2.5"], ["1/3=", "0.333333333333333"], ["1200*1.1=", "1,320"], ["5*0=", "0"], ["5/0=", "エラー"]]) {
    const c = calculator();
    c.keys(keys);
    assert.equal(c.el("main").textContent, want, keys);
  }
});
