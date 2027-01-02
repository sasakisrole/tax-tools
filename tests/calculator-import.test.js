"use strict";
{
  const test = require("node:test");
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  // snapshot の仮画面だけを読み、既存の試験は重ねて登録しない。
  const helpers = fs.readFileSync(path.join(__dirname, "snapshot.test.js"), "utf8").split("\ntest(")[0];
  const loadPage = vm.runInNewContext(helpers + "\nloadPage", { require, __dirname, console });

  function linkedPages() {
    const source = loadPage("index.html");
    const page = loadPage("beta.html");
    const storage = page.context.localStorage = source.context.localStorage;
    source.setValues({ "yakuin-year": "R8", "yakuin-age": "under40", "yakuin-dependents": "0" });
    function salary(value) {
      source.setValues({ "yakuin-salary": String(value) });
      source.context.calcYakuin();
    }
    salary(500000);
    return { source, page, storage, salary, api: page.context };
  }

  const field = "furusato-jumin-shotokuwari";
  test("所得割のない旧データは前の人の実額を消して概算で印刷", () => {
    const { storage, api, page } = linkedPages();
    const saved = JSON.parse(storage.getItem("yakuin_furusato"));
    delete saved.juminShotokuWari;
    storage.setItem("yakuin_furusato", JSON.stringify(saved));
    page.edit(field, "600000");
    api.importFromYakuin();
    api.calcFurusato();
    assert.equal(api._furusatoData.limit, 78325);
    assert.equal(page.document.getElementById(field).value, "");
    api.print = () => assert.match(page.text("furusato-print-area"), /概算/);
    api.printFurusato();
  });

  test("役員報酬の概算と通知書からの手入力を区別", () => {
    const { api, page } = linkedPages();
    api.importFromYakuin();
    api.calcFurusato();
    assert.match(page.text("furusato-result"), /所得割額（概算）/);
    assert.equal(api._furusatoData.juuminTaxBase, 304500);
    for (const amount of ["304500", "600000"]) {
      page.edit(field, amount);
      api.calcFurusato();
      assert.equal(api._furusatoData.juuminMode, "exact");
      assert.equal(api._furusatoData.juuminTaxBase, Number(amount));
    }
    assert.equal(page.alerts.length, 0);
  });

  test("保存失敗時は前回の取込を防ぎ、再保存で復帰", () => {
    const { source, api, storage, salary, page } = linkedPages();
    const link = source.document.getElementById("yakuin-furusato-link");
    const save = storage.setItem;
    storage.setItem = () => { throw Error("容量不足"); };
    salary(90000);
    api.importFromYakuin();
    assert.equal(page.document.getElementById("furusato-income").value, "");
    assert.equal(link.style.display, "none");
    assert.match(source.text("yakuin-save-error"), /保存/);
    storage.setItem = save;
    for (const value of [90000, 500000]) {
      salary(value);
      assert.notEqual(link.style.display, "none");
      assert.equal(source.text("yakuin-save-error"), "");
      api.importFromYakuin();
      assert.equal(Number(page.document.getElementById(field).value), value === 90000 ? 0 : 304500);
    }
  });

  test("前回分を消せない場合も同じタブからの取込を止める", () => {
    const { source, api, storage, salary, page } = linkedPages();
    const flags = new Map();
    api.sessionStorage = source.context.sessionStorage = {
      getItem: key => flags.get(key), setItem: (key, value) => flags.set(key, value),
      removeItem: key => flags.delete(key)
    };
    const save = storage.setItem;
    storage.setItem = storage.removeItem = () => { throw Error("書き込み不可"); };
    salary(90000);
    api.importFromYakuin();
    assert.equal(page.document.getElementById("furusato-income").value, "");
    assert.match(page.text("furusato-import-msg"), /再計算/);
    storage.setItem = save;
    salary(500000);
    api.importFromYakuin();
    api.calcFurusato();
    assert.equal(api._furusatoData.limit, 78325);
  });

  test("車両を選び直すと経過年数も消える", () => {
    const { context: api, document } = loadPage("index.html");
    const el = id => document.getElementById("dep-used-" + id);
    for (const [name, years] of [["貨物自動車", 5], ["普通自動車", 6]]) {
      api.selectForCalc("車両運搬具", years, name);
      el("check").checked = true;
      api.toggleUsedAsset();
      assert.equal(el("years").value, "");
      el("years").value = "3";
      api.calcUsedLife();
    }
    assert.equal(Number(document.getElementById("dep-calc-life").value), 3);
  });

  test("マネーフローの料率と参照先を同じ年度にする", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "beta.html"), "utf8");
    const year = html.match(/var kr = MF_KENPO_RATES\['R(\d+)'\]/)[1];
    const link = html.match(/https:\/\/www\.kyoukaikenpo\.or\.jp\/[^"]+ryougakuhyou[^"]+/)[0];
    assert.ok(link.includes("/r" + year.padStart(2, "0") + "/"));
  });

  test("売上から出る額は売上と一致し、社保や経費の不足を別に示す", () => {
    const page = loadPage("beta.html");
    let rows;
    page.context.google = { visualization: {
      DataTable: class { addColumn() {} addRows(data) { rows = data; } },
      Sankey: class { draw() {} }
    }};
    for (const [revenue, salary, expenses, gap] of [[1000,700,300,110],[500,0,600,100],[3000,1200,300,0],[1000,600,200,0]]) {
      page.setValues({ "mf-revenue": revenue, "mf-salary": salary, "mf-expenses": expenses });
      page.context.updateMoneyFlow();
      const sum = re => rows.reduce((n,[from,,amount]) => n + (re.test(from) ? amount : 0), 0);
      assert.equal(sum(/^売上/), revenue);
      assert.equal(sum(/不足/), gap);
      if (gap) assert.match(page.text("mf-summary"), new RegExp("不足.*" + gap + "万円"));
      else assert.doesNotMatch(page.text("mf-summary"), /不足/);
    }
  });

  test("共通の金額欄は混在した区切りを拒否", () => {
    for (const name of ["index.html", "beta.html"]) {
      const { parseAmount } = loadPage(name).context;
      assert.ok(Number.isNaN(parseAmount("８０，０００、５００")));
      assert.equal(parseAmount("８０，０００，５００"), 80000500);
      assert.equal(parseAmount("８０、０００、５００"), 80000500);
    }
  });
}

{
  const assert = require("node:assert/strict");
  const test = require("node:test");
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const scripts = require("./page-scripts.cjs");

  function beppyou(data = {}) {
    function node() {
      const fields = new Map();
      return {
        value: "", textContent: "", children: [], dataset: {}, classList: { toggle() {} },
        set innerHTML(html) { this.html = html; this.children = []; },
        appendChild(child) { this.children.push(child); },
        querySelectorAll() { return this.children; },
        querySelector(key) {
          if (!fields.has(key)) {
            const child = node();
            if (key === ".preset-select") child.value = this.html.match(/value="([^"]+)" selected/)?.[1] || "";
            fields.set(key, child);
          }
          return fields.get(key);
        },
        addEventListener(type, fn) { this[type] = fn; },
        focus() {}
      };
    }
    const fields = new Map();
    function $(key) {
      if (!fields.has(key)) fields.set(key, node());
      return fields.get(key);
    }
    const page = vm.createContext({
      document: { getElementById: $, createElement: node },
      prompt: () => "例",
      localStorage: {
        getItem: () => JSON.stringify({ savedSets: { example: { name: "例", data } } }),
        setItem: assert.fail
      }
    });
    const html = fs.readFileSync(path.join(__dirname, "..", "beppyou4-keisan.html"), "utf8");
    vm.runInContext(scripts(html).join("\n"), page);
    page.copyText = text => { page.copied = text; };
    $("saved-select").value = "example";
    return { page, $ };
  }

  test("保存した欠損金控除と利益を入力欄と同じ書式で読む", () => {
    for (const [amount, income] of [["300,000", "700,000円"], ["△３００，０００", "700,000円"], [0, "1,000,000円"], [300000, "700,000円"]]) {
      const { page, $ } = beppyou({ currentProfit: amount === "300,000" ? 1000000 : "1,000,000", lossCarryforward: amount });
      page.loadSelected();
      assert.equal($("r-income").textContent, income);
      assert.equal($("input-notice").hidden, true);
      assert.equal($("print-button").disabled, false);
    }
  });

  test("読めない保存額をゼロ扱いせず、訂正するまで印刷・コピー・保存を止める", () => {
    for (const bad of [{ lossCarryforward: "30,00" }, { currentProfit: "不明" }, { lossCarryforward: 1.2 }]) {
      const { page, $ } = beppyou({ currentProfit: 1000000, lossCarryforward: 300000, ...bad });
      page.loadSelected();
      assert.equal($("r-income").textContent, "");
      assert.equal($("print-button").disabled, true);
      assert.doesNotMatch($("storage-status").textContent, /読込しました/);
      page.copyResult();
      assert.equal(page.copied, undefined);
      assert.equal(page.saveCurrent(), false);
      $("loss-carryforward").value = "300,000";
      $("current-profit").value = "1000000";
      assert.equal(page.updateResults(), true);
      assert.equal($("r-income").textContent, "700,000円");
    }
  });

  test("別表四のカンマと読点の混在だけを拒否する", () => {
    const { page, $ } = beppyou();
    for (const value of ["８０，０００、５００", "80、000,500"]) {
      $("current-profit").value = value;
      $("current-profit").input();
      assert.equal($("r-income").textContent, "");
      assert.match($("input-notice").textContent, /1件ずつ/);
    }
    for (const value of ["８０，０００，５００", "80、000、500"]) {
      $("current-profit").value = value;
      $("current-profit").input();
      assert.equal($("r-income").textContent, "80,000,500円");
      assert.equal($("input-notice").hidden, true);
    }
  });

  test("先頭ゼロを含む欠損の逐次入力と貼り付けを一致させる", () => {
    const { page, $ } = beppyou();
    const input = $("current-profit");
    for (const [value, income] of [["△０５００００", "△50,000円"], ["-0005", "△5円"], ["００５", "5円"], ["▲００", "0円"]]) {
      input.value = "";
      for (const ch of value) { input.value += ch; input.input(); }
      input.blur();
      assert.equal($("r-income").textContent, income);
      assert.equal($("input-notice").hidden, true);
      input.value = value;
      input.input();
      assert.equal($("r-income").textContent, income);
    }
  });

  test("/ 当期利益と記入した行の空欄をコピーにも残し、明示した0は除く", () => {
    const { page, $ } = beppyou();
    page.addRow("additions", "custom", "例の調整", "");
    page.addRow("additions", "custom", "記入済", 0);
    page.addRow("afterTentative", "custom", "例の後加算", 1234);
    page.copyResult();
    assert.match(page.copied, /空欄を0円として計算.*当期利益.*例の調整/);
    assert.doesNotMatch(page.copied, /空欄を0円として計算.*記入済/);
    assert.match(page.copied, /所得金額: 1,234円/);
  });

  test("別表四の途中で円単位を失う計算は、差引後が小さくても出力しない", () => {
    const max = Number.MAX_SAFE_INTEGER;
    for (const [profit, plus, minus] of [[max, 2, max], [-max, -2, -max], [0, max, max]]) {
      const { page, $ } = beppyou();
      $("current-profit").value = String(profit);
      page.addRow("additions", "custom", "加算例", plus);
      if (!profit) page.addRow("additions", "custom", "加算例2", 2);
      page.addRow("subtractions", "custom", "減算例", minus);
      assert.equal($("r-income").textContent, "");
      assert.equal($("print-button").disabled, true);
      assert.match($("input-notice").textContent, /途中|合計/);
      page.copyResult();
      assert.equal(page.copied, undefined);
      assert.equal(page.saveCurrent(), false);
    }
    for (const n of [max, -max]) {
      const { page, $ } = beppyou();
      $("current-profit").value = String(n > 0 ? n - 2 : n + 2);
      page.addRow("additions", "custom", "加算例", n > 0 ? 2 : -2);
      page.addRow("subtractions", "custom", "減算例", n);
      assert.equal($("r-income").textContent, "0円");
      assert.equal($("input-notice").hidden, true);
    }
  });
}

{
  const assert = require("node:assert/strict");
  const test = require("node:test");
  const vm = require("node:vm");
  const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "nozei-calendar.html"), "utf8");

  function calendar() {
    const fields = new Map();
    const input = {
      dataset: { path: "corporate.prevYear.corpTax" },
      classList: { contains: () => true, add() {}, remove() {} },
      addEventListener(name, fn) { this[name] = fn; }
    };
    function field(id) {
      if (!fields.has(id)) fields.set(id, { value: "", addEventListener() {} });
      return fields.get(id);
    }
    const page = vm.createContext({
      document: { getElementById: field, querySelectorAll: s => s === "[data-path]" ? [input] : [] },
      location: { search: "?nozeitest=1" }, confirm: () => true, today: "2026-12-31"
    });
    page.window = page;
    vm.runInContext('globalThis.Date = class extends Date { constructor(...args) { super(...(args.length ? args : [today + "T12:00:00"])); } }', page);
    for (const script of require("./page-scripts.cjs")(html)) vm.runInContext(script, page);
    return { page, input, field, api: page.nozeiTestApi };
  }

  test("カレンダーは混在する読点とカンマを金額の境目として扱う", () => {
    const { page, input, field, api } = calendar();
    api.setState({ corporate: { fiscalMonth: 3 } });
    for (const raw of ["８０，０００、５００", "80、000,500"]) {
      input.value = raw;
      input.input();
      assert.match(field("validation-message").textContent, /1つずつ/);
      assert.doesNotMatch(field("combined-result").innerHTML, /<table/);
      assert.ok(Number.isNaN(page.parseAmount(raw)));
      page.downloadXlsx(); // 不正入力の間は出力処理に入らない
    }
    for (const raw of ["８０，０００，５００", "80、000、500", "80 000 500"]) {
      input.value = raw;
      input.input();
      assert.equal(field("validation-message").textContent, "");
      assert.equal(api.state.corporate.prevYear.corpTax, 80000500);
      assert.match(field("combined-result").innerHTML, /40,000,200円/);
    }
  });

  test("カレンダーは全クリアの確定時に基準年を取り直す", () => {
    const { page, api } = calendar();
    function dates(year) {
      api.setState({ individual: { incomeTaxBase: 600000 } });
      const events = api.calculateIndividual().events.filter(e => e.taxKey === "incomeTax");
      assert.deepEqual(Array.from(events, e => [e.year, e.month, e.amount]),
        [[year, 7, 200000], [year, 11, 200000], [year + 1, 3, 200000]]);
    }
    page.clearAll();
    dates(2026);
    page.today = "2027-01-04";
    page.confirm = () => false;
    page.clearAll();
    dates(2026);
    page.confirm = () => true;
    page.clearAll();
    dates(2027);
    assert.match(page.makeFileName(), /20270104/);
  });

  test("/ 統合Excelは法人分の未計算、年税額と期限の注意を残す", () => {
    const { page, field, api } = calendar();
    page.switchTab("combined");
    const root = field("combined-result");
    const visible = s => s.replace(/<br>/g, "\n").replace(/<[^>]*>/g, "");
    root.querySelectorAll = selector => {
      assert.equal(selector, ".placeholder, .table-note");
      return Array.from(root.innerHTML.matchAll(/<div class="(?:placeholder|table-note)">(.*?)<\/div>/gs),
        m => ({ innerText: visible(m[1]) }));
    };
    page.document.querySelector = () => ({
      dataset: {},
      rows: Array.from(root.innerHTML.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs), row => ({
        cells: Array.from(row[1].matchAll(/<t[hd]\b[^>]*>(.*?)<\/t[hd]>/gs), cell => ({ innerText: visible(cell[1]) }))
      }))
    });
    let rows;
    page.XLSX = { utils: { aoa_to_sheet(data) { rows = data; }, book_new() {}, book_append_sheet() {} }, writeFile() {} };
    for (const fiscalMonth of ["", 10, 12]) {
      api.setState({ corporate: { fiscalMonth, prevYear: { corpTax: 800000, consumptionTaxNational: 60000000 } },
        individual: { incomeTaxBase: 600000 } });
      page.downloadXlsx();
      const all = rows.flat().join("\n");
      if (!fiscalMonth) {
        assert.match(all, /法人の決算月が未選択/);
        const july = rows.find(row => /^7月/.test(row[0]));
        assert.deepEqual(Array.from(july.slice(3, 9)), Array(6).fill("未計算"));
        assert.equal(july.at(-2), "200,000円");
      } else {
        assert.doesNotMatch(all, /未選択|未計算/);
        assert.match(all, /前期の年税額.*中間納付額/);
        assert.match(all, /800,000円/);
        if (fiscalMonth === 10) {
          assert.match(all, /2026\/12\/31/);
          assert.match(all, /12月29日〜31日.*翌営業日/);
        } else assert.match(all, /2028年以降の祝日/);
      }
    }
  });

  test("カレンダーは国税入力を表示し、地方分の計算前後の切り捨てを説明する", () => {
    const { api } = calendar();
    assert.match(html, /国税の100円未満を切り捨ててから 22\/78 .*結果も100円未満を切り捨て/);
    for (const [amount, local] of [[390300, 110000], [390355, 110000], [390400, 110100]]) {
      api.setState({ corporate: { fiscalMonth: 3, prevYear: { consumptionTaxNational: amount } } });
      const events = api.calculateCorporate().events;
      const final = key => events.find(e => e.taxKey === key && e.deadlineType === "確定").amount;
      assert.equal(final("consumptionNational"), amount);
      assert.equal(final("consumptionLocal"), local);
    }
  });
}

{
  const assert = require("node:assert/strict");
  const test = require("node:test");
  const vm = require("node:vm");
  const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "calc.html"), "utf8");
  const script = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1]).join("\n");

  function calculator(saved = null) {
    const elements = new Map();
    function node() {
      return {
        textContent: "", style: {}, classList: { toggle() {} },
        setAttribute() {}, appendChild(child) { this.textContent += child.textContent; },
        addEventListener(type, fn) { this[type] = fn; }
      };
    }
    function el(id) {
      if (!elements.has(id)) elements.set(id, node());
      return elements.get(id);
    }
    const tab = el("tab-hist");
    tab.dataset = { view: "hist" };
    const document = {
      ...node(), createElement: node, getElementById: el, querySelector: el,
      querySelectorAll: s => s === '[role="tab"]' ? [tab] : []
    };
    const localStorage = {
      getItem(key) { if (key !== "taxcalc-history-v1") return null; if (saved instanceof Error) throw saved; return saved; },
      setItem(key, value) { if (key === "taxcalc-history-v1") saved = value; }
    };
    vm.runInNewContext(script, { document, localStorage, navigator: {} });
    return {
      el, history: () => saved,
      keys(s) { for (const key of s) document.keydown({ key, preventDefault() {} }); },
      press(act) { el(".keys").click({ target: { closest: () => ({ dataset: { act } }) } }); }
    };
  }

  test("読み込めない履歴を残し、計算結果と別に知らせる", () => {
    for (const saved of ['[{"label":', "", "{}", "[null]", new Error("読込失敗")]) {
      const c = calculator(saved);
      c.keys("1+2=");
      assert.equal(c.history(), saved);
      assert.equal(c.el("main").textContent, "3");
      assert.match(c.el("hist-warning").textContent, /履歴.*読み込め/);
      c.el("tab-hist").click();
      assert.ok(c.el("hist-empty").hidden && !c.el("hist-clear").hidden);
    }
    const old = { label: "2 + 3", value: 5 };
    for (const saved of [null, "[]", JSON.stringify([old])]) {
      const c = calculator(saved);
      c.keys("1+2=");
      assert.deepEqual(JSON.parse(c.history()).map(h => h.value), saved?.includes("label") ? [3, 5] : [3]);
      assert.equal(c.el("hist-warning").textContent, "");
    }
  });

  test("日数は3桁区切りだけを認め、複数の数字をつなげない", () => {
    for (const [raw, days] of [["30 60"], ["30,60"], ["１，２３"], ["30", 30], ["１，２３４", 1234], ["−3 060", -3060]]) {
      const c = calculator();
      c.el("d-base").value = "2026-12-29";
      c.el("d-days").value = raw;
      c.el("d-add-btn").click();
      if (days === undefined) {
        assert.equal(c.history(), null);
        assert.match(c.el("d-add-out").textContent, /整数/);
      } else {
        assert.equal(JSON.parse(c.history())[0].value, days);
        assert.doesNotMatch(c.el("d-add-out").textContent, /整数/);
      }
    }
  });

  test("途中の16桁の整数を丸めず、差額から源泉税を計算する", () => {
    const a = "999999999999999";
    for (const n of [19, 20, 1, 0]) {
      const c = calculator();
      c.keys(a + "+" + n + "-" + a + "=");
      assert.equal(c.el("main").textContent, String(n));
      c.press("withholding");
      assert.match(c.el("expr").textContent, new RegExp("報酬 " + n + "円"));
      assert.equal(c.el("main").textContent, String(Math.floor(n * 0.1021)));
    }
    const c = calculator();
    c.keys(a + "*10=");
    c.press("withholding");
    assert.equal(c.el("main").textContent, "エラー");
    assert.match(c.el("detail").textContent, /大き/);
    assert.equal(c.history(), null);
  });
}
