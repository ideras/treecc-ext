import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { fixtures, listFixtures, runLinter } from "./command.ts";

suite("fixtures", { concurrency: 4 }, () => {
  for (const name of listFixtures()) {
    test(name, () => {
      const { status, output } = runLinter(name);
      const expectedPath = join(fixtures, name.replace(/\.tc$/, ".txt"));
      if (process.env.UPDATE_FIXTURES) writeFileSync(expectedPath, output);
      assert.equal(output, readFileSync(expectedPath, "utf8"));
      assert.equal(status, output.includes(": error: ") ? 1 : 0);
    });
  }
});

test("several files are checked together", () => {
  assert.equal(runLinter("included-nodes.tc", "valid.tc").status, 0);
  assert.equal(runLinter("included-error.tc", "valid.tc").status, 1);
});

test("a missing file is an error", () => {
  assert.equal(runLinter("nothing.tc").status, 1);
});

test("without files it shows the usage", () => {
  assert.equal(runLinter().status, 2);
  assert.match(runLinter("--help").output, /^Usage: treecc-lint/);
});
