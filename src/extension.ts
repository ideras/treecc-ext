import type { ExtensionContext } from "vscode";
import { Workspace } from "./editor/workspace.ts";

export async function activate(context: ExtensionContext): Promise<void> {
  const workspace = new Workspace();
  context.subscriptions.push(workspace);
  await workspace.load();
}
