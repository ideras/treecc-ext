import assert from "node:assert/strict";
import * as vscode from "vscode";

const tests: Record<string, () => Promise<void>> = {
  async "an included file is checked with its root file"() {
    await open("eval.tc");
    await waitForProblems("eval.tc", []);
  },

  async "unsaved changes update the other files"() {
    await insert("ast.tc", 3, "%node Mul Expr\n");
    await waitForProblems("eval.tc", ["0:16 node type 'Mul' is not handled in operation 'eval'"]);
    await vscode.commands.executeCommand("undo");
    await waitForProblems("eval.tc", []);
  },

  async "problems have exact positions"() {
    await insert("eval.tc", 3, "eval(Missing) {}\n");
    await waitForProblems("eval.tc", ["3:5 node type 'Missing' is not declared"]);
    await vscode.commands.executeCommand("undo");
    await waitForProblems("eval.tc", []);
  },

  async "configured files are checked together"() {
    await open("several/operations.tc");
    await waitForProblems("several/operations.tc", []);
    await insert("several/operations.tc", 2, "show(Other) {}\n");
    await waitForProblems("several/operations.tc", ["2:5 node type 'Other' is not declared"]);
  },

  async "the outline lists nodes, operations and cases"() {
    const symbols = await execute<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider", locate("eval.tc"));
    assert.deepEqual(symbols.map(({ name }) => name), ["eval", "eval(Add)", "eval(Sub)"]);
  },

  async "blocks of code can be folded"() {
    const content = [
      "%decls %{", "#include <map>", "int a;", "%}",
      "%{ ", "int b;", "%}",
      "%{ int c; %}",
      "%end %decls %{", "int d;", "%}",
      "%end %{", "int e;", "%}",
      "%node A %typedef =", "{", "\tint x;", "\tint y;", "}",
      "eval(A)", "{", "\treturn 1;", "}",
    ].join("\n");
    const { uri } = await vscode.workspace.openTextDocument({ language: "treecc", content });
    const ranges = await execute<vscode.FoldingRange[]>("vscode.executeFoldingRangeProvider", uri);
    assert.deepEqual(
      ranges.map(({ start, end }) => `${start}-${end}`),
      ["0-3", "4-6", "8-10", "11-13", "15-17", "20-21"],
    );
  },

  async "definitions and references work across files"() {
    await open("eval.tc");
    const position = new vscode.Position(1, 6);
    const definitions = await execute<vscode.Location[]>("vscode.executeDefinitionProvider", locate("eval.tc"), position);
    assert.deepEqual(definitions.map(describeLocation), ["ast.tc:2:6"]);
    const references = await execute<vscode.Location[]>("vscode.executeReferenceProvider", locate("eval.tc"), position);
    assert.deepEqual(references.map(describeLocation).sort(), ["ast.tc:2:6", "eval.tc:1:5"]);
  },

  async "hover describes a node"() {
    const [hover] = await execute<vscode.Hover[]>("vscode.executeHoverProvider", locate("eval.tc"), new vscode.Position(1, 6));
    assert.match((hover.contents[0] as vscode.MarkdownString).value, /%node Add Expr/);
  },

  async "completion suggests the nodes that an operation accepts"() {
    await insert("eval.tc", 3, "eval(");
    const { items } = await execute<vscode.CompletionList>(
      "vscode.executeCompletionItemProvider", locate("eval.tc"), new vscode.Position(3, 5), "(",
    );
    const names = items.toSorted((a, b) => (a.sortText! < b.sortText! ? -1 : 1)).map(({ label }) => label);
    assert.deepEqual(names, ["Expr", "Add", "Sub"]);
    await vscode.commands.executeCommand("undo");
  },

  async "accepting %option opens the list of options"() {
    const editor = await open("eval.tc");
    const original = editor.document.getText();
    await insert("eval.tc", 0, "\n");
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await vscode.commands.executeCommand("type", { text: "%option" });
    await acceptSuggestion(editor, "%option ");
    await acceptSuggestion(editor, "%option lang = ");
    await acceptSuggestion(editor, '%option lang = "C++"');
    await editor.edit((edit) => edit.replace(new vscode.Range(0, 0, editor.document.lineCount, 0), original));
  },

  async "a byte order mark is an error"() {
    const uri = locate("mark.tc");
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode("\uFEFF%node A\n"));
    await open("mark.tc");
    await waitForProblems("mark.tc", [
      "0:0 treecc cannot read a byte order mark: save the file as UTF-8 without BOM",
      "0:6 base node type 'A' must be declared with %typedef",
    ]);
  },
};

function locate(name: string): vscode.Uri {
  return vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0].uri, name);
}

function execute<Result>(command: string, ...args: unknown[]): Thenable<Result> {
  return vscode.commands.executeCommand<Result>(command, ...args);
}

function describeLocation({ uri, range: { start } }: vscode.Location): string {
  return `${uri.path.split("/").at(-1)}:${start.line}:${start.character}`;
}

function open(name: string): Thenable<vscode.TextEditor> {
  return vscode.window.showTextDocument(locate(name));
}

async function insert(name: string, line: number, text: string): Promise<void> {
  const editor = await open(name);
  await editor.edit((edit) => edit.insert(new vscode.Position(line, 0), text));
}

/** Accepts the first suggestion once the list opens, and checks the first line. */
async function acceptSuggestion({ document }: vscode.TextEditor, expected: string): Promise<void> {
  const before = document.lineAt(0).text;
  for (let attempt = 0; attempt < 50 && document.lineAt(0).text === before; attempt++) {
    await pause(100);
    await vscode.commands.executeCommand("acceptSelectedSuggestion");
  }
  assert.equal(document.lineAt(0).text, expected);
}

function problemsOf(name: string): string[] {
  return vscode.languages
    .getDiagnostics(locate(name))
    .map(({ range: { start }, message }) => `${start.line}:${start.character} ${message}`);
}

async function waitForProblems(name: string, expected: string[]): Promise<void> {
  await pause(600);
  for (let attempt = 0; attempt < 50 && problemsOf(name).join() !== expected.join(); attempt++) await pause(100);
  assert.deepEqual(problemsOf(name), expected);
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}

export async function run(): Promise<void> {
  for (const [name, test] of Object.entries(tests)) {
    await test();
    console.log(`passed: ${name}`);
  }
}
