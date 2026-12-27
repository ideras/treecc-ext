import type { Reporter } from "./diagnostics.ts";
import { checkMultipleDispatch } from "./dispatch.ts";
import { unqualifiedWords } from "./cpp-declaration.ts";
import { descendants, type Operation, type Specification, type TreeNode } from "./model.ts";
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
  const handled = new Set<TreeNode>();
  for (const { triggers: [node], location } of operation.cases) {
    if (handled.has(node)) {
      reporter.error("duplicate-case", location, `node type '${node.name}' is handled multiple times for operation '${operation.name}'`);
    }
    handled.add(node);
  }
  const trigger = operation.parameters.find(({ isTrigger }) => isTrigger);
  const root = trigger && spec.nodeOfType(trigger.type);
  if (root) checkCoverage(root, handled, operation, reporter);
  if (!operation.isVirtual) checkUnreachable(operation, handled, reporter);
}

function checkCoverage(node: TreeNode, handled: Set<TreeNode>, operation: Operation, reporter: Reporter): void {
  if (handled.has(node)) return;
  if (!node.isAbstract) {
    reporter.error("missing-case", operation.location, `node type '${node.name}' is not handled in operation '${operation.name}'`);
    return;
  }
  for (const child of node.children) checkCoverage(child, handled, operation, reporter);
}

function checkUnreachable({ cases }: Operation, handled: Set<TreeNode>, reporter: Reporter): void {
  for (const { triggers: [node], location } of cases) {
    const concrete = descendants(node).filter(({ isAbstract }) => !isAbstract);
    if (concrete.length > 0 && concrete.every((child) => handlerOf(child, handled) !== node)) {
      reporter.warning("unreachable-case", location, "this case never runs: more specific cases cover everything it handles");
    }
  }
}

function handlerOf(node: TreeNode | undefined, handled: Set<TreeNode>): TreeNode | undefined {
  while (node && !handled.has(node)) node = node.parent;
  return node;
}
