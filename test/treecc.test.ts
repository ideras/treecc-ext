import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, suite, test } from "node:test";
import { analyze } from "../src/linter/index.ts";
import { fixtures, listFixtures } from "./command.ts";

const treecc = process.env.TREECC ?? "treecc";
const treeccSource = process.env.TREECC_SOURCE;
const isInstalled = process.env.REQUIRE_TREECC !== undefined || !spawnSync(treecc, ["--version"]).error;
const mutationsPerFile = Number(process.env.MUTATIONS ?? 20);

// Treecc crashes on an include cycle, and accepts or hangs on an inheritance cycle.
const knownDifferences = ["include-cycle.tc", "inheritance-cycle.tc"];
// Treecc stops at these errors, while the linter continues.
const aborts = /^(raw string delimiter|C\+\+ literal) is too long$/;
const notes = /^(previous declaration|operation declared|first definition) here$/;

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function normalize(messages: string[]): string[] {
  const names = messages
    .filter((message) => message !== "" && !notes.test(message))
    .map((message) => message.replaceAll("`", "'"))
    .map((message) => (/^invalid '.*' character|byte order mark/.test(message) ? "invalid character" : message));
  return [...new Set(names)].sort();
}

function treeccErrors(path: string): string[] | "crash" {
  const { stderr, signal, status } = spawnSync(treecc, ["-n", path], { encoding: "latin1", timeout: 5000 });
  if (signal || status === null) return "crash";
  return normalize(stderr.split("\n").map((line) => line.replace(/^.*?:\d+: /, "")));
}

function linterErrors(path: string): string[] {
  const errors = analyze([path], readFile).filter(({ severity }) => severity === "error");
  return normalize(errors.map(({ message }) => message));
}

function assertSame(path: string, context?: string): void {
  const errors = linterErrors(path);
  if (errors.some((message) => message.endsWith("inherits from itself"))) return;
  const expected = treeccErrors(path);
  if (expected === "crash") assert.notEqual(errors.length, 0, context);
  else if (expected.some((message) => aborts.test(message))) assert.ok(errors.some((message) => aborts.test(message)), context);
  else assert.deepEqual(errors, expected, context);
}

function listSourceFiles(): string[] {
  if (!treeccSource) return [];
  return ["examples", "tests", "tests/cpp17", "tests/input_files"].flatMap((folder) =>
    readdirSync(join(treeccSource, folder))
      .filter((name) => /\.(tc|tst)$/.test(name))
      .map((name) => join(treeccSource, folder, name)),
  );
}

function createRandom(seed: number): (limit: number) => number {
  return (limit) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return Math.floor((seed / 2 ** 31) * limit);
  };
}

function mutate(text: string, random: (limit: number) => number): string {
  const tokens = text.match(/\w+|\s+|%\w+|[^\w\s]/g) ?? [];
  const at = random(tokens.length);
  const other = tokens[random(tokens.length)];
  const edits = [[], [tokens[at], tokens[at]], [other], [tokens[at], other]];
  return tokens.toSpliced(at, 1, ...edits[random(edits.length)]).join("");
}

suite("same errors as treecc", { skip: !isInstalled && "treecc is not installed" }, () => {
  const directory = mkdtempSync(join(tmpdir(), "treecc-lint-"));
  after(() => rmSync(directory, { recursive: true }));

  const own = listFixtures().filter((name) => !knownDifferences.includes(name)).map((name) => join(fixtures, name));
  const files = [...own, ...listSourceFiles()];
  for (const path of files) test(path, () => assertSame(path));

  test("randomly edited files", () => {
    const random = createRandom(Number(process.env.SEED ?? 1));
    const path = join(directory, "edited.tc");
    for (const original of files) {
      const text = readFileSync(original, "latin1");
      for (let count = 0; count < mutationsPerFile; count++) {
        const edited = mutate(text, random);
        if (edited.includes("%include")) continue;
        writeFileSync(path, edited, "latin1");
        assertSame(path, `after editing ${original}:\n${edited.slice(0, 3000)}`);
      }
    }
  });
});
