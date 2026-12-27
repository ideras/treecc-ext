# Treecc for VS Code

Support for [Treecc](https://github.com/ideras/treecc) `.tc` files that generate C++.

It has syntax highlighting, including the embedded C++, and snippets for the `%` directives.

## Install

1. Download the `.vsix` file.
2. In VS Code, open the Extensions view, choose **Install from VSIX...** in its `...` menu and select the file.

Or run `code --install-extension treecc-0.1.0.vsix`.

## Use

Open a `.tc` file. Type `%` to see the snippets, for example `%node` or `%operation`. If no list appears, press `Ctrl+Space`.

## Develop

You need Node.js 24 or later.

```sh
npm install
npm test
npm run typecheck
npm run package
```

`npm run package` creates the `.vsix` file.

## License

GPL-2.0-or-later, the same terms as Treecc.
