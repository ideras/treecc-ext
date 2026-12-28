import type { Reporter } from "./diagnostics.ts";
import { dispatch, findRepeatedCases, haveOverlap, namesOf, triggerRoots, type Ambiguity, type Dispatch } from "./dispatch.ts";
import { unqualifiedWords } from "./cpp-declaration.ts";
import type { Operation, Specification, TreeNode } from "./model.ts";
import { checkOptionLanguage } from "./options.ts";
import type { Location } from "./source.ts";

export function checkOptions(spec: Specification, reporter: Reporter): void {
  for (const { name, location } of spec.options) {
    const problem = checkOptionLanguage(name, spec.language);
    if (problem) reporter.error("option", location, problem);
  }
  if (spec.language === "C++17") checkKindType(spec, reporter);
}

function checkKindType({ nodes, kindType }: Specification, reporter: Reporter): void {
  const node = nodes.get(kindType);
  if (!node || node.kind === "value") return;
  const advice = `rename one of them, for example with %option kind_type = "NodeKind"`;
  reporter.error("duplicate-name", node.location, `'${kindType}' is also the name of the generated kind type; ${advice}`);
}

/** In C++17, nodes can only be used through pointers and references. */
export function checkNodeByValue(type: string, location: Location, spec: Specification, reporter: Reporter): void {
  const [name, ...others] = unqualifiedWords(type);
  const node = others.length === 0 ? spec.nodes.get(name) : undefined;
  if (!node || node.kind === "enum" || node.kind === "value") return;
  const uses = `use '${spec.pointerName}<${name}>' or '${name} *'`;
  reporter.error("type", location, `node type '${name}' cannot be used by value; ${uses}`);
}

export function checkNodes(spec: Specification, reporter: Reporter): void {
  for (const node of spec.nodes.values()) {
    if (node.kind === "undeclared") {
      reporter.error("unknown-name", node.location, `node type '${node.name}' is not declared`);
    } else if (!node.parent && !node.isTypedef && !node.inCycle) {
      reporter.error("inheritance", node.location, `base node type '${node.name}' must be declared with %typedef`);
    }
    checkParent(node, reporter);
    if (spec.usesPointers) checkFieldTypes(node, spec, reporter);
    if (spec.language === "C++17") {
      for (const { type, location } of node.fields) checkNodeByValue(type, location, spec, reporter);
    }
  }
}

function checkParent({ kind, parent, parentLocation }: TreeNode, reporter: Reporter): void {
  if (kind !== "node" || !parent || !parentLocation) return;
  if (parent.kind !== "enum" && parent.kind !== "value") return;
  const description = parent.kind === "enum" ? "an enumerated type" : "an enumerated value";
  reporter.warning("inheritance", parentLocation, `'${parent.name}' is ${description}, not a node type`);
}

function checkFieldTypes(node: TreeNode, spec: Specification, reporter: Reporter): void {
  for (const { type, location } of node.fields) {
    const used = spec.nodeOfType(type);
    if (used && used.kind !== "enum" && !type.endsWith(" *")) {
      reporter.error("type", location, "field type does not end in '*'");
    }
  }
}

export function checkOperations(spec: Specification, reporter: Reporter): void {
  for (const operation of spec.operations.values()) {
    if (operation.cases.length === 0) {
      reporter.error("no-cases", operation.location, `operation '${operation.name}' has no cases`);
    }
    if (operation.triggerCount === 0) checkSingleDefinition(operation, reporter);
    else if (operation.triggerCount === 1) checkSingleDispatch(operation, spec, reporter);
    else if (operation.cases.length > 0) checkMultipleDispatch(operation, spec, reporter);
  }
}

function checkSingleDefinition({ name, cases }: Operation, reporter: Reporter): void {
  const [first, ...others] = cases;
  for (const { location } of others) {
    reporter.error("duplicate-case", location, `multiple definitions for operation '${name}'`, [
      { message: "first definition here", location: first.location },
    ]);
  }
}

function checkSingleDispatch(operation: Operation, spec: Specification, reporter: Reporter): void {
  for (const { repeated: { triggers: [node], location } } of findRepeatedCases(operation)) {
    reporter.error("duplicate-case", location, `node type '${node.name}' is handled multiple times for operation '${operation.name}'`);
  }
  const result = dispatch(operation, spec);
  if (!result) return;
  const missing = new Set(result.missing.map(([node]) => node));
  for (const node of missing) {
    if (hasAncestorIn(missing, node)) continue;
    reporter.error("missing-case", operation.location, `node type '${node.name}' is not handled in operation '${operation.name}'`);
  }
  if (!operation.isVirtual) reportUnreachable(result, reporter);
}

/** Treecc doesn't report the children of a node that it already reported. */
function hasAncestorIn(nodes: Set<TreeNode>, { parent }: TreeNode): boolean {
  return parent !== undefined && (nodes.has(parent) || hasAncestorIn(nodes, parent));
}

function checkMultipleDispatch(operation: Operation, spec: Specification, reporter: Reporter): void {
  if (haveOverlap(triggerRoots(operation, spec))) {
    reporter.error("operation", operation.location, "overlap between trigger types");
    return;
  }
  const result = dispatch(operation, spec);
  if (!result) return;
  for (const { first, repeated: { triggers, location } } of findRepeatedCases(operation)) {
    const message = `case '${namesOf(triggers)}' of operation '${operation.name}' is repeated: treecc uses only one of them`;
    reporter.warning("duplicate-case", location, message, [{ message: "first case here", location: first.location }]);
  }
  for (const nodes of result.missing) {
    reporter.error("missing-case", operation.location, `case '${namesOf(nodes)}' is missing from operation '${operation.name}'`);
  }
  for (const ambiguity of result.ambiguous) reportAmbiguity(operation, ambiguity, reporter);
  reportUnreachable(result, reporter);
}

function reportAmbiguity(operation: Operation, { chosen, other, nodes }: Ambiguity, reporter: Reporter): void {
  const [used, unused] = [chosen, other].map(({ triggers }) => `${operation.name}(${namesOf(triggers)})`);
  reporter.warning(
    "ambiguous-case",
    other.location,
    `${unused} and ${used} both match (${namesOf(nodes)}): treecc uses ${used}`,
    [{ message: "case that treecc uses", location: chosen.location }],
  );
}

function reportUnreachable({ unreachable }: Dispatch, reporter: Reporter): void {
  for (const { location } of unreachable) {
    reporter.warning("unreachable-case", location, "this case never runs: more specific cases cover everything it handles");
  }
}
