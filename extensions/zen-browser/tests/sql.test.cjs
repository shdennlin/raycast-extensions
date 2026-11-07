const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function loadModule() {
  const source = readFileSync(path.join(__dirname, "..", "src", "util", "sql.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  const exports = {};
  runInNewContext(outputText, { exports });
  return exports;
}

const { escapeSqlString } = loadModule();

test("escapeSqlString doubles single quotes", () => {
  assert.equal(escapeSqlString("it's"), "it''s");
  assert.equal(escapeSqlString("plain"), "plain");
  assert.equal(escapeSqlString("a''b"), "a''''b");
});
