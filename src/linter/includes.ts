import { Reporter } from "./diagnostics.ts";
import { Lexer } from "./lexer.ts";
import type { SourceFile } from "./source.ts";

/** Lists the file names in the `%include` directives, as written. */
export function listIncludes(source: SourceFile): string[] {
  const names: string[] = [];
  const lexer = new Lexer(source, new Reporter());
  lexer.readsCpp17 = true;
  for (let { kind } = lexer.next(); kind !== "eof"; { kind } = lexer.next()) {
    if (kind !== "%include") continue;
    if (lexer.next().kind === "%readonly") lexer.next();
    if (lexer.token.kind === "string") names.push(lexer.token.text);
  }
  return names;
}
