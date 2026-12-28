import * as vscode from "vscode";
import type { OutlineItem } from "../linter/model.ts";
import { convertLocation, convertRange } from "./locations.ts";
import type { Workspace } from "./workspace.ts";

const symbolKinds: Record<OutlineItem["kind"], vscode.SymbolKind> = {
  node: vscode.SymbolKind.Class,
  enum: vscode.SymbolKind.Enum,
  value: vscode.SymbolKind.EnumMember,
  field: vscode.SymbolKind.Field,
  operation: vscode.SymbolKind.Function,
  case: vscode.SymbolKind.Method,
};

export function registerNavigation(workspace: Workspace): vscode.Disposable {
  const selector = { language: "treecc", scheme: "file" };
  return vscode.Disposable.from(
    vscode.languages.registerDocumentSymbolProvider(selector, {
      provideDocumentSymbols: async ({ uri }) => (await workspace.loaded).outline(uri.fsPath).map(convertItem),
    }),
    vscode.languages.registerDefinitionProvider(selector, {
      provideDefinition: async ({ uri }, position) =>
        (await workspace.loaded).definitions(uri.fsPath, position).map(convertLocation),
    }),
    vscode.languages.registerReferenceProvider(selector, {
      provideReferences: async ({ uri }, position, { includeDeclaration }) =>
        (await workspace.loaded).references(uri.fsPath, position, includeDeclaration).map(convertLocation),
    }),
    vscode.languages.registerHoverProvider(selector, {
      async provideHover({ uri }, position) {
        const hover = (await workspace.loaded).hover(uri.fsPath, position);
        return hover && new vscode.Hover(new vscode.MarkdownString(hover.text), convertRange(hover.location));
      },
    }),
  );
}

function convertItem({ kind, name, detail, location, fullLocation, children }: OutlineItem): vscode.DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(name, detail, symbolKinds[kind], convertRange(fullLocation), convertRange(location));
  symbol.children = children.map(convertItem);
  return symbol;
}
