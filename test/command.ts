import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const fixtures = fileURLToPath(new URL("fixtures/", import.meta.url));
const script = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const command = process.env.TREECC_LINT ? [process.env.TREECC_LINT] : [process.execPath, script];

export function listFixtures(): string[] {
  return readdirSync(fixtures).filter((name) => name.endsWith(".tc"));
}

export function runLinter(...args: string[]): { status: number | null; output: string } {
  const { status, stdout, error } = spawnSync(command[0], [...command.slice(1), ...args], { cwd: fixtures, encoding: "utf8" });
  if (error) throw error;
  return { status, output: stdout.replaceAll("\r\n", "\n") };
}
