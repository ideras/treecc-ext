import type { ExtensionContext } from "vscode";
import { registerCompletion } from "./editor/completion.ts";
import { registerNavigation } from "./editor/navigation.ts";
import { Workspace } from "./editor/workspace.ts";

export async function activate(context: ExtensionContext): Promise<void> {
  const workspace = new Workspace();
  context.subscriptions.push(workspace, registerNavigation(workspace), registerCompletion(workspace));
  await workspace.load();
}
