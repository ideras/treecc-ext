import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as vscode from "vscode";
import { convertDiagnostic } from "./diagnostics.ts";
import { Documents } from "./documents.ts";

const byteOrderMark = "\uFEFF";
const typingPause = 300;

/** Tells `Documents` what changes in VS Code, and keeps the diagnostics of the open files, and of the files checked with them, up to date. */
export class Workspace implements vscode.Disposable {
  /** Resolves when the files of the workspace are known. */
  readonly loaded: Promise<Documents>;
  private readonly documents = new Documents({ read: readFile, configuredSpecifications });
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
      this.watcher.onDidDelete((uri) => this.reload(uri)),
      vscode.workspace.onDidOpenTextDocument((document) => this.documentChanged(document, 0)),
      vscode.workspace.onDidCloseTextDocument((document) => this.documentChanged(document, 0)),
      vscode.workspace.onDidChangeTextDocument(({ document }) => this.documentChanged(document, typingPause)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.load()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("treecc")) this.schedule(0);
      }),
    ];
    this.loaded = this.load();
  }

  dispose(): void {
    clearTimeout(this.timer);
    vscode.Disposable.from(...this.subscriptions).dispose();
  }

  private async load(): Promise<Documents> {
    for (const { fsPath } of await vscode.workspace.findFiles("**/*.tc")) this.documents.refresh(fsPath);
    this.schedule(0);
    return this.documents;
  }

  private reload({ fsPath }: vscode.Uri): void {
    this.documents.refresh(fsPath);
    this.schedule(0);
  }

  private documentChanged(document: vscode.TextDocument, delay: number): void {
    if (!isTreecc(document)) return;
    this.documents.refresh(document.uri.fsPath);
    this.schedule(delay);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), delay);
  }

  private check(): void {
    const open = vscode.workspace.textDocuments.filter(isTreecc).map(({ uri }) => uri.fsPath);
    const problems = this.documents.problems(open);
    this.collection.clear();
    for (const [path, diagnostics] of problems) this.collection.set(vscode.Uri.file(path), diagnostics.map(convertDiagnostic));
  }
}

function isTreecc({ languageId, uri }: vscode.TextDocument): boolean {
  return languageId === "treecc" && uri.scheme === "file";
}

function configuredSpecifications(path: string): string[][] {
  const uri = vscode.Uri.file(path);
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) return [];
  const specifications = vscode.workspace.getConfiguration("treecc", uri).get<string[][]>("specifications", []);
  return specifications.map((files) => files.map((file) => resolve(folder.uri.fsPath, file)));
}

/** Reads the text in the editor if the file is open, and the file on disk otherwise. */
function readFile(path: string): string | undefined {
  const document = vscode.workspace.textDocuments.find((open) => open.uri.scheme === "file" && open.uri.fsPath === path);
  if (document) return document.encoding === "utf8bom" ? byteOrderMark + document.getText() : document.getText();
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}
