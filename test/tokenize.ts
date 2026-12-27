import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import oniguruma from "vscode-oniguruma";
import textmate from "vscode-textmate";

const require = createRequire(import.meta.url);
const grammarPaths: Record<string, string> = {
  "source.treecc": fileURLToPath(new URL("../syntaxes/treecc.tmLanguage.json", import.meta.url)),
  "source.cpp": require.resolve("tm-grammars/grammars/cpp.json"),
};

const wasm = readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"));
await oniguruma.loadWASM(wasm);

const registry = new textmate.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
    createOnigString: (text) => new oniguruma.OnigString(text),
  }),
  loadGrammar: async (scope) => {
    const path = grammarPaths[scope];
    return path ? textmate.parseRawGrammar(readFileSync(path, "utf8"), path) : null;
  },
});
const grammar = (await registry.loadGrammar("source.treecc"))!;

export interface Token {
  text: string;
  scopes: string[];
}

export function tokenize(source: string): Token[] {
  let state = textmate.INITIAL;
  return source.split(/\r?\n/).flatMap((line) => {
    const result = grammar.tokenizeLine(line, state);
    state = result.ruleStack;
    return result.tokens.map((token) => ({
      text: line.slice(token.startIndex, token.endIndex),
      scopes: token.scopes,
    }));
  });
}
