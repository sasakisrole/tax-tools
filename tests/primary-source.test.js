"use strict";
// 率・税額表・控除・端数処理が公表資料どおりかを確かめるテスト。
// 期待値はページの出力ではなく、下に書いた法令・公表資料の数字から別に計算したもの。
//   源泉徴収税額表（令和6年分。令和7年分も同じ）
//     https://www.nta.go.jp/publication/pamph/gensen/zeigakuhyo2024/02.htm
//   減価償却資産の耐用年数等に関する省令 別表第八・別表第十
//     https://laws.e-gov.go.jp/law/340M50000040015
//   法人税基本通達 7-8-4・7-8-6（資本的支出と修繕費の区分の特例）
//     https://www.nta.go.jp/law/tsutatsu/kihon/hojin/07/07_08.htm
//   所得税 No.1199 基礎控除・No.1410 給与所得控除・No.1191 配偶者控除・No.1195 配偶者特別控除・No.2260 税率
//     https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1199.htm
//   大阪市 市民税・府民税の計算例
//     https://www.city.osaka.lg.jp/zaisei/page/0000384109.html
//   大阪市 国民健康保険料
//     https://www.city.osaka.lg.jp/fukushi/page/0000624098.html
//   地方税法 72条の87・20条の4の2第3項（地方消費税の割合と100円未満切捨て）
//     https://laws.e-gov.go.jp/law/325AC0000000226
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const pageScripts = require("./page-scripts.cjs");

const root = path.resolve(__dirname, "..");

function stub() {
  const store = new Map();
  return new Proxy(function () {}, {
    get(_target, key) {
      if (store.has(key)) return store.get(key);
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return function* () {};
      if (key === "then" || typeof key === "symbol") return undefined;
      if (key === "length") return 0;
      if (key === "value") return "";
      store.set(key, stub());
      return store.get(key);
    },
    set(_target, key, value) { store.set(key, value); return true; },
    apply() { return stub(); },
    construct() { return stub(); }
  });
}

// 選択欄は、ページに書かれた初期の選択肢の value を返す。
function initialValue(html, id) {
  const head = html.split(`<select id="${id}"`)[1];
  if (!head) return "";
  const options = head.split("</select>")[0].split("<option").slice(1);
  const chosen = options.find((option) => option.split(">")[0].includes("selected")) || options[0] || "";
  return (chosen.split('value="')[1] || "").split('"')[0];
}

function open(fileName) {
  const html = fs.readFileSync(path.join(root, fileName), "utf8");
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-12-23T12:00:00"])); }
  }
  const elements = new Map();
  const document = stub();
  document.getElementById = (id) => {
    if (!elements.has(id)) {
      elements.set(id, stub());
      elements.get(id).value = initialValue(html, id);
    }
    return elements.get(id);
  };
  document.querySelectorAll = () => [stub(), stub()];
  const context = {
    console, document, Date: FixedDate, location: { search: "", hash: "", pathname: "/" },
    history: stub(), navigator: stub(), google: stub(), XLSX: stub(),
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener() {}, setTimeout() { return 0; }, clearTimeout() {}, alert() {}, scrollTo() {},
    matchMedia() { return { matches: false, addEventListener() {} }; },
    getComputedStyle() { return stub(); }
  };
  context.window = context;
  vm.createContext(context);
  for (const source of pageScripts(html)) vm.runInContext(source, context);
  const $ = document.getElementById;
  return {
    html, $,
    run: (code) => vm.runInContext(code, context),
    set: (values) => { for (const [id, value] of Object.entries(values)) $(id).value = String(value); },
    // 結果欄の「見出し → 金額」を取り出す。
    row: (id, label) => {
      const cells = Array.from($(id).innerHTML.matchAll(/class="label">([^<]*)<\/span><span class="value"[^>]*>([^<]*)</g));
      const found = cells.find((cell) => cell[1].startsWith(label));
      return found ? Number(found[2].replace(/[^\d]/g, "")) : undefined;
    }
  };
}

const index = open("index.html");
const beta = open("beta.html");

// [以上, 未満, 扶養0人〜7人, 乙欄]
const GENSEN_2024 = [
  [88000, 89000, 130, 0, 0, 0, 0, 0, 0, 0, 3200],
  [101000, 103000, 830, 0, 0, 0, 0, 0, 0, 0, 3600],
  [125000, 127000, 2050, 430, 0, 0, 0, 0, 0, 0, 5100],
  [149000, 151000, 2980, 1360, 0, 0, 0, 0, 0, 0, 8700],
  [173000, 175000, 3840, 2220, 600, 0, 0, 0, 0, 0, 12400],
  [197000, 199000, 4700, 3070, 1460, 0, 0, 0, 0, 0, 20200],
  [221000, 224000, 5560, 3950, 2340, 710, 0, 0, 0, 0, 27400],
  [257000, 260000, 6850, 5240, 3620, 2000, 390, 0, 0, 0, 39400],
  [293000, 296000, 8140, 6520, 4910, 3290, 1670, 0, 0, 0, 52100],
  [329000, 332000, 10870, 7960, 6350, 4740, 3110, 1500, 0, 0, 62900],
  [365000, 368000, 13810, 10580, 7820, 6210, 4580, 2970, 1360, 0, 75200],
  [401000, 404000, 16750, 13520, 10280, 7680, 6050, 4440, 2830, 1200, 91600],
  [437000, 440000, 19700, 16460, 13220, 10000, 7520, 5910, 4300, 2680, 112000],
  [473000, 476000, 25480, 19400, 16160, 12940, 9700, 7380, 5770, 4150, 132300],
  [509000, 512000, 31370, 24900, 19100, 15880, 12640, 9400, 7240, 5620, 151600],
  [545000, 548000, 37250, 30780, 24310, 18820, 15580, 12340, 9120, 7090, 169900],
  [581000, 584000, 43790, 37330, 30850, 24390, 18860, 15620, 12380, 9160, 187500],
  [617000, 620000, 50410, 43940, 37470, 31010, 24540, 18930, 15690, 12470, 205100],
  [653000, 656000, 57020, 50560, 44090, 37620, 31160, 24690, 19000, 15770, 220000],
  [689000, 692000, 63640, 57180, 50700, 44240, 37780, 31300, 24840, 19080, 233600],
  [725000, 728000, 70630, 64160, 57700, 51220, 44760, 38300, 31820, 25360, 252200],
  [737000, 740000, 73080, 66610, 60150, 53670, 47210, 40750, 34270, 27810, 258300]
];

test("令和6年・令和7年分 月額表の甲欄・乙欄", () => {
  const tax = (salary, count, column) => {
    index.set({ "gensen-year": "2024", "gensen-salary-amount": salary, "gensen-fuyou": count });
    index.run(`setGensenKo("${column}")`);
    const shown = index.$("gensen-salary-result-card").innerHTML.match(/class="amount">([\d,]+) 円/);
    return shown ? Number(shown[1].replace(/,/g, "")) : null;
  };
  for (const [from, to, ...taxes] of GENSEN_2024) {
    const otsu = taxes.pop();
    for (const salary of [from, to - 1]) {
      taxes.forEach((expected, count) => assert.equal(tax(salary, count, "kou"), expected, `${salary}円 扶養${count}人`));
      assert.equal(tax(salary, 0, "otsu"), otsu, `${salary}円 乙欄`);
    }
  }
  // 74万円以上は、各段階の最初の額に超過分×率を足す
  for (const [salary, expected] of [[740000, 73390], [780000, 81560], [950000, 121480], [1700000, 374180], [2170000, 571570], [2210000, 593340], [2250000, 615120], [3500000, 1125620]]) {
    assert.equal(tax(salary, 0, "kou"), expected, `${salary}円 扶養0人`);
  }
  assert.equal(tax(740000, 0, "otsu"), 259800);
  assert.equal(tax(1700000, 0, "otsu"), 651900);
  assert.equal(tax(87999, 0, "otsu"), Math.floor(87999 * 3063 / 100000));
});

// 別表第八 定額法（耐用年数2年〜）
const STRAIGHT = [0.5, 0.334, 0.25, 0.2, 0.167, 0.143, 0.125, 0.112, 0.1, 0.091, 0.084, 0.077, 0.072, 0.067, 0.063, 0.059, 0.056, 0.053, 0.05, 0.048, 0.046, 0.044, 0.042, 0.04, 0.039, 0.038, 0.036, 0.035, 0.034, 0.033, 0.032, 0.031, 0.03, 0.029, 0.028, 0.028, 0.027, 0.026, 0.025, 0.025, 0.024, 0.024, 0.023, 0.023, 0.022, 0.022, 0.021, 0.021, 0.02, 0.02, 0.02, 0.019, 0.019, 0.019, 0.018, 0.018, 0.018, 0.017, 0.017, 0.017, 0.017, 0.016, 0.016, 0.016, 0.016, 0.015, 0.015, 0.015, 0.015, 0.015, 0.014, 0.014, 0.014, 0.014, 0.014, 0.013, 0.013, 0.013, 0.013, 0.013, 0.013, 0.013, 0.012, 0.012, 0.012, 0.012, 0.012, 0.012, 0.012, 0.011, 0.011, 0.011, 0.011, 0.011, 0.011, 0.011, 0.011, 0.011, 0.01];
// 別表第十 定率法 [耐用年数, 償却率, 改定償却率, 保証率]
const DECLINING = [
  [3, 0.667, 1, 0.11089],
  [4, 0.5, 1, 0.12499],
  [5, 0.4, 0.5, 0.108],
  [6, 0.333, 0.334, 0.09911],
  [7, 0.286, 0.334, 0.0868],
  [8, 0.25, 0.334, 0.07909],
  [9, 0.222, 0.25, 0.07126],
  [10, 0.2, 0.25, 0.06552],
  [11, 0.182, 0.2, 0.05992],
  [12, 0.167, 0.2, 0.05566],
  [13, 0.154, 0.167, 0.0518],
  [14, 0.143, 0.167, 0.04854],
  [15, 0.133, 0.143, 0.04565],
  [16, 0.125, 0.143, 0.04294],
  [17, 0.118, 0.125, 0.04038],
  [18, 0.111, 0.112, 0.03884],
  [19, 0.105, 0.112, 0.03693],
  [20, 0.1, 0.112, 0.03486],
  [21, 0.095, 0.1, 0.03335],
  [22, 0.091, 0.1, 0.03182],
  [23, 0.087, 0.091, 0.03052],
  [24, 0.083, 0.084, 0.02969],
  [25, 0.08, 0.084, 0.02841],
  [26, 0.077, 0.084, 0.02716],
  [27, 0.074, 0.077, 0.02624],
  [28, 0.071, 0.072, 0.02568],
  [29, 0.069, 0.072, 0.02463],
  [30, 0.067, 0.072, 0.02366],
  [31, 0.065, 0.067, 0.02286],
  [32, 0.063, 0.067, 0.02216],
  [33, 0.061, 0.063, 0.02161],
  [34, 0.059, 0.063, 0.02097],
  [35, 0.057, 0.059, 0.02051],
  [36, 0.056, 0.059, 0.01974],
  [37, 0.054, 0.056, 0.0195],
  [38, 0.053, 0.056, 0.01882],
  [39, 0.051, 0.053, 0.0186],
  [40, 0.05, 0.053, 0.01791],
  [41, 0.049, 0.05, 0.01741],
  [42, 0.048, 0.05, 0.01694],
  [43, 0.047, 0.048, 0.01664],
  [44, 0.045, 0.046, 0.01664],
  [45, 0.044, 0.046, 0.01634],
  [46, 0.043, 0.044, 0.01601],
  [47, 0.043, 0.044, 0.01532],
  [48, 0.042, 0.044, 0.01499],
  [49, 0.041, 0.042, 0.01475],
  [50, 0.04, 0.042, 0.0144]
];

function firstYear(life, cost, method) {
  index.set({ "dep-calc-life": life, "dep-calc-cost": cost, "dep-calc-months": 12 });
  index.run(`getDepMethod = () => "${method}"; calcDepSchedule()`);
  const shown = index.$("dep-calc-summary").innerHTML.match(/初年度償却額[\s\S]*?¥([\d,]+)/);
  return Number(shown[1].replace(/,/g, ""));
}

test("定額法の償却率は別表第八どおり", () => {
  STRAIGHT.forEach((rate, i) => assert.equal(firstYear(i + 2, 100000000, "straight"), Math.round(rate * 1000) * 100000, `定額法 ${i + 2}年`));
});

test("定率法の償却率・改定償却率・保証率は別表第十どおり", () => {
  const table = index.run("DB_RATE_TABLE");
  for (const [life, rate, revised, guarantee] of DECLINING) {
    assert.deepEqual([table[life].rate, table[life].revised, table[life].guarantee], [rate, revised, guarantee], `定率法 ${life}年`);
  }
});

test("償却額は小数の誤差で1円少なくならない", () => {
  assert.equal(firstYear(7, 10000, "declining"), 2860); // 10,000円×0.286
});

test("無形固定資産と生物は定額法で、無形固定資産は0円まで償却する（法人税法施行令48条の2・61条）", () => {
  const page = open("index.html");
  const last = (category, life) => {
    page.run(`selectForCalc("${category}", ${life}, "例")`);
    page.set({ "dep-calc-life": life, "dep-calc-cost": 1000000, "dep-calc-months": 12 });
    page.$("dep-kojin-check").checked = false;
    page.run("showDepScheduleResult = (...args) => { globalThis.shown = args; }; calcDepSchedule()");
    return [page.run("shown[2]"), page.run("shown[7][shown[7].length - 1].endBV")];
  };
  assert.deepEqual(last("無形減価償却資産", 5), ["定額法", 0]);
  assert.deepEqual(last("生物", 5), ["定額法", 1]);
  assert.deepEqual(last("建物", 22), ["定額法", 1]);
  assert.deepEqual(last("器具備品", 5), ["定率法", 1]);
});

test("災害で壊れた資産の区分できない支出は30%が修繕費、70%が資本的支出（法人税基本通達7-8-6）", () => {
  index.set({ "flow-expense-d": "1000000" });
  index.run("calcAnbunDisaster()");
  const shown = index.$("flow-anbun-result-d").innerHTML.replace(/<[^>]*>/g, " ");
  assert.match(shown, /修繕費（30%）\s+¥300,000/);
  assert.match(shown, /資本的支出（70%）\s+¥700,000/);
});

// [年度, 月額, 40〜64歳, 扶養親族等の数, 期待値]
const YAKUIN = [
  ["R7", 200000, 0, 0, {"socialSelf": 28540, "socialComp": 29260, "kyuyoShotoku": 1600000, "taxableIncome": 377000, "incomeTaxMonthly": 1600, "juminShotokuWari": 80100, "juminzeiAnnual": 85400}],
  ["R7", 300000, 1, 0, {"socialSelf": 45195, "socialComp": 46275, "kyuyoShotoku": 2440000, "taxableIncome": 1017000, "incomeTaxMonthly": 4325, "juminShotokuWari": 144100, "juminzeiAnnual": 149400}],
  ["R7", 500000, 1, 1, {"socialSelf": 75325, "socialComp": 77125, "kyuyoShotoku": 4360000, "taxableIncome": 2396000, "incomeTaxMonthly": 12083, "juminShotokuWari": 267000, "juminzeiAnnual": 272300}],
  ["R7", 800000, 0, 2, {"socialSelf": 99923, "socialComp": 102263, "kyuyoShotoku": 7650000, "taxableIncome": 5110000, "incomeTaxMonthly": 50575, "juminShotokuWari": 533500, "juminzeiAnnual": 538800}],
  ["R7", 900000, 1, 1, {"socialSelf": 111527, "socialComp": 113867, "kyuyoShotoku": 8850000, "taxableIncome": 6551000, "incomeTaxMonthly": 75100, "juminShotokuWari": 672500, "juminzeiAnnual": 677800}],
  ["R7", 1000000, 1, 1, {"socialSelf": 117442, "socialComp": 119782, "kyuyoShotoku": 10050000, "taxableIncome": 8060000, "incomeTaxMonthly": 103608, "juminShotokuWari": 818500, "juminzeiAnnual": 823800}],
  ["R7", 2000000, 0, 0, {"socialSelf": 130643, "socialComp": 132983, "kyuyoShotoku": 22050000, "taxableIncome": 19902000, "incomeTaxMonthly": 439433, "juminShotokuWari": 2002600, "juminzeiAnnual": 2007900}],
  ["R8", 100000, 0, 0, {"socialSelf": 14044, "socialComp": 14394, "kyuyoShotoku": 460000, "taxableIncome": 0, "incomeTaxMonthly": 0, "juminShotokuWari": 0, "juminzeiAnnual": 5300}],
  ["R8", 200000, 0, 0, {"socialSelf": 28660, "socialComp": 29380, "kyuyoShotoku": 1600000, "taxableIncome": 216000, "incomeTaxMonthly": 917, "juminShotokuWari": 80000, "juminzeiAnnual": 85300}],
  ["R8", 300000, 1, 0, {"socialSelf": 45420, "socialComp": 46500, "kyuyoShotoku": 2440000, "taxableIncome": 854000, "incomeTaxMonthly": 3625, "juminShotokuWari": 143800, "juminzeiAnnual": 149100}],
  ["R8", 500000, 1, 1, {"socialSelf": 75700, "socialComp": 77500, "kyuyoShotoku": 4360000, "taxableIncome": 2031000, "incomeTaxMonthly": 8983, "juminShotokuWari": 266500, "juminzeiAnnual": 271800}],
  ["R8", 800000, 0, 2, {"socialSelf": 100396, "socialComp": 102738, "kyuyoShotoku": 7650000, "taxableIncome": 5065000, "incomeTaxMonthly": 49808, "juminShotokuWari": 533000, "juminzeiAnnual": 538300}],
  ["R8", 900000, 1, 1, {"socialSelf": 112187, "socialComp": 114527, "kyuyoShotoku": 8850000, "taxableIncome": 6503000, "incomeTaxMonthly": 74283, "juminShotokuWari": 671700, "juminzeiAnnual": 677000}],
  ["R8", 950000, 0, 1, {"socialSelf": 107648, "socialComp": 109990, "kyuyoShotoku": 9450000, "taxableIncome": 7278000, "incomeTaxMonthly": 88308, "juminShotokuWari": 748200, "juminzeiAnnual": 753500}],
  ["R8", 1000000, 1, 1, {"socialSelf": 118177, "socialComp": 120517, "kyuyoShotoku": 10050000, "taxableIncome": 8011000, "incomeTaxMonthly": 102650, "juminShotokuWari": 817500, "juminzeiAnnual": 822800}],
  ["R8", 2000000, 1, 3, {"socialSelf": 142735, "socialComp": 145077, "kyuyoShotoku": 22050000, "taxableIncome": 18957000, "incomeTaxMonthly": 407275, "juminShotokuWari": 1922100, "juminzeiAnnual": 1927400}]
];

test("役員報酬シミュレーションの社会保険料・所得税・住民税", () => {
  for (const [year, monthly, kaigo, dependents, expected] of YAKUIN) {
    index.set({ "yakuin-year": year, "yakuin-salary": monthly, "yakuin-age": kaigo ? "40to64" : "under40", "yakuin-dependents": dependents });
    index.run("calcYakuin()");
    const at = (label) => index.row("yakuin-result", label);
    assert.deepEqual({
      socialSelf: at("社保等合計（本人負担"),
      socialComp: at("社保等合計（会社負担"),
      kyuyoShotoku: Array.from(index.$("yakuin-result").innerHTML.matchAll(/>給与所得<\/span><span class="value">¥([\d,]+)/g), (m) => Number(m[1].replace(/,/g, "")))[0],
      taxableIncome: at("課税所得"),
      incomeTaxMonthly: at("所得税（月額"),
      juminShotokuWari: at("所得割（10%"),
      juminzeiAnnual: at("住民税 年額")
    }, expected, `${year} 月額${monthly} 扶養${dependents}`);
  }
});

test("個人住民税は大阪市の計算例（課税所得2,171,000円・配偶者と扶養1人）と同じ所得割になる", () => {
  // 市 173,680円−調整控除2,000円、府 43,420円−500円。それぞれ100円未満切捨て
  const income = 2171000 + 430000 + 330000 + 330000;
  assert.equal(index.run(`calcJuminzei(${income}, 0, 2)`).shotokuWari, 171600 + 42900);
});

// [年度, 所得, 加入者数, 40〜64歳, 給与所得者等の数, 18歳未満, 期待値]
const KOKUHO = [
  ["R6", 3000000, 2, 1, 1, 0, {"parts": [350575, 113609, 87237], "total": 551421, "monthly": 45951}],
  ["R7", 3000000, 2, 1, 1, 0, {"parts": [341432, 110443, 84576], "total": 536451, "monthly": 44704}],
  ["R8", 3000000, 2, 1, 1, 0, {"parts": [348038, 111869, 85502, 10878], "total": 556287, "monthly": 46357}],
  ["R8", 430000, 1, 0, 1, 0, {"parts": [20669, 6610, null, 552], "total": 27831, "monthly": 2319}],
  ["R8", 740000, 1, 1, 1, 0, {"parts": [63899, 20503, 17401, 1788], "total": 103591, "monthly": 8632}],
  ["R8", 740001, 1, 1, 1, 0, {"parts": [84568, 27114, 23005, 2340], "total": 137027, "monthly": 11418}],
  ["R8", 1570000, 2, 0, 1, 0, {"parts": [191410, 61464, null, 6136], "total": 259010, "monthly": 21584}],
  ["R8", 5000000, 4, 2, 1, 2, {"parts": [608018, 195451, 156184, 16478], "total": 976131, "monthly": 81344}],
  ["R8", 12000000, 3, 2, 1, 1, {"parts": [660000, 260000, 170000, 30000], "total": 1120000, "monthly": 93333}],
  ["R6", 725000, 1, 0, 1, 0, {"parts": [63123, 20332, null], "total": 83455, "monthly": 6954}],
  ["R6", 735000, 1, 0, 1, 0, {"parts": [85032, 27321, null], "total": 112353, "monthly": 9362}]
];

test("国民健康保険料（大阪市）の年度別の料率・軽減・限度額", () => {
  for (const [year, income, members, kaigo, earners, minors, expected] of KOKUHO) {
    index.set({ "kokuho-year": year, "kokuho-income": income, "kokuho-members": members, "kokuho-kaigo": kaigo, "kokuho-salary-earners": earners, "kokuho-minors": minors });
    index.run("calcKokuho()");
    const text = index.$("kokuho-result").innerHTML.replace(/<[^>]*>/g, " ");
    const parts = Array.from(text.matchAll(/小計\s+¥([\d,]+)/g), (m) => Number(m[1].replace(/,/g, "")));
    assert.deepEqual(parts, expected.parts.filter((value) => value !== null), `${year} ${income}円`);
    assert.ok(text.includes(`¥${expected.total.toLocaleString("ja-JP")}`), `${year} ${income}円 年額`);
    assert.ok(text.includes(`¥${expected.monthly.toLocaleString("ja-JP")}`), `${year} ${income}円 月額`);
  }
});

test("年収の壁は、控除の合計から計算した額になる", () => {
  const amounts = (year) => {
    const walls = beta.run(`WALLS_BY_YEAR.${year}`);
    return [walls.tax, walls.insurance, walls.spouse].map((list) => Array.from(list, (wall) => wall.amount));
  };
  // 住民税=非課税所得45万+給与所得控除、所得税=基礎控除+給与所得控除、配偶者=所得要件+給与所得控除
  assert.deepEqual(amounts("R7"), [[45 + 65, 95 + 65], [106, 130], [58 + 65, 95 + 65, 201.6]]);
  assert.deepEqual(amounts("R8"), [[45 + 74, 104 + 74], [130], [62 + 74, 95 + 74, 133 + 74]]);
});

// [年分, 総所得金額等, 所得控除合計額, 期待値]
const FURUSATO = [
  ["R6", 6000000, 1500000, [452500, 132066]],
  ["R7", 6000000, 1500000, [467500, 136377]],
  ["R8", 6000000, 1500000, [471500, 137527]],
  ["R7", 1300000, 1100000, [69500, 18373]],
  ["R7", 3000000, 1050000, [237500, 57951]],
  ["R7", 4000000, 1500000, [272500, 70304]],
  ["R8", 3000000, 1050000, [253500, 61720]],
  ["R8", 3000000, 1049000, [253600, 65566]],
  ["R8", 4000000, 1500000, [308500, 79327]],
  ["R8", 4000000, 1700000, [288500, 74314]],
  ["R8", 8000000, 2500000, [566500, 164834]],
  ["R8", 20000000, 1999000, [1816600, 741056]],
  ["R8", 50000000, 2000000, [4800000, 2181094]],
  ["R7", 1000000, 1000000, [49500, 13661]],
  ["R8", 1000000, 1300000, [28500, 8333]]
];

test("ふるさと納税の上限額は、年分と所得に応じた基礎控除の差で計算する", () => {
  for (const [year, income, deduction, expected] of FURUSATO) {
    beta.set({ "furusato-year": year, "furusato-income": income, "furusato-deduction": deduction, "furusato-jumin-shotokuwari": "" });
    beta.run("window._furusatoData = {}; calcFurusato()");
    const data = beta.run("window._furusatoData");
    assert.deepEqual([data.juuminTaxBase, data.limit], expected, `${year} 所得${income} 控除${deduction}`);
  }
});

// 控除の差は西宮市「住民税と所得税の人的控除額の差」（令和8年度以降）、調整控除は地方税法37条・314条の6
// [総所得金額等, 所得控除合計額, 人数, [住民税所得割額, 上限額]]
const FURUSATO_JINTEKI = [
  // 課税1,745,000 → 174,500 − (5+5+22)万×5%
  [6325000, 5089368, { "fuyou-ippan": 1, "shogai-dokyo": 1 }, [158500, 39340]],
  // 課税1,975,000 → 197,500 − (5+5+10)万×5%
  [6325000, 4739368, { "fuyou-ippan": 1, "shogai-tokubetsu": 1 }, [187500, 46172]],
  // 課税2,120,000（200万円超）→ 212,000 − (5+18+5−12)万×5%
  [6000000, 4350000, { "fuyou-tokutei": 1, haigusha: "ippan" }, [204000, 50059]],
  // 合計所得900万円超950万円以下は配偶者控除の差が4万円。課税5,230,000 → 523,000 − 2,500
  [9200000, 4200000, { haigusha: "ippan" }, [520500, 151611]],
  // 合計所得1,000万円超は配偶者控除がない
  [10500000, 4200000, { haigusha: "rojin" }, [646500, 187829]]
];

test("ふるさと納税の概算は、配偶者・扶養・障害者の控除の差と調整控除を反映する", () => {
  const ids = ["haigusha", "fuyou-ippan", "fuyou-tokutei", "fuyou-rojin", "fuyou-dokyo", "shogai-ippan", "shogai-tokubetsu", "shogai-dokyo"];
  const setPeople = (people) => beta.set(Object.fromEntries(ids.map((id) => ["furusato-" + id, String(people[id] || "")])));
  for (const [income, deduction, people, expected] of FURUSATO_JINTEKI) {
    beta.set({ "furusato-year": "R8", "furusato-income": income, "furusato-deduction": deduction, "furusato-jumin-shotokuwari": "" });
    setPeople(people);
    beta.run("window._furusatoData = {}; calcFurusato()");
    const data = beta.run("window._furusatoData");
    assert.deepEqual([data.juuminTaxBase, data.limit], expected, JSON.stringify(people));
  }
  // 実額を入力したときは人数を使わない
  beta.set({ "furusato-income": 6325000, "furusato-deduction": 5089368, "furusato-jumin-shotokuwari": 160900 });
  setPeople({ "shogai-dokyo": 1 });
  beta.run("calcFurusato()");
  assert.deepEqual([beta.run("window._furusatoData.limit"), beta.run("window._furusatoData.jintekiText")], [39905, ""]);
  setPeople({});
  beta.set({ "furusato-jumin-shotokuwari": "" });
});

test("ふるさと納税の概算は、生命保険料控除の差（住民税は7割・最高7万円）を反映する", () => {
  beta.set({ "furusato-year": "R8", "furusato-jumin-shotokuwari": "", "furusato-fuyou-ippan": "1", "furusato-shogai-dokyo": "1" });
  // 控除の差 8万−5.6万。課税1,769,000 → 176,900 − 32万×5%
  beta.set({ "furusato-income": 6325000, "furusato-deduction": 5089368, "furusato-seimei": "80,000" });
  beta.run("calcFurusato()");
  assert.deepEqual([beta.run("window._furusatoData.juuminTaxBase"), beta.run("window._furusatoData.limit")], [160900, 39905]);
  // 控除の差 12万−7万。課税4,790,000 → 479,000 − 2,500
  beta.set({ "furusato-income": 6000000, "furusato-deduction": 1500000, "furusato-seimei": 120000, "furusato-fuyou-ippan": "0", "furusato-shogai-dokyo": "0" });
  beta.run("calcFurusato()");
  assert.deepEqual([beta.run("window._furusatoData.juuminTaxBase"), beta.run("window._furusatoData.limit")], [476500, 138964]);
  // 支払額と取り違えた12万円超は計算しない
  beta.set({ "furusato-seimei": 120001 });
  beta.run("calcFurusato()");
  assert.equal(beta.run("window._furusatoData"), null);
  beta.set({ "furusato-seimei": "" });
});

test("マネーフローは会社負担の社会保険料を引いた後の所得に法人税等をかける", () => {
  const flow = beta.run("calcMoneyFlow(3000, 1200, 300)");
  assert.equal(flow.corpIncome + flow.companySocialIns, 1500);
});

test("マネーフローは報酬がなければ社会保険料も住民税も0になる", () => {
  const none = beta.run("calcMoneyFlow(500, 0, 100)");
  assert.deepEqual([none.socialIns, none.companySocialIns, none.residentTax], [0, 0, 0]);
});

test("地方消費税は国税×22/78の100円未満切捨て", () => {
  const nozei = open("nozei-calendar.html");
  assert.equal(nozei.run("roundLocalConsumption(1000000)"), 282000);
  assert.equal(nozei.run("roundLocalConsumption(780000)"), 220000);
});

test("12月29日〜31日は、期限が翌開庁日に延びる日として印を付ける（国税通則法施行令2条）", () => {
  const nozei = open("nozei-calendar.html");
  assert.deepEqual([28, 29, 30, 31].map((day) => nozei.run(`isWeekendOrHoliday(new Date(2026, 11, ${day}))`)), [false, true, true, true]);
});

test("贈与税は課税価格の1,000円未満と税額の100円未満を切り捨てる（国税通則法118条・119条）", () => {
  index.set({ "rate-type": "gift-general", "rate-amount": 5001999 });
  index.run("showTaxRates()");
  // (5,001,999−1,100,000)→3,901,000円×20%−250,000円=530,200円
  assert.equal(index.row("tax-rates-result", "税額"), 530200);
});

test("電卓の税率1%（飲食料品・2027年4月から）", () => {
  const calc = fs.readFileSync(path.join(root, "calc.html"), "utf8");
  assert.match(calc, /data-rate="1"/);
  assert.match(calc, /saved\.rate === 1\b/);
});

test("税務カレンダーに住民税第4期・個人の消費税中間・3月決算法人の消費税中間が載る", () => {
  const has = (month, text) => index.run(`taxCalendarData[${month}].some((entry) => entry.item.includes("${text}"))`);
  assert.deepEqual([has(1, "住民税（第4期）"), has(8, "個人事業者の消費税 中間申告"), has(11, "消費税 中間申告（3月決算法人")], [true, true, true]);
});

test("印刷欄は印刷のときに隠れない場所（body の直下）へ移してから印刷する", () => {
  const beta = fs.readFileSync(path.resolve(__dirname, "..", "beta.html"), "utf8");
  const prints = beta.split(/getElementById\('(?:wall|furusato)-print-area'\);/).slice(1);
  assert.equal(prints.length, 3);
  for (const rest of prints) assert.ok(rest.indexOf("document.body.appendChild(printArea)") >= 0
    && rest.indexOf("document.body.appendChild(printArea)") < rest.indexOf("window.print()"));
});
