import * as vscode from "vscode";
import { describe } from "../linter/describe.ts";
import { parse } from "../linter/index.ts";
import type { OutlineItem, Reference, Specification } from "../linter/model.ts";
import { definitionOf, referenceAt, referencesTo } from "../linter/navigation.ts";
import type { Location } from "../linter/source.ts";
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

interface Match {
  spec: Specification;
  reference: Reference;
}

export function registerNavigation(workspace: Workspace): vscode.Disposable {
  const selector = { language: "treecc", scheme: "file" };
  const findMatches = (document: vscode.TextDocument, position: vscode.Position): Match[] =>
    workspace.parse(document).flatMap((spec) => {
      const reference = referenceAt(spec, document.uri.fsPath, position);
      return reference ? [{ spec, reference }] : [];
    });

  return vscode.Disposable.from(
    vscode.languages.registerDocumentSymbolProvider(selector, { provideDocumentSymbols: createOutline }),
    vscode.languages.registerDefinitionProvider(selector, {
      provideDefinition: (document, position) =>
        convertLocations(findMatches(document, position).map(({ spec, reference }) => definitionOf(spec, reference))),
    }),
    vscode.languages.registerReferenceProvider(selector, {
      provideReferences: (document, position, { includeDeclaration }) =>
        convertLocations(
          findMatches(document, position)
            .flatMap(({ spec, reference }) => referencesTo(spec, reference))
            .filter(({ isDeclaration }) => includeDeclaration || !isDeclaration)
            .map(({ location }) => location),
        ),
    }),
    vscode.languages.registerHoverProvider(selector, {
      provideHover: (document, position) => createHover(findMatches(document, position)),
    }),
  );
}

function createHover([match]: Match[]): vscode.Hover | undefined {
  const description = match && describe(match.spec, match.reference);
  if (!description) return undefined;
  return new vscode.Hover(new vscode.MarkdownString(description), convertRange(match.reference.location));
}

function createOutline(document: vscode.TextDocument): vscode.DocumentSymbol[] {
  const { fsPath } = document.uri;
  const { outline } = parse([fsPath], (path) => (path === fsPath ? document.getText() : undefined));
  return outline.map(convertItem);
}

function convertItem({ kind, name, detail, location, fullLocation, children }: OutlineItem): vscode.DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(name, detail, symbolKinds[kind], convertRange(fullLocation), convertRange(location));
  symbol.children = children.map(convertItem);
  return symbol;
}

function convertLocations(locations: (Location | undefined)[]): vscode.Location[] {
  const unique = new Map(locations.filter((location) => location !== undefined).map((location) => [JSON.stringify(location), location]));
  return [...unique.values()].map(convertLocation);
}
