import { resolve } from "node:path";
import { contextAfter } from "../completion/context.ts";
import { itemsFor, type Item } from "../completion/items.ts";
import { describe } from "../linter/describe.ts";
import { lint, parse, type Diagnostic } from "../linter/index.ts";
import type { Case, OutlineItem, Reference, Specification } from "../linter/model.ts";
import type { Context } from "../linter/parser.ts";
import { SourceFile, type Location, type Position } from "../linter/source.ts";
import { IncludeGraph } from "./specifications.ts";

export interface Files {
  /** Returns the text of a file, with its unsaved changes. */
  read(path: string): string | undefined;
  /** Lists the groups of root files that the user configured for a file. */
  configuredSpecifications(path: string): string[][];
}

export interface Hover {
  text: string;
  location: Location;
}

export interface Suggestions {
  items: Item[];
  /** Number of characters that an item replaces before and after the cursor. */
  replaced: { before: number; after: number };
}

interface Match {
  spec: Specification;
  reference: Reference;
}

/**
 * Answers questions about a file using the specifications it belongs to.
 * It takes absolute paths and returns locations with absolute paths.
 */
export class Documents {
  private readonly graph = new IncludeGraph();
  private readonly files: Files;

  constructor(files: Files) {
    this.files = files;
  }

  /** Must be called when a file is created, changed or deleted. */
  refresh(path: string): void {
    const text = this.files.read(path);
    if (text === undefined) this.graph.remove(path);
    else this.graph.update(path, text);
  }

  /** Checks the specifications of some files, and groups the problems by file. */
  problems(paths: string[]): Map<string, Diagnostic[]> {
    const specifications = new Map(paths.flatMap((path) => this.specificationsOf(path)).map((roots) => [roots.join("\n"), roots]));
    const found = [...specifications.values()].flatMap((roots) => lint(roots, this.read)).map((diagnostic) => ({
      ...diagnostic,
      location: withAbsolutePath(diagnostic.location),
      related: diagnostic.related.map((note) => ({ ...note, location: withAbsolutePath(note.location) })),
    }));
    return Map.groupBy(unique(found), ({ location }) => location.file);
  }

  outline(path: string): OutlineItem[] {
    const own = ({ outline }: Specification) => unique(outline.filter(({ location }) => resolve(location.file) === path));
    return this.parse(path).map(own).find((items) => items.length > 0) ?? own(parse([path], this.read));
  }

  definitions(path: string, position: Position): Location[] {
    return unique(this.matches(path, position).flatMap(({ spec, reference }) => definitionOf(spec, reference) ?? []).map(withAbsolutePath));
  }

  references(path: string, position: Position, includeDeclarations: boolean): Location[] {
    const references = this.matches(path, position).flatMap(({ spec, reference: { kind, name } }) =>
      spec.references.filter((other) => other.kind === kind && other.name === name));
    const included = references.filter(({ isDeclaration }) => includeDeclarations || !isDeclaration);
    return unique(included.map(({ location }) => withAbsolutePath(location)));
  }

  hover(path: string, position: Position): Hover | undefined {
    const [match] = this.matches(path, position);
    const text = match && describe(match.spec, match.reference);
    return text ? { text, location: withAbsolutePath(match.reference.location) } : undefined;
  }

  /** Suggests what to write between the text before the cursor and the rest of its line. */
  suggestions(path: string, before: string, after: string, triggerCharacter?: string): Suggestions | undefined {
    const typed = before.match(/(?<![\w%])%?\w*$/)?.[0] ?? "";
    const [spec] = this.parse(path);
    const context = contextAfter(before.slice(0, before.length - typed.length), spec.language === "C++17");
    if (context.kind === "none" || (context.kind === "declaration" && triggerCharacter === " ")) return undefined;
    const isInString = context.kind === "option-value" && context.isQuoted;
    return {
      items: itemsFor(context, spec, isCurrentCase(path, before, context)),
      replaced: {
        before: isInString ? before.length - before.lastIndexOf('"') - 1 : typed.length,
        after: after.match(isInString ? /^[^"]*/ : /^\w*/)![0].length,
      },
    };
  }

  private readonly read = (path: string): string | undefined => this.files.read(resolve(path));

  private specificationsOf(path: string): string[][] {
    return this.graph.specificationsOf(path, this.files.configuredSpecifications(path));
  }

  private parse(path: string): Specification[] {
    return this.specificationsOf(path).map((roots) => parse(roots, this.read));
  }

  /** Finds the node or operation name at a position. Names inside C++ code are not included. */
  private matches(path: string, position: Position): Match[] {
    return this.parse(path).flatMap((spec) => {
      const reference = spec.references.find(({ kind, name, location }) => {
        const isKnown = kind === "node" ? spec.nodes.has(name) : spec.operations.has(name);
        return isKnown && resolve(location.file) === path && contains(location, position);
      });
      return reference ? [{ spec, reference }] : [];
    });
  }
}

function definitionOf(spec: Specification, { kind, name }: Reference): Location | undefined {
  if (kind === "operation") return spec.operations.get(name)?.location;
  const node = spec.nodes.get(name);
  return node?.kind === "undeclared" ? undefined : node?.location;
}

function isCurrentCase(path: string, before: string, context: Context): (candidate: Case) => boolean {
  if (context.kind !== "trigger") return () => false;
  const { range: { start } } = new SourceFile(path, before).locate(context.start, context.start);
  return ({ location: { file, range } }) =>
    resolve(file) === path && range.start.line === start.line && range.start.character === start.character;
}

function contains({ range: { start, end } }: Location, { line, character }: Position): boolean {
  return line === start.line && character >= start.character && character <= end.character;
}

function withAbsolutePath({ file, range }: Location): Location {
  return { file: resolve(file), range };
}

/** Removes what several specifications, or several includes of a file, repeat. */
function unique<Value>(values: Value[]): Value[] {
  return [...new Map(values.map((value) => [JSON.stringify(value), value])).values()];
}
