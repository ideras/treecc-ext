import type { Reporter } from "./diagnostics.ts";
import type { Lexer, Token, TokenKind } from "./lexer.ts";

export interface CppDeclaration {
  type?: string;
  name?: Token;
  /** Names inside the type that could be nodes. */
  words: Token[];
  /** Whether the text ends where a template argument can be written. */
  needsTypeArgument?: boolean;
}

type DeclarationKind = "field" | "parameter" | "operation";

const closers: Partial<Record<TokenKind, TokenKind>> = { ")": "(", "}": "{", "]": "[", ">": "<" };
const copied = new Set<TokenKind>(["identifier", "cpp", "::", "*", "&"]);
const builtInWords = new Set([
  "auto", "bool", "char", "char16_t", "char32_t", "const", "double", "float", "int", "long", "short",
  "signed", "unsigned", "void", "volatile", "wchar_t",
]);
const qualifiers = new Set(["class", "const", "enum", "mutable", "struct", "typename", "volatile"]);

/** Reads a C++17 type and name, following treecc's cpp17_decl.c. */
export function parseCppDeclaration(lexer: Lexer, reporter: Reporter, kind: DeclarationKind): CppDeclaration {
  const start = lexer.token;
  if (start.kind !== "identifier" && start.kind !== "::") {
    reporter.error("syntax", lexer.locateMissing(), "type name expected");
    return { words: [] };
  }
  const scanner = new Scanner(lexer, reporter, kind);
  scanner.scan();
  const { text, words, last } = scanner;
  const name = trailingName(text);
  if (!name || !last || (kind !== "operation" && !isVariable(text, name))) {
    return { type: text || undefined, words, needsTypeArgument: scanner.needsTypeArgument };
  }
  const token: Token = { kind: "identifier", text: name, start: last.end - name.length, end: last.end };
  const rest = text.slice(0, -name.length).trimEnd();
  const { type, isValid } = kind === "operation" ? removeClassName(rest) : { type: rest, isValid: true };
  if (!isValid) reporter.error("syntax", lexer.locateFrom(start), "operation class name must be a single identifier");
  return { type: type || undefined, name: token, words: words.filter((word) => word.start !== token.start) };
}

/** Lists the words of a type that are not qualifiers such as `const`. */
export function unqualifiedWords(type: string): string[] {
  return type.split(" ").filter((word) => word !== "" && !qualifiers.has(word));
}

function trailingName(text: string): string | undefined {
  const name = text.match(/\w*$/)![0];
  return /^[A-Za-z_]/.test(name) && !builtInWords.has(name) ? name : undefined;
}

function isVariable(text: string, name: string): boolean {
  const type = text.slice(0, -name.length).trimEnd();
  return unqualifiedWords(type).length > 0 && !type.endsWith("::");
}

/** Removes `Class::` from the end of a return type. The class must be a single name. */
function removeClassName(text: string): { type: string; isValid: boolean } {
  if (!text.endsWith("::")) return { type: text, isValid: true };
  const scope = text.slice(0, -2).trimEnd();
  const className = trailingName(scope);
  if (!className) return { type: scope, isValid: false };
  const type = scope.slice(0, -className.length).trimEnd();
  return { type, isValid: !type.endsWith("::") };
}

class Scanner {
  text = "";
  words: Token[] = [];
  last?: Token;
  needsTypeArgument = false;
  private readonly lexer: Lexer;
  private readonly reporter: Reporter;
  private readonly kind: DeclarationKind;
  private brackets: Token[] = [];
  private isRejected = false;
  private isSkipping = false;
  private needsSpace = false;

  constructor(lexer: Lexer, reporter: Reporter, kind: DeclarationKind) {
    this.lexer = lexer;
    this.reporter = reporter;
    this.kind = kind;
  }

  scan(): void {
    let previousEnd = this.lexer.token.start;
    while (this.scanToken(this.lexer.token, this.lexer.token.start > previousEnd)) {
      previousEnd = this.lexer.token.end;
      this.lexer.next(this.brackets.length > 0, true);
    }
    const open = this.brackets.at(-1);
    if (!open) return;
    this.needsTypeArgument =
      this.lexer.token.kind === "eof"
      && this.brackets.some(({ kind }) => kind === "<")
      && (this.last?.kind === "<" || this.last?.kind === ",");
    this.reporter.error("syntax", this.lexer.locate(open), `'${open.kind}' is never closed`);
    this.text = "";
  }

  /** Returns false if the token is not part of the declaration. */
  private scanToken(token: Token, hasSpace: boolean): boolean {
    const { kind } = token;
    const isInside = this.brackets.length > 0;
    if (copied.has(kind)) this.copy(token, hasSpace);
    else if (kind === "<" || kind === "{") this.open(token, hasSpace);
    else if (kind === "(") return this.scanParenthesis(token, hasSpace);
    else if (kind === "[") this.scanSquareBracket(token, hasSpace);
    else if (closers[kind]) return this.close(token, hasSpace);
    else if (isInside && (kind === "," || kind === "=")) this.append(token, hasSpace);
    else return false;
    return true;
  }

  private copy(token: Token, hasSpace: boolean): void {
    if (this.kind === "field" && this.brackets.length === 0 && token.text === "mutable") {
      this.needsSpace = true;
      return;
    }
    const isScoped = this.last?.kind === "::";
    this.append(token, hasSpace);
    if (token.kind === "identifier" && !this.isSkipping && !isScoped) this.words.push(token);
  }

  private append(token: Token, hasSpace: boolean): void {
    if (this.isSkipping) return;
    const startsSuffix =
      this.brackets.length === 0 && (token.kind === "*" || token.kind === "&") && !/[*& ]$/.test(this.text);
    if (this.text && (hasSpace || this.needsSpace || startsSuffix)) this.text += " ";
    this.text += token.text;
    this.needsSpace = false;
    this.last = token;
  }

  private open(token: Token, hasSpace: boolean): void {
    this.append(token, hasSpace);
    this.brackets.push(token);
  }

  /** A closing bracket also closes the `<` inside it, which may be an operator. */
  private close(token: Token, hasSpace: boolean): boolean {
    const open = closers[token.kind]!;
    const match = this.brackets.findLastIndex(({ kind }) => kind === open || kind !== "<");
    if (match < 0 || this.brackets[match].kind !== open) {
      if (token.kind !== ">") return false;
      this.append(token, hasSpace);
      return true;
    }
    this.brackets.length = match;
    this.append(token, hasSpace);
    if (this.isSkipping && match === 0) {
      this.isSkipping = false;
      this.needsSpace = true;
    }
    return true;
  }

  private scanParenthesis(token: Token, hasSpace: boolean): boolean {
    if (this.brackets.length > 0 || /(^|\W)decltype$/.test(this.text)) this.open(token, hasSpace);
    else if (this.kind === "operation") return false;
    else this.reject(token, "function declarators are not supported; use 'std::function' instead");
    return true;
  }

  private scanSquareBracket(token: Token, hasSpace: boolean): void {
    if (this.brackets.length > 0) this.open(token, hasSpace);
    else this.reject(token, "C-style arrays are not supported; use 'std::array' instead");
  }

  /** Reports a declarator once and leaves it out of the type. */
  private reject(token: Token, message: string): void {
    if (!this.isRejected) this.reporter.error("syntax", this.lexer.locate(token), message);
    this.isRejected = true;
    this.isSkipping = true;
    this.brackets.push(token);
  }
}
