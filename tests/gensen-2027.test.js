// 令和9年分の源泉徴収税額表（月額表）と、令和8年の控除・税務カレンダーの期限を確かめる。
// 期待値は国税庁の令和9年分 月額表（zeigakuhyo2027/data/01-07.xlsx）・No.1199・No.1410 から写した。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.resolve(__dirname, "..", "index.html"), "utf8");
const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1]);

function node() {
  const store = new Map();
  return new Proxy(function () {}, {
    get(_target, key) {
      if (store.has(key)) return store.get(key);
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return function* () {};
      if (key === "then" || typeof key === "symbol") return undefined;
      if (key === "length") return 0;
      if (key === "value") return "";
      store.set(key, node());
      return store.get(key);
    },
    set(_target, key, value) { store.set(key, value); return true; },
    apply() { return node(); }
  });
}

// 選択欄は、ページに書かれた初期の選択肢の value を返す。
function initialValue(id) {
  const head = html.split(`<select id="${id}"`)[1];
  if (!head) return "";
  const options = head.split("</select>")[0].split("<option").slice(1);
  const chosen = options.find((option) => option.split(">")[0].includes("selected")) || options[0] || "";
  return (chosen.split('value="')[1] || "").split('"')[0];
}

function open(today) {
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [today])); }
  }
  const elements = new Map();
  const document = node();
  document.getElementById = (id) => {
    if (!elements.has(id)) {
      elements.set(id, node());
      elements.get(id).value = initialValue(id);
    }
    return elements.get(id);
  };
  document.querySelectorAll = () => [node(), node()];
  const context = {
    console, document, Date: FixedDate, location: { search: "", hash: "" }, history: node(), navigator: node(),
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener() {}, setTimeout() { return 0; }, clearTimeout() {}, alert() {}, scrollTo() {},
    matchMedia() { return { matches: false, addEventListener() {} }; }
  };
  context.window = context;
  const $ = document.getElementById;
  vm.createContext(context);
  for (const source of scripts) vm.runInContext(source, context);
  return {
    context,
    $,
    tax(year, salary, column) {
      $("gensen-year").value = year;
      $("gensen-salary-amount").value = String(salary);
      $("gensen-fuyou").value = column === "otsu" ? "0" : String(column);
      context.setGensenKo(column === "otsu" ? "otsu" : "kou");
      const shown = $("gensen-salary-result-card").innerHTML.match(/class="amount">([\d,]+) 円/);
      return shown ? Number(shown[1].replace(/,/g, "")) : null;
    }
  };
}

const page = open("2027-01-25T12:00:00");

test("表の年は支払日の年で選ばれる", () => {
  assert.equal(open("2026-12-31T12:00:00").$("gensen-year").value, "2026");
  assert.equal(open("2027-01-01T12:00:00").$("gensen-year").value, "2027");
});

test("令和9年分 月額表の税額", () => {
  const cases = [
    [110999, 0, 0], [111000, 0, 140], [113000, 0, 250], [121000, 0, 650],
    [739999, 0, 70690], [739999, 7, 25430], [739999, "otsu", 257500],
    [740000, 0, 71000], [790000, 1, 74750], [960000, 2, 108200],
    [1720000, 0, 377200], [2130000, 0, 549410], [2170000, 3, 551790],
    [2210000, 4, 567100], [2250000, 5, 582410], [3500000, 7, 1079980],
    [740000, "otsu", 259000], [1720000, "otsu", 659300],
    [100000, "otsu", 3063]
  ];
  for (const [salary, column, expected] of cases) {
    assert.equal(page.tax("2027", salary, column), expected, `${salary}円・${column}`);
  }
});

test("これまでの年の表の税額は変わらない", () => {
  assert.equal(page.tax("2026", 105000, 0), 170);
  assert.equal(page.tax("2026", 739999, "otsu"), 257700);
  assert.equal(page.tax("2024", 88000, 0), 130);
});

test("令和8年の給与所得控除と基礎控除は国税庁の表のとおり", () => {
  const { calcKyuyoKojo, calcKisoKojo } = page.context;
  for (const [annual, expected] of [[2000000, 740000], [2200000, 740000], [2400000, 800000], [6000000, 1640000], [8500000, 1950000], [12000000, 1950000]]) {
    assert.equal(calcKyuyoKojo(annual, "R8"), expected, `年収${annual}`);
  }
  for (const [income, expected] of [[4890000, 1040000], [4890001, 670000], [6550001, 620000], [23500001, 480000], [24000001, 320000], [24500001, 160000], [25000001, 0]]) {
    assert.equal(calcKisoKojo(income, "R8"), expected, `所得${income}`);
  }
});

test("税務カレンダーの期限", () => {
  const dueDays = (month) => {
    page.$("calendar-month").value = String(month);
    page.context.showCalendar();
    return Array.from(page.$("calendar-result").innerHTML.matchAll(/class="label">([^<]*)<\/span><span[^>]*>([^<]*)</g), (m) => `${m[1]} ${m[2]}`);
  };
  assert.ok(dueDays(3).includes("15日 住民税・事業税の申告期限（個人）"));
  assert.ok(dueDays(3).includes("31日 個人事業者の消費税申告・納付期限"));
  assert.ok(dueDays(7).includes("31日 所得税予定納税（第1期）"));
  assert.ok(dueDays(11).includes("30日 所得税予定納税（第2期）"));
  assert.ok(dueDays(11).includes("30日 法人税 中間申告（3月決算）"));
  assert.ok(!dueDays(9).some((line) => line.includes("中間申告")));
});

test("令和8年分の月額表は国税庁の表（zeigakuhyo2026/data/01-07.xls）と一致する", () => {
  const page = open("2026-12-23T10:00:00+09:00");
  const cases = [
    [374000, 5, 2910], [716000, 7, 21820],
    [740000, 0, 71680], [740000, 7, 26410],
    [2130000, 0, 549440], [2170000, 1, 564750], [2210000, 2, 580060], [2250000, 7, 569500],
    [3500000, 0, 1125270], [100000, "otsu", 3063]
  ];
  for (const [salary, column, expected] of cases) {
    assert.equal(page.tax("2026", salary, column), expected, `${salary} ${column}`);
  }
});
