import { resolve } from "node:path";
import * as vscode from "vscode";
import type { Diagnostic } from "../linter/index.ts";
import type { Location } from "../linter/source.ts";

export const byteOrderMark = "\uFEFF";

/** Groups the problems by file, without repeating the ones found in several specifications. */
export function groupByFile(diagnostics: Diagnostic[]): Map<string, vscode.Diagnostic[]> {
  const unique = new Map(diagnostics.map((diagnostic) => [JSON.stringify(diagnostic), diagnostic]));
  const files = Map.groupBy(unique.values(), ({ location }) => resolve(location.file));
  return new Map([...files].map(([path, found]) => [path, found.map(convert)]));
}

function convert({ severity, code, message, location, related }: Diagnostic): vscode.Diagnostic {
  const level = severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
  const diagnostic = new vscode.Diagnostic(convertRange(location), message, level);
  diagnostic.source = "treecc";
  diagnostic.code = code;
  diagnostic.relatedInformation = related.map(
    (note) => new vscode.DiagnosticRelatedInformation(convertLocation(note.location), note.message),
  );
  return diagnostic;
}

function convertLocation(location: Location): vscode.Location {
  return new vscode.Location(vscode.Uri.file(resolve(location.file)), convertRange(location));
}

function convertRange({ range: { start, end } }: Location): vscode.Range {
  return new vscode.Range(start.line, start.character, end.line, end.character);
}
