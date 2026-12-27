import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const root = fileURLToPath(new URL("../..", import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "treecc-"));
const workspace = join(temporary, "workspace");
cpSync(join(root, "test/workspace"), workspace, { recursive: true });

try {
  await runTests({
    vscodeExecutablePath: process.env.VSCODE,
    version: process.env.VSCODE_VERSION,
    extensionDevelopmentPath: root,
    extensionTestsPath: join(root, "dist/suite.cjs"),
    launchArgs: [workspace, ...(process.env.VSCODE_ARGS?.split(" ") ?? []), "--disable-extensions", "--disable-workspace-trust", `--user-data-dir=${join(temporary, "user")}`],
  });
} finally {
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
}
