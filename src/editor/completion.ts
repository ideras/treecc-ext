import { resolve } from "node:path";
import * as vscode from "vscode";
import { contextAfter, type Context } from "../completion/context.ts";
import { itemsFor, type Item } from "../completion/items.ts";
import type { Case } from "../linter/model.ts";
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
      provideCompletionItems(document, position, _token, { triggerCharacter }) {
        const text = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
        const typed = text.match(/(?<![\w%])%?\w*$/)?.[0] ?? "";
        const [spec] = workspace.parse(document);
        const context = contextAfter(text.slice(0, text.length - typed.length), spec.language === "C++17");
        if (context.kind === "none" || (context.kind === "declaration" && triggerCharacter === " ")) return [];
        const range = findRange(document, position, typed, context);
        return itemsFor(context, spec, isCurrentCase(document, context)).map((item) => convertItem(item, range));
      },
    },
    "%", "(", ",", "[", "<", '"', " ",
  );
}

function findRange(document: vscode.TextDocument, position: vscode.Position, typed: string, context: Context): vscode.Range {
  const { text } = document.lineAt(position);
  const before = text.slice(0, position.character);
  const isInString = context.kind === "option-value" && context.isQuoted;
  const start = isInString ? before.lastIndexOf('"') + 1 : position.character - typed.length;
  const rest = text.slice(position.character).match(isInString ? /^[^"]*/ : /^\w*/)![0];
  return new vscode.Range(position.line, start, position.line, position.character + rest.length);
}

function isCurrentCase(document: vscode.TextDocument, context: Context): (candidate: Case) => boolean {
  if (context.kind !== "trigger") return () => false;
  const start = document.positionAt(context.start);
  return ({ location: { file, range } }) =>
    resolve(file) === document.uri.fsPath && start.isEqual(new vscode.Position(range.start.line, range.start.character));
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
