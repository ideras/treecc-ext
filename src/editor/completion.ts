import * as vscode from "vscode";
import type { Item } from "../completion/items.ts";
import type { Workspace } from "./workspace.ts";

const itemKinds: Record<Item["kind"], vscode.CompletionItemKind> = {
  directive: vscode.CompletionItemKind.Keyword,
  option: vscode.CompletionItemKind.Property,
  value: vscode.CompletionItemKind.Value,
  node: vscode.CompletionItemKind.Class,
  enum: vscode.CompletionItemKind.Enum,
  "enum-value": vscode.CompletionItemKind.EnumMember,
  operation: vscode.CompletionItemKind.Function,
  type: vscode.CompletionItemKind.TypeParameter,
};

export function registerCompletion(workspace: Workspace): vscode.Disposable {
  return vscode.languages.registerCompletionItemProvider(
    { language: "treecc", scheme: "file" },
    {
      async provideCompletionItems(document, position, _token, { triggerCharacter }) {
        const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
        const after = document.lineAt(position).text.slice(position.character);
        const documents = await workspace.loaded;
        const suggestions = documents.suggestions(document.uri.fsPath, before, after, triggerCharacter);
        if (!suggestions) return [];
        const { items, replaced } = suggestions;
        const range = new vscode.Range(position.translate(0, -replaced.before), position.translate(0, replaced.after));
        return items.map((item) => convertItem(item, range));
      },
    },
    "%", "(", ",", "[", "<", '"', " ",
  );
}

function convertItem(item: Item, range: vscode.Range): vscode.CompletionItem {
  const completion = new vscode.CompletionItem(item.label, itemKinds[item.kind]);
  completion.range = range;
  completion.insertText = new vscode.SnippetString(item.snippet ?? item.label);
  completion.detail = item.detail;
  completion.documentation = item.documentation && new vscode.MarkdownString(item.documentation);
  completion.sortText = `${item.group}${item.label}`;
  if (item.suggestsMore) completion.command = { command: "editor.action.triggerSuggest", title: "Suggest" };
  return completion;
}
