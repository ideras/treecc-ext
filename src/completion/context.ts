import { Reporter } from "../linter/diagnostics.ts";
import { Specification } from "../linter/model.ts";
import { Parser, type Context } from "../linter/parser.ts";
import { SourceFile } from "../linter/source.ts";

/** Finds what can be written after some text, which must not include the word being typed. */
export function contextAfter(text: string, isCpp17 = false): Context {
  const spec = new Specification();
  if (isCpp17) spec.language = "C++17";
  const parser = new Parser(new SourceFile("", text), spec, new Reporter(), () => undefined);
  parser.parse();
  return parser.contextAtEnd();
}
