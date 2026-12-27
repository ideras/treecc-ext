import assert from "node:assert/strict";
import { test } from "node:test";
import { tokenize } from "./tokenize.ts";

function assertScope(source: string, text: string, scope: string): void {
  const matches = tokenize(source).filter((token) => token.text.trim() === text);
  assert.ok(
    matches.some((token) => token.scopes.includes(scope)),
    `"${text}" should have ${scope}, got ${JSON.stringify(matches)}`,
  );
}

const cpp = "meta.embedded.block.cpp";
const directive = "keyword.control.directive.treecc";
const operation = "entity.name.function.operation.treecc";

test("node declarations", () => {
  const source = "%node Add Binary %abstract = {\n  %nocreate Type *type = {nullptr};\n}\n%node Sub Binary\neval(Sub) { go(); }";
  assertScope(source, "Add", "entity.name.type.node.treecc");
  assertScope(source, "Binary", "entity.other.inherited-class.treecc");
  assertScope(source, "%nocreate", directive);
  assertScope(source, "type", "variable.other.member.treecc");
  assertScope(source, "nullptr", cpp);
  assertScope(source, "eval", operation);
});

test("enumerations", () => {
  const source = "%enum Kind =\n{\n  First, // }\n  Second\n}\n%node A %typedef";
  assertScope(source, "Kind", "entity.name.type.enum.treecc");
  assertScope(source, "Second", "variable.other.enummember.treecc");
  assertScope(source, "A", "entity.name.type.node.treecc");
});

test("operations", () => {
  const source = "%operation %inline int Tools::join\n  ([Expr *left], [Expr *right]) = {0}\njoin(Add, Sub),\njoin(Sub, Add) { return 1; }";
  assertScope(source, "%inline", directive);
  assertScope(source, "Tools", "entity.name.type.class.treecc");
  assertScope(source, "join", operation);
  assertScope(source, "left", "variable.parameter.treecc");
  assertScope(source, "0", cpp);
  assertScope(source, "return", cpp);
});

test("C++ ends where treecc ends it", () => {
  const source = 'run(A) { if (x) { s = "}"; } /* } */ }\n%decls %{\nstruct S { int a; };\n%}\n%node B';
  assertScope(source, "struct", cpp);
  assertScope(source, "%node", directive);
});

test("unfinished C++ stays inside its section", () => {
  const source = "%{\nstruct S { int a; }\n%}\n%node A %typedef\n%{ class B %}\n%enum E = { X }";
  assertScope(source, "struct", cpp);
  assertScope(source, "%node", directive);
  assertScope(source, "%enum", directive);
});

test("%% makes the rest of the file C++", () => {
  assertScope("%node A %typedef\n%%\nint main() { return 0; }", "main", cpp);
});

test("C++17 types", () => {
  const source = [
    "%node Call Expr = {",
    "  std::map<std::string, std::vector<ptr<Expr>>> args;",
    "  std::array<int, 1 << 3> sizes;",
    "  std::function<int(int, Expr *)> combine;",
    "  mutable int cache;",
    "}",
    "%operation std::function<int(int)> Tools::make([Expr *e], const std::map<int, int> &env, ptr<Expr> owned)",
    "make(Call) { return x; }",
    "%node Next Expr",
  ].join("\n");
  for (const name of ["args", "sizes", "combine", "cache"]) assertScope(source, name, "variable.other.member.treecc");
  for (const name of ["e", "env", "owned"]) assertScope(source, name, "variable.parameter.treecc");
  assertScope(source, "ptr", "entity.name.type.treecc");
  assertScope(source, "mutable", "storage.modifier.treecc");
  assertScope(source, "Tools", "entity.name.type.class.treecc");
  assertScope(source, "make", operation);
  assertScope(source, "return", cpp);
  assertScope(source, "Next", "entity.name.type.node.treecc");
});

test("raw strings can contain braces", () => {
  const source = 'run(A)\n{\n  return R"(\n}\n)";\n}\n%node B A';
  assertScope(source, "%node", directive);
});
