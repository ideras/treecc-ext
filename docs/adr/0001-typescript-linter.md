# A second parser, written in TypeScript

The linter reimplements treecc's parser and checks in TypeScript instead of running treecc. Treecc reports only lines, reads only saved files, accepts ambiguous cases silently and would need a binary for each system, while the editor features need a parser with exact positions anyway. The risk is that the two drift apart, so tests compare the linter with the real treecc on its examples, its own test inputs and a set of invalid files.
