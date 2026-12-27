import { resolve } from "node:path";
import type { Reference, Specification } from "./model.ts";
import type { Location, Position } from "./source.ts";

/** Finds the node or operation name at a position. Names inside C++ code are not included. */
export function referenceAt(spec: Specification, path: string, position: Position): Reference | undefined {
  return spec.references.find(({ kind, name, location }) => {
    const isKnown = kind === "node" ? spec.nodes.has(name) : spec.operations.has(name);
    return isKnown && resolve(location.file) === resolve(path) && contains(location, position);
  });
}

export function definitionOf(spec: Specification, { kind, name }: Reference): Location | undefined {
  if (kind === "operation") return spec.operations.get(name)?.location;
  const node = spec.nodes.get(name);
  return node?.kind === "undeclared" ? undefined : node?.location;
}

export function referencesTo(spec: Specification, { kind, name }: Reference): Reference[] {
  return spec.references.filter((other) => other.kind === kind && other.name === name);
}

function contains({ range: { start, end } }: Location, { line, character }: Position): boolean {
  return line === start.line && character >= start.character && character <= end.character;
}
