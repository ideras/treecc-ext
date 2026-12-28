import { descendants, inheritsFrom, type Case, type Operation, type Specification, type TreeNode } from "./model.ts";

/** What happens when an operation is called with every combination of nodes. */
export interface Dispatch {
  /** Combinations that no case covers. */
  missing: TreeNode[][];
  ambiguous: Ambiguity[];
  unreachable: Case[];
}

export interface Ambiguity {
  chosen: Case;
  other: Case;
  /** The first combination that both cases match. */
  nodes: TreeNode[];
}

export interface RepeatedCase {
  first: Case;
  repeated: Case;
}

/** Lists the node that each trigger accepts, or undefined for a trigger whose type is not valid. */
export function triggerRoots({ parameters }: Operation, spec: Specification): (TreeNode | undefined)[] {
  return parameters.filter(({ isTrigger }) => isTrigger).map(({ type }) => spec.nodeOfType(type));
}

export function haveOverlap(roots: (TreeNode | undefined)[]): boolean {
  return roots.some((a) => roots.some((b) => b && a !== b && inheritsFrom(a, b)));
}

/** Finds which case runs for each combination of nodes. Returns undefined if a trigger is not valid. */
export function dispatch(operation: Operation, spec: Specification): Dispatch | undefined {
  const roots = validRoots(operation, spec);
  if (!roots) return undefined;
  const repeated = new Set(findRepeatedCases(operation).map((pair) => pair.repeated));
  const cases = operation.cases.filter((candidate) => !repeated.has(candidate));
  const missing: TreeNode[][] = [];
  const reachable = new Set<Case>();
  const ambiguous = new Map<Case, Ambiguity>();
  for (const nodes of combinations(roots.map(concreteNodes))) {
    const matches = cases.filter((candidate) => covers(candidate, nodes));
    if (matches.length === 0) {
      missing.push(nodes);
      continue;
    }
    const chosen = matches.reduce((best, other) => (precedes(other, best) ? other : best));
    reachable.add(chosen);
    for (const other of matches) {
      if (other === chosen || ambiguous.has(other) || covers(other, chosen.triggers)) continue;
      ambiguous.set(other, { chosen, other, nodes });
    }
  }
  const unreachable = cases.filter((candidate) =>
    !reachable.has(candidate) && !ambiguous.has(candidate) && candidate.triggers.every((node) => concreteNodes(node).length > 0));
  return { missing, ambiguous: [...ambiguous.values()], unreachable };
}

/** Whether a case that starts with these triggers would cover a combination that has no case, using the last one itself. */
export function isMissing(operation: Operation, spec: Specification, triggers: TreeNode[]): boolean {
  const roots = validRoots(operation, spec);
  const last = triggers.at(-1);
  if (!roots || !last || last.isAbstract) return false;
  const choices = [...triggers.slice(0, -1).map(concreteNodes), [last], ...roots.slice(triggers.length).map(concreteNodes)];
  for (const nodes of combinations(choices)) {
    if (!operation.cases.some((candidate) => covers(candidate, nodes))) return true;
  }
  return false;
}

/** Pairs each case that repeats the triggers of another with the first one. */
export function findRepeatedCases({ cases }: Operation): RepeatedCase[] {
  const seen = new Map<string, Case>();
  return cases.flatMap((candidate) => {
    const names = namesOf(candidate.triggers);
    const first = seen.get(names);
    if (first) return [{ first, repeated: candidate }];
    seen.set(names, candidate);
    return [];
  });
}

export function namesOf(nodes: TreeNode[]): string {
  return nodes.map(({ name }) => name).join(", ");
}

function validRoots(operation: Operation, spec: Specification): TreeNode[] | undefined {
  const roots = triggerRoots(operation, spec).filter((node) => node !== undefined);
  return roots.length === operation.triggerCount ? roots : undefined;
}

function concreteNodes(root: TreeNode): TreeNode[] {
  return descendants(root).filter(({ isAbstract }) => !isAbstract);
}

function* combinations(choices: TreeNode[][], chosen: TreeNode[] = []): Generator<TreeNode[]> {
  if (chosen.length === choices.length) yield chosen;
  else for (const node of choices[chosen.length]) yield* combinations(choices, [...chosen, node]);
}

function covers({ triggers }: Case, nodes: TreeNode[]): boolean {
  return triggers.every((trigger, index) => inheritsFrom(nodes[index], trigger));
}

/** Treecc compares cases that match the same nodes by the first parameter that differs. */
function precedes(a: Case, b: Case): boolean {
  const index = a.triggers.findIndex((node, position) => node !== b.triggers[position]);
  return index >= 0 && inheritsFrom(a.triggers[index], b.triggers[index]);
}
