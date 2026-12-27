import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as vscode from "vscode";
import { lint, parse } from "../linter/index.ts";
import type { Specification } from "../linter/model.ts";
import { byteOrderMark, groupByFile } from "./diagnostics.ts";
import { IncludeGraph } from "./specifications.ts";

const typingPause = 300;

/** Keeps the diagnostics of the open files, and of the files checked with them, up to date. */
export class Workspace implements vscode.Disposable {
  private readonly graph = new IncludeGraph();
  private readonly collection = vscode.languages.createDiagnosticCollection("treecc");
  private readonly watcher = vscode.workspace.createFileSystemWatcher("**/*.tc");
  private readonly subscriptions: vscode.Disposable[];
  private timer?: NodeJS.Timeout;

  constructor() {
    this.subscriptions = [
      this.collection,
      this.watcher,
      this.watcher.onDidCreate((uri) => this.reload(uri)),
      this.watcher.onDidChange((uri) => this.reload(uri)),
      this.watcher.onDidDelete((uri) => this.remove(uri)),
      vscode.workspace.onDidOpenTextDocument((document) => this.documentChanged(document, 0)),
      vscode.workspace.onDidCloseTextDocument((document) => this.documentChanged(document, 0)),
      vscode.workspace.onDidChangeTextDocument(({ document }) => this.documentChanged(document, typingPause)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.load()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("treecc")) this.schedule(0);
      }),
    ];
  }

  async load(): Promise<void> {
    for (const { fsPath } of await vscode.workspace.findFiles("**/*.tc")) this.readIncludes(fsPath);
    this.schedule(0);
  }

  /** Reads the specifications that a document belongs to, with its unsaved changes. */
  parse(document: vscode.TextDocument): Specification[] {
    return this.specificationsOf(document).map((roots) => parse(roots, readFile));
  }

  dispose(): void {
    clearTimeout(this.timer);
    vscode.Disposable.from(...this.subscriptions).dispose();
  }

  private specificationsOf({ uri }: vscode.TextDocument): string[][] {
    return this.graph.specificationsOf(uri.fsPath, configuredSpecifications(uri));
  }

  private reload({ fsPath }: vscode.Uri): void {
    this.readIncludes(fsPath);
    this.schedule(0);
  }

  private remove({ fsPath }: vscode.Uri): void {
    this.graph.remove(fsPath);
    this.schedule(0);
  }

  private documentChanged(document: vscode.TextDocument, delay: number): void {
    if (!isTreecc(document)) return;
    this.readIncludes(document.uri.fsPath);
    this.schedule(delay);
  }

  private readIncludes(path: string): void {
    const text = readFile(path);
    if (text === undefined) this.graph.remove(path);
    else this.graph.update(path, text);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), delay);
  }

  private check(): void {
    const specifications = vscode.workspace.textDocuments.filter(isTreecc).flatMap((document) => this.specificationsOf(document));
    const unique = new Map(specifications.map((roots) => [roots.join("\n"), roots]));
    const files = groupByFile([...unique.values()].flatMap((roots) => lint(roots, readFile)));
    this.collection.clear();
    for (const [path, diagnostics] of files) this.collection.set(vscode.Uri.file(path), diagnostics);
  }
}

function isTreecc({ languageId, uri }: vscode.TextDocument): boolean {
  return languageId === "treecc" && uri.scheme === "file";
}

function configuredSpecifications(uri: vscode.Uri): string[][] {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) return [];
  const specifications = vscode.workspace.getConfiguration("treecc", uri).get<string[][]>("specifications", []);
  return specifications.map((files) => files.map((file) => resolve(folder.uri.fsPath, file)));
}

/** Reads the text in the editor if the file is open, and the file on disk otherwise. */
function readFile(path: string): string | undefined {
  const document = vscode.workspace.textDocuments.find((open) => open.uri.scheme === "file" && open.uri.fsPath === resolve(path));
  if (document) return document.encoding === "utf8bom" ? byteOrderMark + document.getText() : document.getText();
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}
