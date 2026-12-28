import * as vscode from "vscode";
import type { Diagnostic } from "../linter/index.ts";
import { convertLocation, convertRange } from "./locations.ts";

export function convertDiagnostic({ severity, code, message, location, related }: Diagnostic): vscode.Diagnostic {
  const level = severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
  const diagnostic = new vscode.Diagnostic(convertRange(location), message, level);
  diagnostic.source = "treecc";
  diagnostic.code = code;
  diagnostic.relatedInformation = related.map(
    (note) => new vscode.DiagnosticRelatedInformation(convertLocation(note.location), note.message),
  );
  return diagnostic;
}
