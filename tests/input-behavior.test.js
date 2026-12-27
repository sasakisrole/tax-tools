const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const pageScripts = require("./page-scripts.cjs");

const root = path.resolve(__dirname, "..");

function inlineScript(fileName) {
  const html = fs.readFileSync(path.join(root, fileName), "utf8");
  const scripts = pageScripts(html);
  assert.ok(scripts.length, `${fileName} must contain an inline script`);
  return scripts.join("\n").replace(/\nsetup\(\);\s*$/, "\n");
}

function element() {
  const selectors = new Map();
  const node = {
    value: "",
    textContent: "",
    _innerHTML: "",
    children: [],
    dataset: {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    },
    addEventListener() {},
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
    },
    focus() {},
    querySelector(selector) {
      if (!selectors.has(selector)) {
        const child = element();
        if (selector === ".preset-select") {
          const selected = this._innerHTML.match(/<option value="([^"]*)" selected>/);
          child.value = selected ? selected[1] : "";
        }
        selectors.set(selector, child);
      }
      return selectors.get(selector);
    },
    querySelectorAll(selector) {
      return selector === ".adjust-row"
        ? this.children.filter((child) => child.className === "adjust-row")
        : [];
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    },
    select() {}
  };
  Object.defineProperty(node, "innerHTML", {
    get() { return this._innerHTML; },
    set(value) {
      this._innerHTML = value;
      if (value === "") this.children = [];
    }
  });
  return node;
}

function documentStub() {
  const elements = new Map();
  return {
    createElement() { return element(); },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    querySelector() { return element(); },
    querySelectorAll() { return []; }
  };
}

function loadBeppyou() {
  const storage = { raw: null };
  const document = documentStub();
  const context = vm.createContext({
    console,
    document,
    prompt: () => "途中保存",
    localStorage: {
      getItem() { return storage.raw; },
      setItem(_key, value) { storage.raw = value; }
    }
  });
  const expose = `\nglobalThis.testApi = {
    parseMoney, formatInput, getRows, collectData, calculate, updateResults, saveCurrent, copyResult,
    addRow, setup,
    readStore, refreshSavedList, loadSelected
  };`;
  vm.runInContext(inlineScript("beppyou4-keisan.html") + expose, context);
  return { api: context.testApi, document, storage };
}

function loadNozei() {
  const document = documentStub();
  const context = vm.createContext({ console, document, location: { search: "" } });
  const expose = `\nglobalThis.testApi = {
    state, normalizeMoneyText, updateStateFromInput, formatInputValue,
    formatYen, calculateCorporate
  };`;
  vm.runInContext(inlineScript("nozei-calendar.html") + expose, context);
  return { api: context.testApi, document };
}

function moneyInput(value) {
  return {
    value,
    dataset: { path: "corporate.prevYear.corpTax" },
    classList: { add() {}, remove() {} }
  };
}

test("別表4の空欄と明示的な0はどちらも0として計算する", () => {
  const { api, document } = loadBeppyou();
  for (const value of [undefined, ""]) {
    const input = { value };
    assert.equal(api.parseMoney(value), undefined);
    assert.equal(api.formatInput(input), true);
    assert.equal(input.value, "");
  }
  assert.equal(api.parseMoney("0"), 0);
  assert.equal(api.parseMoney(0), 0);
  const zeroInput = { value: "0" };
  assert.equal(api.formatInput(zeroInput), true);
  assert.equal(zeroInput.value, "0");

  assert.equal(api.updateResults(), true);
  assert.equal(document.getElementById("income-amount").textContent, "0円");

  document.getElementById("current-profit").value = "0";
  document.getElementById("loss-carryforward").value = "0";
  assert.equal(api.updateResults(), true);
  assert.equal(document.getElementById("income-amount").textContent, "0円");
});

test("別表4の初期表示後に当期利益を入力すると所得金額を計算する", () => {
  const { api, document } = loadBeppyou();
  api.setup();

  assert.equal(document.getElementById("additions-list").children.length, 1);
  assert.equal(document.getElementById("subtractions-list").children.length, 1);
  assert.equal(document.getElementById("afterTentative-list").children.length, 1);
  document.getElementById("current-profit").value = "5,000,000";

  assert.equal(api.updateResults(), true);
  assert.equal(document.getElementById("income-amount").textContent, "5,000,000円");
  assert.notEqual(document.getElementById("income-amount").textContent, "0円");
});

test("別表4の空行はgetRowsの集計対象に含めない", () => {
  const { api } = loadBeppyou();
  api.addRow("additions");
  assert.equal(api.getRows("additions").length, 0);
});

test("別表4の数字なし文字列は入力エラーになり、値を消さない", () => {
  const { api, document } = loadBeppyou();
  const input = { value: "not-a-number" };
  assert.equal(api.parseMoney(input.value), null);
  assert.equal(api.formatInput(input), false);
  assert.equal(input.value, "not-a-number");
  document.getElementById("current-profit").value = input.value;
  document.getElementById("loss-carryforward").value = "0";
  assert.equal(api.updateResults(), false);
  assert.match(document.getElementById("storage-status").textContent, /当期利益又は当期欠損の額/);
});

test("別表4の巨大桁は入力エラーになり、値を消さない", () => {
  const { api, document } = loadBeppyou();
  const input = { value: "9".repeat(400) };
  assert.equal(api.parseMoney(input.value), null);
  assert.equal(api.formatInput(input), false);
  assert.equal(input.value, "9".repeat(400));
  document.getElementById("current-profit").value = input.value;
  document.getElementById("loss-carryforward").value = "0";
  assert.equal(api.updateResults(), false);
  assert.match(document.getElementById("storage-status").textContent, /当期利益又は当期欠損の額/);
});

test("別表4の無効入力はlocalStorageへ保存しない", () => {
  const { api, document, storage } = loadBeppyou();
  document.getElementById("current-profit").value = "-";
  document.getElementById("loss-carryforward").value = "0";
  assert.equal(api.saveCurrent(), false);
  assert.equal(storage.raw, null);
  assert.match(document.getElementById("storage-status").textContent, /当期利益又は当期欠損の額/);
});

test("別表4の有効入力は従来の算式どおりに計算する", () => {
  const { api } = loadBeppyou();
  const result = api.calculate({
    currentProfit: 1000000,
    additions: [{ amount: 250000 }],
    subtractions: [{ amount: 100000 }],
    afterTentative: [{ amount: 50000 }],
    lossCarryforward: 200000
  });
  assert.equal(result.additionTotal, 250000);
  assert.equal(result.subtractionTotal, 100000);
  assert.equal(result.tentative, 1150000);
  assert.equal(result.afterTentativeTotal, 50000);
  assert.equal(result.total, 1200000);
  assert.equal(result.income, 1000000);
});

test("別表4の小数点・括弧・途中のマイナス・英字を含む金額は、桁をつながず入力エラーにする", () => {
  const { api, document } = loadBeppyou();
  for (const value of ["1,234.00", "1234.5", "(500)", "100-50", "5e3", "100-"]) {
    const input = { value };
    assert.equal(api.parseMoney(value), null, `parseMoney ${value}`);
    assert.equal(api.formatInput(input), false, `formatInput ${value}`);
    assert.equal(input.value, value, `値を消さない ${value}`);
  }
  document.getElementById("current-profit").value = "1234.5";
  document.getElementById("loss-carryforward").value = "0";
  assert.equal(api.updateResults(), false);
  assert.match(document.getElementById("storage-status").textContent, /当期利益又は当期欠損の額/);
});

test("別表4の貼り付けで混ざるマイナス記号（U+2212・U+2010）と半角カンマはマイナス・区切りとして読む", () => {
  const { api } = loadBeppyou();
  assert.equal(api.parseMoney("\u2212500"), -500);
  assert.equal(api.parseMoney("\u20101,000"), -1000);
  assert.equal(api.parseMoney("1,234,567"), 1234567);
  assert.equal(api.parseMoney("△ 500"), -500);
});

test("別表4の欠損金等の当期控除額は△付きで入れても控除額として引く", () => {
  const { api, document } = loadBeppyou();
  for (const loss of ["500,000", "△500,000", "-500000"]) {
    document.getElementById("current-profit").value = "9,000,000";
    document.getElementById("loss-carryforward").value = loss;
    assert.equal(api.updateResults(), true, `控除額 ${loss}`);
    assert.equal(document.getElementById("income-amount").textContent, "8,500,000円", `控除額 ${loss}`);
  }
  document.getElementById("loss-carryforward").value = "△500,000";
  const data = api.collectData();
  assert.equal(data.lossCarryforward, 500000);
});

// 構文エラーだけは空の保存領域へ救済される現状を固定する。
test("別表4の空欄は0として計算しつつ、どの欄を0にしたか画面に出す", () => {
  const { api, document } = loadBeppyou();
  api.setup();
  api.addRow("additions", "custom", "交際費", "");

  assert.equal(api.updateResults(), true);
  const notice = document.getElementById("input-notice");
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /^空欄を0円として計算しました: /);
  assert.ok(notice.textContent.includes("当期利益又は当期欠損の額"));
  assert.ok(notice.textContent.includes("加算「交際費」"));
});

test("別表4の空欄を埋めると告知が消え、無効入力のときは結果の上に無効欄を出す", () => {
  const { api, document } = loadBeppyou();
  api.setup();
  const notice = document.getElementById("input-notice");

  document.getElementById("current-profit").value = "1,000,000";
  document.getElementById("loss-carryforward").value = "0";
  assert.equal(api.updateResults(), true);
  assert.equal(notice.hidden, true);
  assert.equal(notice.textContent, "");

  document.getElementById("current-profit").value = "not-a-number";
  assert.equal(api.updateResults(), false);
  assert.equal(notice.hidden, false);
  assert.equal(notice.textContent, "無効な金額欄があります: 当期利益又は当期欠損の額");
});

test("現状固定: 別表4の壊れたJSONは空の保存領域として救済される", () => {
  const { api, storage } = loadBeppyou();
  storage.raw = "{";
  const store = api.readStore();
  assert.equal(store.version, "1.0");
  assert.equal(Object.keys(store.savedSets).length, 0);
});

test("別表4の形が壊れたsavedSetsは例外にせず読み飛ばす", () => {
  const { api, storage } = loadBeppyou();
  storage.raw = JSON.stringify({ savedSets: { broken: null } });
  assert.doesNotThrow(() => api.refreshSavedList(""));
});

test("別表4の形が壊れたdataは例外にせず読み込みを拒否する", () => {
  const { api, document, storage } = loadBeppyou();
  storage.raw = JSON.stringify({
    savedSets: { broken: { name: "Sample", data: "invalid-shape" } }
  });
  document.getElementById("saved-select").value = "broken";
  assert.doesNotThrow(() => api.loadSelected());
});

// これは現状固定であって望ましい挙動ではない。修正時は期待値を未入力または入力エラーへ反転する。
test("現状固定（望ましい挙動ではない）: 納税カレンダーの未入力・空文字・数字なし文字列は空欄と0になり、修正時は期待値を未入力またはエラーへ反転する", () => {
  const { api } = loadNozei();
  for (const value of [undefined, "", "notanumber"]) {
    const input = moneyInput(value);
    api.updateStateFromInput(input);
    assert.equal(input.value, "");
    assert.equal(api.state.corporate.prevYear.corpTax, 0);
  }
});

// これは現状固定であって望ましい挙動ではない。修正時は期待値を不正文字エラーへ反転する。
test("現状固定（望ましい挙動ではない）: 納税カレンダーの混在する不正文字は黙って除かれ、修正時は期待値を入力エラーへ反転する", () => {
  const { api } = loadNozei();
  const input = moneyInput("12abc3");
  api.updateStateFromInput(input);
  assert.equal(input.value, "123");
  assert.equal(api.state.corporate.prevYear.corpTax, 123);
});

// これは現状固定であって望ましい挙動ではない。修正時は期待値を有限値または桁数エラーへ反転する。
test("現状固定（望ましい挙動ではない）: 納税カレンダーの巨大桁はInfinityで表示・計算され、修正時は期待値を有限値または桁数エラーへ反転する", () => {
  const { api } = loadNozei();
  const huge = "9".repeat(400);
  const input = moneyInput(huge);
  api.updateStateFromInput(input);

  assert.equal(input.value, huge);
  assert.equal(api.state.corporate.prevYear.corpTax, Infinity);
  assert.equal(api.formatInputValue(Infinity), "∞");
  assert.equal(api.formatYen(Infinity), "∞円");

  api.state.corporate.fiscalMonth = 3;
  const result = api.calculateCorporate();
  const finalEvent = result.events.find((event) => event.taxKey === "corpTax" && event.deadlineType === "確定");
  assert.equal(finalEvent.amount, Infinity);
});

test("別表4は表計算から貼った複数の金額を拒否し、桁区切りは読む", () => {
  const { api, document, storage } = loadBeppyou();
  const input = document.getElementById("current-profit");
  for (const value of ["12\t345", "１，２００円\t３，４００円", "800,000 100,000", "800000 100000", "800,000 500", "800円 500円", "800000 500", "1234 567"]) {
    input.value = value;
    assert.equal(api.formatInput(input), false);
    assert.equal(input.value, value);
    assert.equal(api.updateResults(), false);
    assert.match(document.getElementById("input-notice").textContent, /無効な金額欄/);
    assert.equal(api.saveCurrent(), false);
    assert.equal(storage.raw, null);
  }
  for (const value of ["１ ２３４　５６７ ８９０円", "１，２３４，５６７，８９０ 円"]) assert.equal(api.parseMoney(value), 1234567890);
});

test("別表4は途中保存後も空欄・入力済みの0・入力漏れの知らせを区別する", () => {
  const { api, document } = loadBeppyou();
  api.setup();
  const profit = document.getElementById("current-profit");
  const loss = document.getElementById("loss-carryforward");
  const notice = document.getElementById("input-notice");
  api.addRow("additions", "custom", "交際費", "");
  api.addRow("subtractions", "custom", "調整額", 0);
  api.addRow("afterTentative", "custom", "その他", 1234);
  const before = notice.textContent;
  assert.match(before, /当期利益.*交際費/);
  function saveAndReload() {
    assert.equal(api.saveCurrent(), true);
    document.getElementById("saved-select").value = Object.keys(api.readStore().savedSets).at(-1);
    profit.value = loss.value = "999";
    api.loadSelected();
  }
  saveAndReload();
  assert.equal(profit.value, "");
  assert.equal(loss.value, "");
  assert.equal(notice.textContent, before);
  assert.equal(notice.hidden, false);
  const amounts = (kind) => document.getElementById(kind + "-list").children.map(
    (row) => row.querySelector(".amount-input").value
  );
  assert.deepEqual(amounts("additions"), ["", ""]);
  assert.deepEqual(amounts("subtractions"), ["", "0"]);
  assert.deepEqual(amounts("afterTentative"), ["", "1,234"]);
  assert.equal(document.getElementById("income-amount").textContent, "1,234円");
  profit.value = loss.value = "0";
  saveAndReload();
  assert.equal(profit.value, "0");
  assert.equal(loss.value, "0");
  assert.doesNotMatch(notice.textContent, /当期利益/);
  assert.match(notice.textContent, /交際費/);
});

test("別表4は旧形式の保存データの0と仮計後加算を読み込める", () => {
  const { api, document, storage } = loadBeppyou();
  const data = {
    currentProfit: 0, lossCarryforward: 0, afterTentative: { donation: 1000 },
    additions: [{ preset: "custom", label: "交際費", amount: 0 }]
  };
  storage.raw = JSON.stringify({ version: "1.0", savedSets: { old: { name: "旧形式", data } } });
  document.getElementById("saved-select").value = "old";
  api.loadSelected();
  assert.equal(document.getElementById("current-profit").value, "0");
  assert.equal(document.getElementById("loss-carryforward").value, "0");
  assert.equal(document.getElementById("input-notice").hidden, true);
  assert.equal(document.getElementById("income-amount").textContent, "1,000円");
});

test("別表4は金額の誤りで小計・所得・印刷を消し、修正後に復帰する", () => {
  const { api, document } = loadBeppyou();
  const input = document.getElementById("current-profit");
  const button = document.getElementById("print-button");
  for (const value of ["1,,000", "123円4", "9007199254740992"]) {
    input.value = "￥1 ５００ 000円";
    assert.equal(api.updateResults(), true);
    assert.equal(document.getElementById("income-amount").textContent, "1,500,000円");
    assert.equal(button.disabled, false);
    input.value = value;
    assert.equal(api.updateResults(), false);
    for (const id of ["income-amount", "r-income", "addition-total"]) assert.equal(document.getElementById(id).textContent, "");
    assert.equal(button.disabled, true);
  }
});

test("別表4は単位付きの2つの金額をつなげず、コピー済みの表示も残さない", () => {
  const { api, document } = loadBeppyou();
  const input = document.getElementById("current-profit");
  const status = document.getElementById("copy-status");
  for (const value of ["１，２００円、３，４００円", "８００ 円　５００ 円"]) {
    input.value = "10000";
    assert.equal(api.updateResults(), true);
    status.textContent = "コピーしました。";
    input.value = value;
    api.copyResult();
    assert.match(status.textContent, /コピーしていません/);
    status.textContent = "コピーしました。";
    assert.equal(api.updateResults(), false);
    assert.equal(status.textContent, "");
    assert.equal(api.saveCurrent(), false);
  }
});

// 各ページは1ファイルだけ保存しても動く約束なので、共通の処理もページの中に同じ内容で持つ。
test("金額の読み取りは4ページとも同じ内容で、自作の外部ファイルに頼らない", () => {
  const sources = ["index.html", "beta.html", "nozei-calendar.html", "beppyou4-keisan.html"].map((name) => {
    const html = fs.readFileSync(path.join(root, name), "utf8").replace(/\r\n/g, "\n");
    assert.doesNotMatch(html, /<script[^>]*\bsrc="(?!https:)/, name);
    const found = html.match(/function parseAmount\([\s\S]*?\n}\n/g);
    assert.equal(found?.length, 1, name);
    return found[0];
  });
  assert.equal(new Set(sources).size, 1);
});
