import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { IncludeGraph } from "../src/editor/specifications.ts";

function createGraph(files: Record<string, string>): IncludeGraph {
  const graph = new IncludeGraph();
  for (const [name, text] of Object.entries(files)) graph.update(resolve(name), text);
  return graph;
}

function assertSpecifications(graph: IncludeGraph, name: string, expected: string[][], configured: string[][] = []): void {
  const paths = (groups: string[][]) => groups.map((group) => group.map((file) => resolve(file)));
  assert.deepEqual(graph.specificationsOf(resolve(name), paths(configured)), paths(expected));
}

test("a file alone is its own specification", () => {
  assertSpecifications(createGraph({ "a.tc": "" }), "a.tc", [["a.tc"]]);
});

test("an included file is checked from its root files", () => {
  const graph = createGraph({
    "a.tc": '%include "lib/b.tc"',
    "other.tc": '%include %readonly "lib/c.tc"',
    "lib/b.tc": '%include "c.tc"',
    "lib/c.tc": "",
  });
  assertSpecifications(graph, "lib/c.tc", [["other.tc"], ["a.tc"]]);
});

test("includes inside comments and C++ do not count", () => {
  const graph = createGraph({ "a.tc": '// %include "b.tc"\n%{ %include "b.tc" %}', "b.tc": "" });
  assertSpecifications(graph, "b.tc", [["b.tc"]]);
});

test("an absolute path is joined to the folder, as treecc does", () => {
  const graph = createGraph({ "a.tc": `%include "${resolve("b.tc")}"`, "b.tc": "" });
  assertSpecifications(graph, "b.tc", [["b.tc"]]);
});

test("an include cycle is checked from the file itself", () => {
  const graph = createGraph({ "a.tc": '%include "b.tc"', "b.tc": '%include "a.tc"' });
  assertSpecifications(graph, "b.tc", [["b.tc"]]);
});

test("configured specifications come first", () => {
  const graph = createGraph({ "a.tc": '%include "c.tc"', "b.tc": "", "c.tc": "" });
  assertSpecifications(graph, "c.tc", [["b.tc", "a.tc"]], [["b.tc", "a.tc"], ["d.tc"]]);
});
