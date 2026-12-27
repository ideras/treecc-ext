import { checkNodes, checkOperations, checkOptions } from "./checks.ts";
import { Reporter, simplify, sortByPosition, type Diagnostic } from "./diagnostics.ts";
import { Specification } from "./model.ts";
import { Parser, type ReadFile } from "./parser.ts";
import { SourceFile } from "./source.ts";

export type { Diagnostic } from "./diagnostics.ts";
export type { ReadFile } from "./parser.ts";

/** Reads the root files and everything they include, without checking the result. */
export function parse(rootFiles: string[], readFile: ReadFile, reporter = new Reporter()): Specification {
  const spec = new Specification();
  for (const path of rootFiles) {
    const text = readFile(path);
    const source = new SourceFile(path, text ?? "");
    if (text === undefined) reporter.error("include", source.locate(0, 0), `cannot open "${path}"`);
    else new Parser(source, spec, reporter, readFile).parse();
  }
  return spec;
}

/** Reports every problem, one by one, as treecc does. */
export function analyze(rootFiles: string[], readFile: ReadFile): Diagnostic[] {
  const reporter = new Reporter();
  const spec = parse(rootFiles, readFile, reporter);
  checkOptions(spec, reporter);
  checkNodes(spec, reporter);
  checkOperations(spec, reporter);
  return reporter.diagnostics;
}

/** Checks a specification and returns the problems to show. */
export function lint(rootFiles: string[], readFile: ReadFile): Diagnostic[] {
  return sortByPosition(simplify(analyze(rootFiles, readFile)));
}

export function isValid(diagnostics: Diagnostic[]): boolean {
  return diagnostics.every(({ severity }) => severity !== "error");
}
