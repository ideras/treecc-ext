import { resolve } from "node:path";
import * as vscode from "vscode";
import type { Location } from "../linter/source.ts";

export function convertLocation(location: Location): vscode.Location {
  return new vscode.Location(vscode.Uri.file(resolve(location.file)), convertRange(location));
}

export function convertRange({ range: { start, end } }: Location): vscode.Range {
  return new vscode.Range(start.line, start.character, end.line, end.character);
}
