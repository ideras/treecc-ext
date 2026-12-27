import { Reporter } from "../linter/diagnostics.ts";
import { Lexer, type Token, type TokenKind } from "../linter/lexer.ts";
import { SourceFile } from "../linter/source.ts";

export type Context =
  | { kind: "none" | "declaration" | "field" | "parameter" | "option" | "literal" | "operation-name" }
  | { kind: "type" | "node-flag"; used: TokenKind[] }
  | { kind: "parent"; node: string }
  | { kind: "language"; isQuoted: boolean }
  | { kind: "trigger"; operation: string; previous: string[]; start: number };

const none: Context = { kind: "none" };
const declaration: Context = { kind: "declaration" };
const literalFlags = new Set<TokenKind>(["%both", "%decls", "%end"]);
const operationStarts = new Set<TokenKind>(["%operation", "%virtual", "%inline", "%split"]);
const directives = new Set<TokenKind>([
  "%node", "%enum", "%operation", "%option", "%include", "%header", "%output", "%outdir", "%common",
  ...literalFlags,
]);

/** Finds what can be written after some text, which must not include the word being typed. */
export function contextAfter(text: string): Context {
  const reporter = new Reporter();
  const { tokens, end } = readDeclaration(text, reporter);
  const last = tokens.at(-1);
  const line = text.slice(text.lastIndexOf("\n") + 1);
  if (last?.kind === "rest") return none;
  if (reporter.diagnostics.some(({ message }) => message.startsWith("end of file inside"))) {
    return last?.kind === "string" && isLanguage(tokens.slice(0, -1)) ? { kind: "language", isQuoted: true } : none;
  }
  if (text.slice(Math.max(end, text.length - line.length)).includes("//")) return none;
  return contextOf(tokens, line.trim() === "");
}

/** Reads the tokens of the declaration that is unfinished at the end of the text. */
function readDeclaration(text: string, reporter: Reporter): { tokens: Token[]; end: number } {
  const lexer = new Lexer(new SourceFile("", text), reporter);
  let tokens: Token[] = [];
  let end = 0;
  for (;;) {
    const token = lexer.next(startsBody(tokens));
    if (token.kind === "eof") return { tokens, end };
    end = token.end;
    if (startsDeclaration(tokens, token)) tokens = [];
    tokens.push(token);
    if (endsDeclaration(tokens, token) && end < text.length) tokens = [];
  }
}

function startsBody(tokens: Token[]): boolean {
  const isDeclared = tokens[0]?.kind === "%node" || tokens[0]?.kind === "%enum";
  return isDeclared && tokens.at(-1)!.kind === "=" && !has(tokens, "{");
}

function startsDeclaration(tokens: Token[], { kind }: Token): boolean {
  const first = tokens[0]?.kind;
  if (directives.has(kind)) return !(literalFlags.has(kind) && first && literalFlags.has(first));
  if (first === "%operation") return tokens.at(-1)!.kind === ")" && kind !== "=";
  if (kind !== "identifier" || has(tokens, "{")) return false;
  if (first === "%node") return count(tokens, "identifier") === 2 || has(tokens, "%abstract") || has(tokens, "%typedef");
  return first === "%option" && tokens.length > 1 && tokens.at(-1)!.kind !== "=";
}

function endsDeclaration(tokens: Token[], { kind }: Token): boolean {
  const first = tokens[0].kind;
  if (kind === "}" || kind === "section" || first === "%common" || first === ";") return true;
  if (kind === "string") return first === "%include" || first === "%header" || first === "%output" || first === "%outdir";
  return kind === "code" && !has(tokens, "{");
}

function contextOf(tokens: Token[], isNewLine: boolean): Context {
  const last = tokens.at(-1)?.kind;
  switch (tokens[0]?.kind) {
    case undefined: return declaration;
    case "%node": return nodeContext(tokens, isNewLine);
    case "%operation": return operationContext(tokens, isNewLine);
    case "%option":
      if (tokens.length === 1) return { kind: "option" };
      if (isLanguage(tokens)) return { kind: "language", isQuoted: false };
      return isNewLine && last !== "=" ? declaration : none;
    case "%both":
    case "%decls":
    case "%end": return { kind: "literal" };
    case "identifier": return caseContext(tokens);
    default: return none;
  }
}

function nodeContext(tokens: Token[], isNewLine: boolean): Context {
  const last = tokens.at(-1)!.kind;
  if (has(tokens, "{")) {
    if (last === "%nocreate") return { kind: "type", used: ["%virtual", "%inline", "%split"] };
    return last === "{" || last === ";" ? { kind: "field" } : none;
  }
  if (tokens.length === 1 || last === "=") return none;
  if (isNewLine) return declaration;
  if (tokens.length === 2) return { kind: "parent", node: tokens[1].text };
  return { kind: "node-flag", used: tokens.map(({ kind }) => kind) };
}

function operationContext(tokens: Token[], isNewLine: boolean): Context {
  const last = tokens.at(-1)!.kind;
  if (last === ")") return isNewLine ? declaration : none;
  if (has(tokens, "(")) return last === "(" || last === "," || last === "[" ? { kind: "parameter" } : none;
  return operationStarts.has(last) ? { kind: "type", used: tokens.map(({ kind }) => kind) } : none;
}

function caseContext(tokens: Token[]): Context {
  const open = tokens.findLastIndex(({ kind }) => kind === "(");
  const last = tokens.at(-1)!.kind;
  if (last === "," && tokens.at(-2)?.kind === ")") return { kind: "operation-name" };
  if (open < 1 || (last !== "(" && last !== ",")) return none;
  const { text: operation, start } = tokens[open - 1];
  const previous = tokens.slice(open).filter(({ kind }) => kind === "identifier").map(({ text }) => text);
  return { kind: "trigger", operation, previous, start };
}

function isLanguage(tokens: Token[]): boolean {
  return tokens[0]?.kind === "%option" && tokens[1]?.text === "lang" && tokens.length === 3 && tokens[2].kind === "=";
}

function has(tokens: Token[], kind: TokenKind): boolean {
  return tokens.some((token) => token.kind === kind);
}

function count(tokens: Token[], kind: TokenKind): number {
  return tokens.filter((token) => token.kind === kind).length;
}
