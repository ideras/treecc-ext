import { resolve } from "node:path";
import * as vscode from "vscode";
import type { Diagnostic } from "../linter/index.ts";
import { convertLocation, convertRange } from "./locations.ts";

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
