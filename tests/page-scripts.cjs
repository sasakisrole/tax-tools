// 外部ファイルを読まないページ内のコードだけを、HTMLの記載順で取り出す。
module.exports = function pageScripts(html) {
  return Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1]);
};
