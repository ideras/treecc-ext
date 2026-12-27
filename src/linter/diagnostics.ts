import type { Location } from "./source.ts";

export type Severity = "error" | "warning";

export type Code =
  | "syntax"
  | "include"
  | "option"
  | "unknown-name"
  | "duplicate-name"
  | "inheritance"
  | "type"
  | "operation"
  | "missing-case"
  | "no-cases"
  | "duplicate-case"
  | "ambiguous-case"
  | "unreachable-case";

export interface Related {
  message: string;
  location: Location;
}

export interface Diagnostic {
  severity: Severity;
  code: Code;
  message: string;
  location: Location;
  related: Related[];
}

export class Reporter {
  readonly diagnostics: Diagnostic[] = [];

  error(code: Code, location: Location, message: string, related: Related[] = []): void {
    this.diagnostics.push({ severity: "error", code, message, location, related });
  }

  warning(code: Code, location: Location, message: string, related: Related[] = []): void {
    this.diagnostics.push({ severity: "warning", code, message, location, related });
  }
}

/** Removes the extra errors treecc prints for a single mistake. */
export function simplify(diagnostics: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  const withoutCases = new Set(diagnostics.filter(({ code }) => code === "no-cases").map(placeOf));
  return groupMissingCases(diagnostics).filter((diagnostic) => {
    const place = placeOf(diagnostic);
    if (diagnostic.code === "missing-case") return !withoutCases.has(place);
    if (diagnostic.code !== "syntax") return true;
    if (seen.has(place)) return false;
    seen.add(place);
    return true;
  });
}

function placeOf({ location: { file, range } }: Diagnostic): string {
  return `${range.start.line}:${range.start.character}:${file}`;
}

const listedCases = 5;

function groupMissingCases(diagnostics: Diagnostic[]): Diagnostic[] {
  const missing = Map.groupBy(
    diagnostics.filter(({ code }) => code === "missing-case"),
    placeOf,
  );
  return diagnostics.flatMap((diagnostic) => {
    if (diagnostic.code !== "missing-case") return [diagnostic];
    const group = missing.get(placeOf(diagnostic))!;
    if (group[0] !== diagnostic) return [];
    const listed = group.slice(0, listedCases).map(({ message }) => message);
    const hidden = group.length - listed.length;
    return [{ ...diagnostic, message: listed.join("\n") + (hidden > 0 ? `\n${hidden} more cases are missing` : "") }];
  });
}

/** Orders by position, keeping the files in the order they were read. */
export function sortByPosition(diagnostics: Diagnostic[]): Diagnostic[] {
  const files = [...new Set(diagnostics.map(({ location }) => location.file))];
  return diagnostics.toSorted(({ location: a }, { location: b }) =>
    files.indexOf(a.file) - files.indexOf(b.file)
    || a.range.start.line - b.range.start.line
    || a.range.start.character - b.range.start.character);
}
