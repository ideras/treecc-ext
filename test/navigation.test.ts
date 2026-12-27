import assert from "node:assert/strict";
import { test } from "node:test";
import { describe } from "../src/linter/describe.ts";
import { parse } from "../src/linter/index.ts";
import type { OutlineItem, Specification } from "../src/linter/model.ts";
import { definitionOf, referenceAt, referencesTo } from "../src/linter/navigation.ts";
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

function readFiles(): Specification {
  return parse(["ast.tc"], (path) => files[path]);
}

function find(spec: Specification, file: string, line: number, character: number) {
  return referenceAt(spec, file, { line: line - 1, character: character - 1 });
}

function show({ file, range: { start } }: Location): string {
  return `${file}:${start.line + 1}:${start.character + 1}`;
}

function showOutline(items: OutlineItem[]): string[] {
  return items.map(({ kind, name, detail, fullLocation: { range }, children }) => {
    const nested = children.length > 0 ? ` [${showOutline(children).join("; ")}]` : "";
    return `${kind} ${name}${detail && ` : ${detail}`} ${range.start.line + 1}-${range.end.line + 1}${nested}`;
  });
}

test("definitions", () => {
  const spec = readFiles();
  const definition = (...at: [string, number, number]) => show(definitionOf(spec, find(spec, ...at)!)!);
  assert.equal(definition("eval.tc", 2, 6), "ast.tc:6:7");
  assert.equal(definition("eval.tc", 2, 11), "ast.tc:4:16");
  assert.equal(definition("eval.tc", 2, 1), "eval.tc:1:25");
  assert.equal(definition("ast.tc", 5, 33), "ast.tc:1:7");
  assert.equal(definition("eval.tc", 1, 21), "ast.tc:4:7");
});

test("references", () => {
  const spec = readFiles();
  const references = (...at: [string, number, number]) =>
    referencesTo(spec, find(spec, ...at)!).map(({ location }) => show(location));
  assert.deepEqual(references("ast.tc", 1, 7), ["ast.tc:1:7", "ast.tc:5:14", "ast.tc:5:33", "eval.tc:1:31", "eval.tc:3:6"]);
  assert.deepEqual(references("eval.tc", 1, 25), ["eval.tc:1:25", "eval.tc:2:1", "eval.tc:3:1"]);
});

test("unknown names and C++ code have no references", () => {
  const spec = readFiles();
  assert.equal(find(spec, "eval.tc", 3, 20), undefined);
  assert.equal(find(spec, "eval.tc", 4, 1), undefined);
  assert.equal(find(spec, "eval.tc", 4, 12), undefined);
  assert.equal(find(spec, "ast.tc", 6, 22), undefined);
});

test("hover text", () => {
  const spec = readFiles();
  const text = (...at: [string, number, number]) => describe(spec, find(spec, ...at)!);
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

test("outline", () => {
  assert.deepEqual(showOutline(readFiles().outline), [
    "node Expr 1-3 [field kind : Kind 2-2]",
    "enum Kind 4-4 [value Whole 4-4; value Decimal 4-4]",
    "node Binary : Expr 5-5 [field left : Expr * 5-5]",
    "node Add : Binary 6-6 [field extra : int 6-6]",
    "operation eval : Kind 1-1",
    "case eval(Add, Whole) 2-2",
    "case eval(Expr, Kind) 3-3",
    "case other(Add, Missing) 4-4",
  ]);
});
