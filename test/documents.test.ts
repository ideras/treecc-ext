import assert from "node:assert/strict";
import { basename, resolve } from "node:path";
import { test } from "node:test";
import { Documents } from "../src/editor/documents.ts";
import type { OutlineItem } from "../src/linter/model.ts";
import type { Location } from "../src/linter/source.ts";

const files: Record<string, string> = {
  "ast.tc": `%node Expr %abstract %typedef = {
  Kind kind;
}
%enum Kind = { Whole, Decimal }
%node Binary Expr %abstract = { Expr *left; }
%node Add Binary = { int extra; }
%include "eval.tc"
`,
  "eval.tc": `%operation %inline Kind eval([Expr *e], [Kind k]) = {Whole}
eval(Add, Whole),
eval(Expr, Kind) { Add a; eval(a); }
other(Add, Missing) {}
`,
};

function open(texts: Record<string, string>, configured: string[][] = []): Documents {
  const byPath = new Map(Object.entries(texts).map(([name, text]) => [resolve(name), text]));
  const documents = new Documents({
    read: (path) => byPath.get(path),
    configuredSpecifications: () => configured.map((roots) => roots.map((name) => resolve(name))),
  });
  for (const path of byPath.keys()) documents.refresh(path);
  return documents;
}

function at(file: string, line: number, character: number) {
  return [resolve(file), { line: line - 1, character: character - 1 }] as const;
}

function show({ file, range: { start } }: Location): string {
  return `${basename(file)}:${start.line + 1}:${start.character + 1}`;
}

function showOutline(items: OutlineItem[]): string[] {
  return items.map(({ kind, name, detail, fullLocation: { range }, children }) => {
    const nested = children.length > 0 ? ` [${showOutline(children).join("; ")}]` : "";
    return `${kind} ${name}${detail && ` : ${detail}`} ${range.start.line + 1}-${range.end.line + 1}${nested}`;
  });
}

test("definitions", () => {
  const documents = open(files);
  const definition = (...place: [string, number, number]) => documents.definitions(...at(...place)).map(show);
  assert.deepEqual(definition("eval.tc", 2, 6), ["ast.tc:6:7"]);
  assert.deepEqual(definition("eval.tc", 2, 11), ["ast.tc:4:16"]);
  assert.deepEqual(definition("eval.tc", 2, 1), ["eval.tc:1:25"]);
  assert.deepEqual(definition("ast.tc", 5, 33), ["ast.tc:1:7"]);
  assert.deepEqual(definition("eval.tc", 1, 21), ["ast.tc:4:7"]);
});

test("references", () => {
  const documents = open(files);
  const references = (...place: [string, number, number]) => documents.references(...at(...place), true).map(show);
  assert.deepEqual(references("ast.tc", 1, 7), ["ast.tc:1:7", "ast.tc:5:14", "ast.tc:5:33", "eval.tc:1:31", "eval.tc:3:6"]);
  assert.deepEqual(references("eval.tc", 1, 25), ["eval.tc:1:25", "eval.tc:2:1", "eval.tc:3:1"]);
  assert.deepEqual(documents.references(...at("eval.tc", 1, 25), false).map(show), ["eval.tc:2:1", "eval.tc:3:1"]);
});

test("unknown names and C++ code have no references", () => {
  const documents = open(files);
  const references = (...place: [string, number, number]) => documents.references(...at(...place), true);
  assert.deepEqual(references("eval.tc", 3, 20), []);
  assert.deepEqual(references("eval.tc", 4, 1), []);
  assert.deepEqual(references("eval.tc", 4, 12), []);
  assert.deepEqual(references("ast.tc", 6, 22), []);
});

test("hover text", () => {
  const documents = open(files);
  const text = (...place: [string, number, number]) => documents.hover(...at(...place))?.text;
  assert.equal(
    text("eval.tc", 2, 6),
    "```treecc\n%node Add Binary\n```\n\nInherits from `Binary` → `Expr`\n\n" +
      "Fields:\n- `Kind kind` from `Expr`\n- `Expr *left` from `Binary`\n- `int extra`",
  );
  assert.equal(text("ast.tc", 4, 7), "```treecc\n%enum Kind\n```\n\nValues: `Whole`, `Decimal`");
  assert.equal(text("eval.tc", 2, 11), "```treecc\nWhole\n```\n\nValue of `Kind`");
  assert.equal(
    text("eval.tc", 2, 1),
    "```treecc\n%operation %inline Kind eval([Expr *e], [Kind k])\n```\n\nCases: `(Add, Whole)`, `(Expr, Kind)`",
  );
});

test("the outline of a file has only its own items", () => {
  const documents = open(files);
  assert.deepEqual(showOutline(documents.outline(resolve("ast.tc"))), [
    "node Expr 1-3 [field kind : Kind 2-2]",
    "enum Kind 4-4 [value Whole 4-4; value Decimal 4-4]",
    "node Binary : Expr 5-5 [field left : Expr * 5-5]",
    "node Add : Binary 6-6 [field extra : int 6-6]",
  ]);
  assert.deepEqual(showOutline(documents.outline(resolve("eval.tc"))), [
    "operation eval : Kind 1-1",
    "case eval(Add, Whole) 2-2",
    "case eval(Expr, Kind) 3-3",
    "case other(Add, Missing) 4-4",
  ]);
});

test("an included file uses the language of its root file", () => {
  const documents = open({
    "root.tc": '%option lang = "C++17"\n%node Expr %typedef\n%include "show.tc"\n',
    "show.tc": '%operation std::string show(Expr *e)\nshow(Expr) { return R"(})"; }\n',
  });
  assert.deepEqual(showOutline(documents.outline(resolve("show.tc"))), ["operation show : std::string 1-1", "case show(Expr) 2-2"]);
});

test("a file that no root file reads still has an outline", () => {
  const documents = open({ "a.tc": "%node A %typedef\n", "b.tc": "" }, [["a.tc", "b.tc"], ["b.tc"]]);
  assert.deepEqual(showOutline(documents.outline(resolve("a.tc"))), ["node A 1-1"]);
  const absolute = open({ "a.tc": `%include "${resolve("b.tc")}"`, "b.tc": "%node B %typedef\n" });
  assert.deepEqual(showOutline(absolute.outline(resolve("b.tc"))), ["node B 1-1"]);
});

test("results from several specifications are not repeated", () => {
  const documents = open({
    "a.tc": '%include "nodes.tc"\n%node A Base\n',
    "b.tc": '%include "nodes.tc"\n%node B Base\n',
    "nodes.tc": "%node Base %typedef\n%node Other\n",
  });
  assert.deepEqual(documents.definitions(...at("nodes.tc", 1, 7)).map(show), ["nodes.tc:1:7"]);
  assert.deepEqual(documents.references(...at("nodes.tc", 1, 7), true).map(show), ["nodes.tc:1:7", "a.tc:2:9", "b.tc:2:9"]);
  const problems = documents.problems([resolve("nodes.tc")]);
  assert.deepEqual([...problems.keys()], [resolve("nodes.tc")]);
  assert.equal(problems.get(resolve("nodes.tc"))?.length, 1);
});

test("suggestions replace the word at the cursor", () => {
  const documents = open({ "a.tc": "%node Expr %typedef\n%option lang = \"C++\"\n%operation void f(Expr *e)\nf(Expr) {}\n" });
  const suggest = (before: string, after: string, trigger?: string) => documents.suggestions(resolve("a.tc"), before, after, trigger);
  assert.deepEqual(suggest("%node Expr %typedef\n%no", "de A")?.replaced, { before: 3, after: 2 });
  assert.deepEqual(suggest('%node Expr %typedef\n%option lang = "C+', '+"')?.replaced, { before: 2, after: 1 });
  assert.equal(suggest("%node Expr %typedef\n ", "", " "), undefined);
});

test("the case being edited does not count as written", () => {
  const text = "%node Expr %typedef\n%operation void f(Expr *e)\nf(Expr) {}\n";
  const found = open({ "a.tc": text }).suggestions(resolve("a.tc"), text.slice(0, text.indexOf("Expr) {}")), "Expr) {}");
  assert.deepEqual(found?.items.map(({ label, detail }) => [label, detail]), [["Expr", "missing"]]);
});
