import type { Reporter } from "./diagnostics.ts";
import type { Location, SourceFile } from "./source.ts";

export const keywords = [
  "%abstract", "%both", "%common", "%decls", "%end", "%enum", "%header", "%include", "%inline",
  "%nocreate", "%node", "%operation", "%option", "%outdir", "%output", "%readonly", "%split",
  "%typedef", "%virtual",
] as const;

export type Keyword = (typeof keywords)[number];

export type TokenKind =
  | Keyword
  | "identifier"
  | "string"
  | "code"
  | "section"
  | "rest"
  | "unknown"
  | "cpp"
  | "eof"
  | "(" | ")" | "{" | "}" | "[" | "]" | "," | "=" | "*" | "&" | ";" | "::" | "<" | ">";

export interface Token {
  kind: TokenKind;
  text: string;
  start: number;
  end: number;
}

const maxNameLength = 1023;
const maxLiteralLength = 1023;
const maxRawDelimiter = 16;
const punctuation = new Set("(){}[],=*&;");

export class Lexer {
  token: Token = { kind: "eof", text: "", start: 0, end: 0 };
  /** Whether code blocks can have raw strings and digit separators, as in C++17. */
  readsCpp17 = false;
  /** What the text ends inside of, if something is unfinished. */
  endsInside?: "string" | "comment" | "code";
  private previousEnd = 0;
  private offset = 0;
  private readonly source: SourceFile;
  private readonly text: string;
  private readonly reporter: Reporter;

  constructor(source: SourceFile, reporter: Reporter) {
    this.source = source;
    this.text = source.text;
    this.reporter = reporter;
  }

  /**
   * Reads the next token. An opening brace starts a code block unless `fields` is set.
   * Numbers, strings and operators are C++ tokens if `inCppType` is set.
   */
  next(fields = false, inCppType = false): Token {
    this.previousEnd = this.token.end;
    this.token = this.read(fields, inCppType);
    return this.token;
  }

  locate(token: Token = this.token): Location {
    return this.source.locate(token.start, token.end);
  }

  /** Everything from a token to the last one consumed. */
  locateFrom(start: Token): Location {
    return this.source.locate(start.start, this.previousEnd);
  }

  textFrom(start: Token): string {
    return this.text.slice(start.start, this.previousEnd);
  }

  /** Where something missing should have been: after the previous token if this one is on another line. */
  locateMissing(): Location {
    const end = this.previousEnd;
    const isSameLine = !/[\r\n]/.test(this.text.slice(end, this.token.start));
    return isSameLine || end === 0 ? this.locate() : this.source.locate(end - 1, end);
  }

  /** Whether the last token has something after it, such as a space. */
  get hasTextAfterLastToken(): boolean {
    return this.text === "" || this.previousEnd < this.text.length;
  }

  get endsOnNewLine(): boolean {
    return /(^|[\r\n])\s*$/.test(this.text);
  }

  private read(fields: boolean, inCppType: boolean): Token {
    while (this.offset < this.text.length) {
      if (this.skipSpace()) continue;
      const token = (inCppType && this.readCppToken(fields)) || this.readToken(fields);
      if (token) return token;
    }
    return this.make("eof", this.offset);
  }

  private skipSpace(): boolean {
    const space = this.match(/[ \t\f\v\r\n]+|\/\/[^\r\n]*/y);
    if (space?.startsWith("//") && this.offset === this.text.length) this.endsInside = "comment";
    if (space) return true;
    if (!this.text.startsWith("/*", this.offset)) return false;
    const end = this.text.indexOf("*/", this.offset + 2);
    if (end < 0) {
      this.endsInside = "comment";
      this.error(this.offset, this.offset + 2, "end of file inside comment");
    }
    this.offset = end < 0 ? this.text.length : end + 2;
    return true;
  }

  private readToken(fields: boolean): Token | undefined {
    const start = this.offset;
    const char = this.text[start];
    if (char === "%") return this.readDirective();
    if (char === '"' || char === "'") return this.readString(char);
    if (char === "{" && !fields) return this.readCode();
    if (this.match(/[A-Za-z_]\w*/y)) return this.makeName("identifier", start, "identifier");
    if (this.match(/::/y)) return this.make("::", start);
    this.offset += this.text.codePointAt(start)! > 0xffff ? 2 : 1;
    if (punctuation.has(char)) return this.make(char as TokenKind, start);
    this.invalidCharacter(start);
  }

  private readCppToken(fields: boolean): Token | undefined {
    const start = this.offset;
    const char = this.text[start];
    if (this.match(/\d[\w.']*/y)) return this.makeCpp(start);
    if (char === '"' || char === "'") {
      this.skipCodeString(char, "line");
      return this.makeCpp(start);
    }
    if (this.match(/::/y)) return this.make("::", start);
    if (char === "%" && this.match(fields ? /%(?=[{%])/y : /%(?=[{%A-Za-z_])/y)) {
      this.offset = start;
      return undefined;
    }
    if (this.match(/<<|<=|>=|->/y)) return this.makeCpp(start);
    if (this.match(/[<>]/y)) return this.make(char as TokenKind, start);
    return this.match(/[-+/%|^~!?:.]/y) ? this.makeCpp(start) : undefined;
  }

  private makeCpp(start: number): Token {
    if (this.offset - start > maxLiteralLength) this.error(start, this.offset, "C++ literal is too long");
    return this.make("cpp", start);
  }

  private readDirective(): Token | undefined {
    const start = this.offset;
    if (this.match(/%\{/y)) return this.readSection(start);
    if (this.match(/%%/y)) {
      this.offset = this.text.length;
      this.endsInside = "code";
      this.checkNulls(start);
      return this.make("rest", start);
    }
    const name = this.match(/%[A-Za-z_]\w*/y);
    if (!name) {
      this.offset++;
      this.error(start, this.offset, "'%' must be followed by a keyword, '{', or '%'");
      return;
    }
    if ((keywords as readonly string[]).includes(name)) return this.make(name as Keyword, start);
    const token = this.makeName("unknown", start, "keyword");
    this.error(start, this.offset, `unknown keyword '${token.text}'`);
    return token;
  }

  private readSection(start: number): Token {
    const end = this.text.indexOf("%}", this.offset);
    if (end < 0) {
      this.endsInside = "code";
      this.error(start, start + 2, "end of file inside literal code block");
    }
    this.offset = end < 0 ? this.text.length : end + 2;
    this.checkNulls(start);
    return this.make("section", start);
  }

  private readString(quote: string): Token {
    const start = this.offset++;
    this.match(quote === '"' ? /[^"\r\n]*/y : /[^'\r\n]*/y);
    if (this.text[this.offset] === quote) this.offset++;
    else {
      if (this.offset === this.text.length) this.endsInside = "string";
      this.unfinishedString(start);
    }
    this.checkNulls(start);
    return { ...this.make("string", start), text: this.text.slice(start + 1, this.offset).replace(quote, "") };
  }

  private readCode(): Token {
    const start = this.offset++;
    let depth = 1;
    while (depth > 0) {
      this.skipPlainCode();
      const char = this.text[this.offset];
      if (char === undefined) {
        this.error(start, start + 1, "end of file inside literal code block");
        break;
      }
      if (char === '"' || char === "'") {
        if (!this.skipCodeString(char) && this.offset >= this.text.length) break;
      } else if (char === "/") this.skipSlash();
      else {
        depth += char === "{" ? 1 : -1;
        this.offset++;
      }
    }
    if (depth > 0) this.endsInside = "code";
    this.checkNulls(start);
    return this.make("code", start);
  }

  private skipPlainCode(): void {
    if (!this.readsCpp17) {
      this.match(/[^{}"'/]+/y);
      return;
    }
    do this.match(/(?:[^\w{}"'/]|\d[\w']*|(?!(?:u8|[LuU])?R")[A-Za-z_]\w*)+/y);
    while (this.match(/(?:u8|[LuU])?R"/y) && this.skipRawString());
  }

  private skipRawString(): boolean {
    const start = this.offset - 1;
    const delimiter = this.match(/[^("\r\n]+/y) ?? "";
    if (delimiter.length > maxRawDelimiter) this.error(start, this.offset, "raw string delimiter is too long");
    if (this.match(/"/y)) return true;
    if (!this.match(/\(/y)) {
      this.error(start, this.offset, "end of line inside string");
      return true;
    }
    const end = this.text.indexOf(`)${delimiter}"`, this.offset);
    this.offset = end < 0 ? this.text.length : end + delimiter.length + 2;
    if (end < 0) this.error(start, start + 1, "end of file inside string");
    return end >= 0;
  }

  private skipCodeString(quote: string, unit?: "line"): boolean {
    const start = this.offset++;
    this.match(quote === '"' ? /(?:[^"\\\r\n]|\\[^\r\n])*/y : /(?:[^'\\\r\n]|\\[^\r\n])*/y);
    if (this.text[this.offset] === quote) {
      this.offset++;
      return true;
    }
    this.match(/\\/y);
    this.unfinishedString(start, unit);
    return false;
  }

  private skipSlash(): void {
    if (this.match(/\/\/[^\r\n]*/y)) return;
    if (!this.match(/\/\*/y)) {
      this.offset++;
      return;
    }
    const end = this.text.indexOf("*/", this.offset);
    this.offset = end < 0 ? this.text.length : end + 2;
  }

  private unfinishedString(start: number, unit?: "line"): void {
    const place = unit ?? (this.offset >= this.text.length ? "file" : "line");
    this.error(start, this.offset, `end of ${place} inside string`);
  }

  private invalidCharacter(start: number): void {
    const char = this.text.slice(start, this.offset);
    if (start === 0 && char === "\uFEFF") {
      this.error(0, 1, "treecc cannot read a byte order mark: save the file as UTF-8 without BOM");
      return;
    }
    const name = /[ -~]/.test(char) ? char : `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
    this.error(start, this.offset, `invalid '${name}' character in input`);
  }

  private checkNulls(start: number): void {
    for (let at = this.text.indexOf("\0", start); at >= 0 && at < this.offset; at = this.text.indexOf("\0", at + 1)) {
      this.error(at, at + 1, "invalid 'U+0000' character in input");
    }
  }

  private makeName(kind: TokenKind, start: number, label: string): Token {
    const token = this.make(kind, start);
    const limit = token.text.startsWith("%") ? maxNameLength + 1 : maxNameLength;
    if (token.text.length > limit) this.error(start, this.offset, `${label} is too long`);
    return { ...token, text: token.text.slice(0, limit) };
  }

  private make(kind: TokenKind, start: number): Token {
    return { kind, text: this.text.slice(start, this.offset), start, end: this.offset };
  }

  private match(pattern: RegExp): string | undefined {
    pattern.lastIndex = this.offset;
    const found = pattern.exec(this.text)?.[0];
    if (found) this.offset += found.length;
    return found || undefined;
  }

  private error(start: number, end: number, message: string): void {
    this.reporter.error("syntax", this.source.locate(start, end), message);
  }
}
