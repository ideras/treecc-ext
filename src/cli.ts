import { readFileSync } from "node:fs";
import packageJson from "../package.json" with { type: "json" };
import { isValid, lint, type Diagnostic } from "./linter/index.ts";
import type { Location } from "./linter/source.ts";

const usage = `Usage: treecc-lint FILE...

Checks Treecc files. Several files are checked together, as treecc does.
Exits with 1 if there are errors, and 0 otherwise.

  --help     Show this message
  --version  Show the version`;

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function place({ file, range: { start } }: Location): string {
  return `${file}:${start.line + 1}:${start.character + 1}`;
}

function format({ severity, message, location, related }: Diagnostic): string {
  const lines = message.split("\n").map((line) => `${place(location)}: ${severity}: ${line}`);
  const notes = related.map((note) => `${place(note.location)}: note: ${note.message}`);
  return [...lines, ...notes].join("\n");
}

function run(args: string[]): number {
  if (args.includes("--help")) {
    console.log(usage);
    return 0;
  }
  if (args.includes("--version")) {
    console.log(packageJson.version);
    return 0;
  }
  if (args.length === 0 || args.some((arg) => arg.startsWith("-"))) {
    console.error(usage);
    return 2;
  }
  const diagnostics = lint(args, readFile);
  for (const diagnostic of diagnostics) console.log(format(diagnostic));
  return isValid(diagnostics) ? 0 : 1;
}

process.exitCode = run(process.argv.slice(2));
