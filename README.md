# Tax Tools

> Single-HTML Japanese tax & accounting calculators — payroll withholding, officer compensation, furusato-nozei, depreciation, and more. Runs 100% in the browser (no backend; your inputs never leave the browser). Page views are measured with Google Analytics — see [privacy.html](privacy.html).
>
> **English:** This overview is all that's in English. The tools themselves and full documentation below are in Japanese, as they target Japanese tax law.

**公開URL**: https://sasakisrole.github.io/tax-tools/

---

日本の税務・会計実務で使う計算ツールを**単一HTML**にまとめたWebツール集。
ブラウザ完結・外部送信なし・インストール不要で使える。

## 収録ツール

### `index.html`（メイン）
- **受取利息・配当金の逆算計算**（法人用）
- **必要売上シミュレーター**
- **減価償却 耐用年数検索 / 償却計算**
- **税率一覧表**
- **主要税務スケジュール**
- **給与源泉税早見表**（月額表）
- **報酬源泉計算**
- **修繕費・資本的支出 判定フローチャート**
- **役員報酬シミュレーション**（社会保険料・手取り算出）
- **国民健康保険料シミュレーション**（大阪市・大阪府統一料率、令和6〜8年度）
- **和暦⇔西暦変換**（改元日基準で日付単位判定・双方向。生年月日・年号表記の換算）

### `calc.html`（税理士電卓・スマホ向け）
- ふつうの電卓（四則・%・桁区切り）＋ワンタップの消費税（10%/8%/1%、端数処理切替）・報酬源泉税・日数計算・和暦表示・計算履歴（端末内のみ）
- ホーム画面に追加してオフラインで使える（サービスワーカーは calc.html だけを対象）

### `beppyou4-keisan.html`（別表4 所得金額計算）
- 税引後利益と加減算項目から、別表4の流れに沿って所得金額を計算

### `nozei-calendar.html`（納税予測カレンダー）
- 前期確定額から、法人・個人の中間・予定納税・確定の納付予定を月別に自動配置（印刷・xlsx出力）

### `beta.html`（試験中・未検証）
- **各種の壁一覧**（令和8年分は119万/130万/136万/169万/178万/207万）
- **ふるさと納税 控除上限額シミュレーション**
- **法人・個人マネーフロー シミュレーター**
- **損益分岐点シミュレーター**

## 特徴

- **単一HTML**: 1ファイルをブラウザで開くだけ。インストール・アカウント登録不要
- **オフライン動作**: 一度開けばオフラインでも使える
- **プライバシー重視**: 入力データは一切送信しない（ブラウザ内計算のみ）
- **年度改正対応**: 令和8年（2026年）税制改正対応済み
  - 給与所得控除 最低額74万円の特例
  - 基礎控除（所得税）逓減ルール
- **計算エンジン検証**: ゴールデンテストで計算ロジックを自動検証（ホーム画面から実行可能）

## 使い方

ブラウザで https://sasakisrole.github.io/tax-tools/ を開くだけ。

ローカルで使いたい場合：
```bash
git clone https://github.com/sasakisrole/tax-tools.git
```
して `index.html` をブラウザで開く。

## 開発

`node --test` で、ホーム画面「計算エンジン検証」と同じゴールデンテスト（`tests/golden.test.js`）を含む全テストをブラウザなしで流せる（追加の依存なし）。率・税額表・控除を公表資料から作った期待値と突き合わせるテストは `tests/primary-source.test.js`。

## プライバシー

- 入力したデータは**ブラウザの外に一切出ません**
- GitHub Pages 経由のGoogle Analytics（PV計測のみ、個人データ送信なし）
- 詳細は [privacy.html](privacy.html)

## 年度改正チェックリスト

税制改正時の更新箇所は [TEST_CASES.md](TEST_CASES.md) を参照。

## 免責事項

本ツールは**計算の目安**を提供するものです。
実務の申告・判定にあたっては税理士・所轄税務署にご確認ください。
本ツールの計算結果に基づく判断で生じた損害について、作者は一切の責任を負いません。

## ライセンス

MIT License — [LICENSE](LICENSE) を参照
