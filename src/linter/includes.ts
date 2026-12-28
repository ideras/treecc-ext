import { Reporter } from "./diagnostics.ts";
import { Lexer } from "./lexer.ts";
import type { SourceFile } from "./source.ts";

/** Joins the paths as treecc does, so an absolute path is not special. */
export function includedPath(includer: string, name: string): string {
  return includer.replace(/[^/\\]*$/, "") + name;
}

/** Lists the paths in the `%include` directives. */
export function listIncludes(source: SourceFile): string[] {
  const paths: string[] = [];
  const lexer = new Lexer(source, new Reporter());
  lexer.readsCpp17 = true;
  for (let { kind } = lexer.next(); kind !== "eof"; { kind } = lexer.next()) {
    if (kind !== "%include") continue;
    if (lexer.next().kind === "%readonly") lexer.next();
    if (lexer.token.kind === "string") paths.push(includedPath(source.path, lexer.token.text));
  }
  return paths;
}
