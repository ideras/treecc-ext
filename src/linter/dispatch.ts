import type { Reporter } from "./diagnostics.ts";
import { descendants, inheritsFrom, type Case, type Operation, type Specification, type TreeNode } from "./model.ts";

/** Checks an operation that selects its case using several parameters. */
export function checkMultipleDispatch(operation: Operation, spec: Specification, reporter: Reporter): void {
  const roots = operation.parameters
    .filter(({ isTrigger }) => isTrigger)
    .map(({ type }) => spec.nodeOfType(type))
    .filter((node) => node !== undefined);
  if (hasOverlap(roots)) {
    reporter.error("operation", operation.location, "overlap between trigger types");
    return;
  }
  if (roots.length < operation.triggerCount) return;

  const cases = removeDuplicates(operation, reporter);
  const reachable = new Set<Case>();
  const ambiguous = new Set<Case>();
  for (const nodes of combinations(roots.map(concreteNodes))) {
    const matches = cases.filter(({ triggers }) => triggers.every((trigger, index) => inheritsFrom(nodes[index], trigger)));
    if (matches.length === 0) {
      reporter.error("missing-case", operation.location, `case '${namesOf(nodes)}' is missing from operation '${operation.name}'`);
      continue;
    }
    const chosen = matches.reduce((best, other) => (precedes(other, best) ? other : best));
    reachable.add(chosen);
    for (const other of matches) {
      if (other === chosen || ambiguous.has(other) || isMoreSpecific(chosen, other)) continue;
      ambiguous.add(other);
      reportAmbiguity(operation, chosen, other, nodes, reporter);
    }
  }
  reportUnreachable(cases, reachable, ambiguous, reporter);
}

function hasOverlap(roots: TreeNode[]): boolean {
  return roots.some((a) => roots.some((b) => a !== b && inheritsFrom(a, b)));
}

function concreteNodes(root: TreeNode): TreeNode[] {
  return descendants(root).filter(({ isAbstract }) => !isAbstract);
}

function* combinations(choices: TreeNode[][], chosen: TreeNode[] = []): Generator<TreeNode[]> {
  if (chosen.length === choices.length) yield chosen;
  else for (const node of choices[chosen.length]) yield* combinations(choices, [...chosen, node]);
}

function removeDuplicates({ name, cases }: Operation, reporter: Reporter): Case[] {
  const unique = new Map<string, Case>();
  for (const candidate of cases) {
    const names = namesOf(candidate.triggers);
    const first = unique.get(names);
    if (!first) unique.set(names, candidate);
    else {
      reporter.warning("duplicate-case", candidate.location, `case '${names}' of operation '${name}' is repeated: treecc uses only one of them`, [
        { message: "first case here", location: first.location },
      ]);
    }
  }
  return [...unique.values()];
}

/** Treecc compares cases that match the same nodes by the first parameter that differs. */
function precedes(a: Case, b: Case): boolean {
  const index = a.triggers.findIndex((node, position) => node !== b.triggers[position]);
  return index >= 0 && inheritsFrom(a.triggers[index], b.triggers[index]);
}

function isMoreSpecific(a: Case, b: Case): boolean {
  return a.triggers.every((node, index) => inheritsFrom(node, b.triggers[index]));
}

function reportAmbiguity(operation: Operation, chosen: Case, other: Case, nodes: TreeNode[], reporter: Reporter): void {
  const [used, unused] = [chosen, other].map(({ triggers }) => `${operation.name}(${namesOf(triggers)})`);
  reporter.warning(
    "ambiguous-case",
    other.location,
    `${unused} and ${used} both match (${namesOf(nodes)}): treecc uses ${used}`,
    [{ message: "case that treecc uses", location: chosen.location }],
  );
}

function reportUnreachable(cases: Case[], reachable: Set<Case>, ambiguous: Set<Case>, reporter: Reporter): void {
  for (const candidate of cases) {
    const matchesSomething = candidate.triggers.every((node) => concreteNodes(node).length > 0);
    if (reachable.has(candidate) || ambiguous.has(candidate) || !matchesSomething) continue;
    reporter.warning("unreachable-case", candidate.location, "this case never runs: more specific cases cover everything it handles");
  }
}

function namesOf(nodes: TreeNode[]): string {
  return nodes.map(({ name }) => name).join(", ");
}
