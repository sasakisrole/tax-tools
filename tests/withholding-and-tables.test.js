"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const pageScripts = require("./page-scripts.cjs");

function text(html) {
  return html.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]*>/g, "");
}

function element(value = "") {
  const fields = new Map();
  return {
    value, innerHTML: "", textContent: "", style: {}, dataset: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, scrollIntoView() {},
    appendChild(child) { this.children.push(child); },
    querySelector(selector) {
      if (!fields.has(selector)) {
        const preset = this.innerHTML.match(/<option value="([^"]*)" selected>/)?.[1];
        fields.set(selector, element(selector === ".preset-select" ? preset : ""));
      }
      return fields.get(selector);
    },
    querySelectorAll(selector) {
      if (selector === ".adjust-row") return this.children;
      assert.equal(selector, ".placeholder, .table-note");
      return Array.from(this.innerHTML.matchAll(/<div class="(?:placeholder|table-note)">(.*?)<\/div>/gs),
        ([, body]) => ({ innerText: text(body) }));
    }
  };
}

function load(file = "index.html", today = "2026-12-31") {
  const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const elements = new Map();
  const defaults = { "calendar-month": "0", "rate-type": "income", "interest-type": "interest", "gensen-fuyou": "0" };
  function $(id) {
    if (!elements.has(id)) elements.set(id, element(defaults[id]));
    return elements.get(id);
  }
  const document = {
    getElementById: $, createElement: () => element(), querySelector: () => null,
    querySelectorAll: selector => selector === "#gensen-kotype button" ? [element(), element()] : []
  };
  const api = vm.createContext({
    document, location: { search: "?nozeitest=1", hash: "" },
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [today + "T12:00:00"])); }
    },
    localStorage: { getItem() { return null; } },
    addEventListener() {}, setTimeout() {}, alert: assert.fail
  });
  api.window = api;
  for (const script of pageScripts(html)) vm.runInContext(script, api, { filename: file });
  return { api, $, html };
}

test("REQ-1 給与乙欄", () => {
  const { api, $ } = load();
  function tax(salary, column, year) {
    $("gensen-year").value = year;
    $("gensen-salary-amount").value = String(salary);
    api.setGensenKo(column);
    return text($("gensen-salary-result-card").innerHTML).split(" 円")[0];
  }
  for (const salary of [3499999, 3500000, 3500001]) {
    assert.equal(tax(salary, "otsu", "2026"), "1,477,815", String(salary));
    assert.match(text($("gensen-salary-table").innerHTML), /基準額（1,710,000円）/);
  }
  assert.equal(tax(4000000, "otsu", "2026"), "1,707,540");
  assert.equal(tax(3500000, "kou", "2026"), "1,125,270");
  assert.equal(tax(3500000, "otsu", "2027"), "1,477,121");
});

// 画面に生成された表をセルに分け、実際にExcel用ライブラリへ渡る配列を読む。
function exportSheet({ api, $ }, tab) {
  api.switchTab(tab);
  api.document.querySelector = selector => {
    assert.equal(selector, "#tab-" + tab + " table");
    const table = $(tab + "-result").innerHTML.match(/<table\b[^>]*>(.*?)<\/table>/s)[1];
    return {
      dataset: {},
      rows: Array.from(table.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs), ([, row]) => ({
        cells: Array.from(row.matchAll(/<t[hd]\b[^>]*>(.*?)<\/t[hd]>/gs), ([, cell]) => ({ innerText: text(cell) }))
      }))
    };
  };
  let sheet;
  api.XLSX = {
    utils: { aoa_to_sheet(rows) { sheet = rows; }, book_new() {}, book_append_sheet() {} },
    writeFile() {}
  };
  api.downloadXlsx();
  return sheet;
}

test("REQ-2 統合表の未計算", () => {
  const page = load("nozei-calendar.html");
  page.api.nozeiTestApi.setState({
    corporate: { prevYear: { consumptionTaxNational: 3999999 } },
    individual: { consumptionTaxNational: 480001 }
  });
  const rows = exportSheet(page, "combined");
  assert.match(rows.flat().join("\n"), /法人の決算月が未選択/);
  const months = rows.filter(row => /^\d+月/.test(row[0]));
  assert.ok(months.length >= 12);
  for (const row of months) assert.deepEqual([...row.slice(3, 8)], Array(5).fill("未計算"));
  assert.match(months.flat().join("\n"), /240,001円/);
});

test("REQ-2 Excelの注記", () => {
  const page = load("nozei-calendar.html");
  for (const amount of [3999999, 48000001]) {
    page.api.nozeiTestApi.setState({ corporate: { fiscalMonth: 12, prevYear: { consumptionTaxNational: amount } } });
    for (const tab of ["combined", "corporate", "individual"]) {
      const sheet = exportSheet(page, tab).flat().join("\n");
      assert.doesNotMatch(sheet, /未選択|未計算/);
      assert.match(sheet, /補正前の基準日/);
      assert.equal(sheet.includes("法人の確定欄は前期の年税額"), tab !== "individual");
      const extended = amount === 48000001 && tab !== "individual";
      assert.equal(sheet.includes("延長特例"), extended);
      assert.equal(sheet.includes("2028年以降の祝日"), extended);
      if (tab !== "individual" && !extended) assert.match(sheet, /3,999,999円/);
    }
  }
});

function usedComputer() {
  const page = load();
  const { api, $ } = page;
  api.selectForCalc("器具備品", 4, "パソコン");
  $("dep-calc-cost").value = "400000";
  $("dep-calc-months").value = "12";
  $("dep-used-check").checked = true;
  api.toggleUsedAsset();
  return page;
}

function checkSchedule({ api, $ }, years, firstYear) {
  api.calcDepSchedule();
  assert.equal(Number($("dep-calc-life").value), years);
  assert.equal($("dep-calc-result").style.display, "block");
  assert.ok(text($("dep-calc-summary").innerHTML).includes("初年度償却額¥" + firstYear));
}

test("REQ-3 中古の全角年月", () => {
  const page = usedComputer();
  for (const [years, months] of [["2", ""], ["２", ""], ["1", "4"], ["１", "４"], ["1", "４"]]) {
    page.$("dep-used-years").value = years;
    page.$("dep-used-months").value = months;
    page.api.calcUsedLife();
    checkSchedule(page, 2, "399,999");
  }
});

test("REQ-4 資産の選び直し", () => {
  const page = usedComputer();
  const { api, $ } = page;
  $("dep-used-years").value = "2";
  api.calcUsedLife();
  api.selectForCalc("器具備品", 5, "複写機");
  $("dep-used-check").checked = true;
  api.toggleUsedAsset();
  assert.equal($("dep-used-years").value, "");
  checkSchedule(page, 5, "160,000");
  $("dep-used-years").value = "2";
  api.calcUsedLife();
  checkSchedule(page, 3, "266,800");
  $("dep-used-months").value = "6";
  api.calcUsedLife();
  api.openDepCalcManual();
  assert.equal($("dep-used-years").value, "");
  assert.equal($("dep-used-months").value, "");
  assert.equal($("dep-calc-life").value, "");
});

test("REQ-5 地方消費税の端数", () => {
  const { api, $, html } = load("nozei-calendar.html");
  for (const [amount, local] of [[3999999, 1128100], [4000000, 1128200]]) {
    api.nozeiTestApi.setState({ corporate: { fiscalMonth: 12, prevYear: { consumptionTaxNational: amount } } });
    const event = api.calculateCorporate().events.find(e => e.taxKey === "consumptionLocal" && e.deadlineType === "確定");
    assert.deepEqual([event.year, event.month, event.amount], [2027, 2, local]);
    assert.equal($("validation-message").textContent, "");
  }
  const note = html.match(/<p class="note">[^<]*22\/78[^<]*<\/p>/)[0];
  assert.match(note, /地方消費税.*国税.*100円未満.*切り捨て.*22\/78.*100円未満.*切り捨て/);
});

test("REQ-6 別表4のコピー", () => {
  const { api, $ } = load("beppyou4-keisan.html");
  let copied;
  api.navigator = { clipboard: { writeText(value) { copied = value; return Promise.resolve(); } } };
  $("current-profit").value = "1000000";
  api.addRow("additions", "custom", "減価償却の償却超過額", "");
  const notice = $("input-notice").textContent;
  assert.match(notice, /空欄を0円として計算.*加算「減価償却の償却超過額」/);
  api.copyResult();
  assert.ok(copied.includes(notice));
  $("additions-list").children.at(-1).querySelector(".amount-input").value = "0";
  api.updateResults();
  api.copyResult();
  assert.doesNotMatch(copied, /空欄/);
  assert.match(copied, /所得金額: 1,000,000円/);
  $("current-profit").value = "";
  api.copyResult();
  assert.match(copied, /空欄を0円として計算.*当期利益/);
});

test("REQ-7 利息と配当の税目", () => {
  for (const today of ["2026-12-31", "2027-01-01"]) {
    const { api, $, html } = load("index.html", today);
    const initial = $("interest-note").innerHTML;
    for (const [type, net, extra, total] of [["interest", "84685", "315", "15,315"], ["dividend", "79580", "420", "20,420"]]) {
      $("interest-type").value = type;
      $("deposit-amount").value = net;
      $("rounding-method").value = "round";
      api.updateInterestUI();
      api.calcInterest();
      const result = text($("interest-result").innerHTML);
      assert.ok(result.includes("税引前）¥100,000") && result.includes("¥" + total));
      assert.doesNotMatch(result, /見つかりません/);
      const rows = Array.from($("interest-result").innerHTML.matchAll(/<div class="result-row[^"]*">(.*?)<\/div>/g),
        ([, row]) => text(row));
      const label = rows.find(row => row.endsWith("¥" + extra));
      assert.ok(label, result);
      assert.match(label, /復興特別所得税/);
      const note = text($("interest-note").innerHTML).split("\n")[0];
      for (const line of [label, note]) {
        assert.equal(line.includes("防衛特別所得税"), today === "2027-01-01", line);
      }
      if (today === "2027-01-01") assert.match(label, /合計|合算/);
    }
    assert.equal(text(initial).split("\n")[0].includes("防衛特別所得税"), today === "2027-01-01");
    const sources = html.split(">受取利息逆算</h3>")[1].split("</ul>")[0];
    assert.ok(sources.includes("https://www.nta.go.jp/publication/pamph/gensen/2026kaisei.pdf#page=8"));
  }
});

test("REQ-8 贈与税のゼロの理由", () => {
  const { api, $ } = load();
  for (const type of ["gift-general", "gift-special"]) {
    $("rate-type").value = type;
    function result(amount) {
      $("rate-amount").value = String(amount);
      api.showTaxRates();
      return text($("tax-rates-result").innerHTML);
    }
    assert.match(result(1100000), /税額¥0（基礎控除以下）/);
    for (const amount of [1100001, 1100500, 1100999]) {
      assert.match(result(amount), /税額¥0（基礎控除後.*1,000円未満.*切り?捨て/);
    }
    assert.match(result(1101000), /課税価格¥1,000.*税額¥100/);
  }
});
