import assert from "node:assert/strict";
import { test } from "node:test";
import { contextAfter } from "../src/completion/context.ts";
import { directiveDocs, optionDocs } from "../src/completion/documentation.ts";
import { itemsFor, type Item } from "../src/completion/items.ts";
import snippets from "../src/completion/snippets.json" with { type: "json" };
import { lint, parse } from "../src/linter/index.ts";
import { keywords } from "../src/linter/lexer.ts";
import { optionNames } from "../src/linter/options.ts";

const nodes = `%option lang = "C++"
%node Expr %abstract %typedef
%node Binary Expr %abstract
%node Add Binary
%node Sub Binary
%node Number Expr
%enum Kind = { Whole, Decimal }
`;

const contexts: [text: string, kind: string][] = [
  ["", "declaration"],
  ["%node A %typedef\n", "declaration"],
  ["%node A\n", "declaration"],
  ["%node A = { int x; }\n", "declaration"],
  ["%option reentrant\n", "declaration"],
  ['%include "a.tc"\n', "declaration"],
  ["%operation void f(A *a)\n", "declaration"],
  ["%operation int f(A *a) = {0};\n", "declaration"],
  ["f(A) { x(); }\n", "declaration"],
  ["%{ int x; %}\n", "declaration"],
  ["%node ", "none"],
  ["%node A ", "parent"],
  ["%node A B ", "node-flag"],
  ["%node A %typedef ", "node-flag"],
  ["%node A = { ", "field"],
  ["%node A = { int x; ", "field"],
  ["%node A = { %nocreate ", "type"],
  ["%node A = { %nocreate int x = {1}; ", "field"],
  ["%node A = { int ", "none"],
  ["%enum A = { ", "none"],
  ["%option ", "option"],
  ["%option lang = ", "language"],
  ['%option lang = "', "language"],
  ['%option prefix = "', "none"],
  ["%decls ", "literal"],
  ["%operation ", "type"],
  ["%operation %inline ", "type"],
  ["%operation void ", "none"],
  ["%operation void f(", "parameter"],
  ["%operation void f([", "parameter"],
  ["%operation void f(A *a, ", "parameter"],
  ["%operation void f(A *", "none"],
  ["f(", "trigger"],
  ["%node A B\nf(", "trigger"],
  ["%operation void f(A *a)\nf(", "trigger"],
  ["%option reentrant\nf(", "trigger"],
  ["f(A), f(", "trigger"],
  ["f(A), ", "operation-name"],
  ["f(A) ", "none"],
  ["f(A) { g(", "none"],
  ["%{ f(", "none"],
  ["%%\n", "none"],
  ["// ", "none"],
  ["%node A // ", "none"],
  ["/* ", "none"],
  ["// comment\n", "declaration"],
];

for (const [text, kind] of contexts) {
  test(`context after ${JSON.stringify(text)}`, () => assert.equal(contextAfter(text).kind, kind));
}

function suggest(text: string): Item[] {
  const spec = parse(["a.tc"], () => text);
  return itemsFor(contextAfter(text), spec, () => false).toSorted((a, b) => a.group - b.group);
}

function labels(text: string): string[] {
  return suggest(text).map(({ label }) => label);
}

test("cases that are missing come first", () => {
  const text = `${nodes}%operation void f(Expr *e)\nf(Add) {}\nf(`;
  assert.deepEqual(suggest(text).map(({ label, detail }) => [label, detail]), [
    ["Sub", "missing"],
    ["Number", "missing"],
    ["Expr", undefined],
    ["Binary", "Expr"],
    ["Add", "already has a case"],
  ]);
});

test("each trigger suggests its own type", () => {
  const text = `${nodes}%operation void f([Expr *e], [Kind k])\nf(Expr, Whole) {}\nf(Expr, `;
  assert.deepEqual(labels(text), ["Decimal", "Kind", "Whole"]);
});

test("a parent cannot be the node itself or inherit from it", () => {
  assert.deepEqual(labels(`${nodes}%node Binary `).slice(0, 2), ["Expr", "Number"]);
});

test("node types are inserted as pointers", () => {
  const items = suggest(`${nodes}%operation void g(`);
  assert.equal(items.find(({ label }) => label === "Expr")?.snippet, "Expr *");
  assert.equal(items.find(({ label }) => label === "Kind")?.snippet, "Kind");
});

test("operations are suggested where a case can start", () => {
  const text = `${nodes}%operation void print(Expr *e)\n`;
  assert.equal(labels(text)[0], "print");
  assert.deepEqual(labels(`${text}print(Add), `), ["print"]);
});

test("every directive and option is documented", () => {
  assert.deepEqual(Object.keys(directiveDocs).filter((name) => name !== "%{").sort(), [...keywords].sort());
  assert.deepEqual(Object.keys(optionDocs).sort(), [...optionNames].sort());
});

test("templates have valid syntax", () => {
  for (const { label, text } of snippets) {
    if (label === "%option") continue;
    const plain = text.replace(/\$\{\d+:(\w+)\}/g, "$1").replace(/\$\d/g, "");
    const errors = lint(["a.tc"], () => plain).filter(({ code }) => code === "syntax");
    assert.deepEqual(errors, [], label);
  }
});
