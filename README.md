# Treecc tools

Support for [Treecc](https://github.com/ideras/treecc) `.tc` files that generate C++, including C++17.

- **VS Code extension:** syntax highlighting, including the embedded C++, completion, errors and warnings as you type, and navigation between nodes and operations.
- **`treecc-lint`:** a command line tool that checks `.tc` files and shows the exact position of each problem.

## Install

You need VS Code 1.101 or later. You don't need treecc to see the errors.

1. Download the `.vsix` file from the [latest release](https://github.com/ideras/treecc-ext/releases/latest).
2. In VS Code, open the Extensions view, choose **Install from VSIX...** in its `...` menu and select the file.

Or run `code --install-extension` followed by the name of the file.

### Command line tool

The extension doesn't need `treecc-lint`. To use it in a terminal, download the file for your system from the same page and extract it:

| System | File |
|---|---|
| Linux | `treecc-lint-linux-x64.tar.gz` |
| Windows | `treecc-lint-windows-x64.zip` |
| macOS, Apple silicon | `treecc-lint-macos-arm64.tar.gz` |
| macOS, Intel | `treecc-lint-macos-x64.tar.gz` |

Put `treecc-lint` in a folder of your `PATH`. If macOS blocks it, run `xattr -d com.apple.quarantine treecc-lint` once.

## Use

Open a `.tc` file. Suggestions appear as you type, or when you press `Ctrl+Space`:

- `%` at the start of a line: directives and templates, such as `%node` or `%operation-virtual`
- After `%option`: option names, and the values for `lang` and `ownership`
- After the name in `%node`: the nodes it can inherit from
- In fields and parameters: node and enumeration types. In C++17, nodes appear as `ptr<expression>` and `expression *`, and by name inside `<` `>`
- Inside `eval(`: the nodes that `eval` accepts, with the missing ones first

Errors and warnings appear in the editor and in the Problems view, without saving the file.

To fold a block, such as `%{` ... `%}` or the body of a case, use the arrow next to its first line.

For nodes, enumerations and operations you can also use:

- **Outline view** or `Ctrl+Shift+O`: list everything in the file
- `F12`: go to the definition
- `Shift+F12`: find all references
- Mouse over a name: see its fields, including inherited ones, or its cases

These work across files, but not on names inside C++ code.

### Specifications split across several files

Open the folder that contains all the files. A file named in an `%include` is checked together with the file that includes it.

If your project passes several files to treecc instead, list them in `.vscode/settings.json`, in the same order:

```json
{
  "treecc.specifications": [["nodes.tc", "operations.tc"]]
}
```

Each inner list is one specification. Paths are relative to the folder open in VS Code.

### C++17

Select the language at the start of the file, before the first node, enumeration or operation:

```
%option lang = "C++17"
```

The language decides which types and options are valid. If it is only selected on the command line, with `-O lang=C++17`, the extension and `treecc-lint` don't know about it and report errors.

## Check files from the command line

```sh
treecc-lint ast.tc
```

```
ast.tc:9:17: error: node type 'Sub' is not handled in operation 'eval'
```

Files named in `%include` are checked too. If your project passes several files to treecc, pass the same files in the same order.

The exit code is 1 if there are errors and 0 otherwise. Errors match the ones treecc reports. Warnings point out things treecc accepts silently, such as ambiguous cases, repeated cases in multiple dispatch, and cases that never run.

## Develop

You need Node.js 24 or later. Building `treecc-lint` also needs [Bun](https://bun.com) 1.5.

```sh
npm install
npm test
npm run typecheck
npm run package
npm run build:cli
node src/cli.ts ast.tc
```

`npm run package` creates the `.vsix` file. `npm run build:cli` creates `dist/treecc-lint` for the system you are on. The last line runs the linter without building it.

### Trying the extension

`npm run build` followed by `code --extensionDevelopmentPath="$PWD"` opens a VS Code window with your changes.

`npm run test:vscode` downloads VS Code and tests the extension in it. Set `VSCODE` to the path of an installed VS Code executable to use that one instead.

### Comparing with treecc

The linter has its own parser, so the tests compare its errors with the real treecc if it is installed. It must be a version that supports C++17. These variables change what they compare:

| Variable | Meaning |
|---|---|
| `TREECC` | treecc executable (default: `treecc`) |
| `TREECC_SOURCE` | treecc source folder, to include its examples and tests |
| `MUTATIONS` | random edits to try on each file (default: 20) |
| `SEED` | a different set of random edits |

There are two deliberate differences: files that include themselves and nodes that inherit from themselves are errors here, while treecc crashes, hangs or accepts them.

After changing a message, run `UPDATE_FIXTURES=1 npm test` and review the changes in `test/fixtures`.

### Publishing a release

1. In a pull request, run `npm version 1.1.0 --no-git-tag-version` with the new version, and merge it.
2. Tag `main` with the same version:

   ```sh
   git switch main && git pull
   git tag v1.1.0
   git push origin v1.1.0
   ```

GitHub runs all the checks and then publishes the `.vsix` and `treecc-lint` for each system. If a check fails because no macOS machine was available, choose **Re-run failed jobs** on the run's page.

## License

GPL-2.0-or-later, the same terms as Treecc.
