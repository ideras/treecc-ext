import { inheritsFrom, type Case, type Operation, type Specification, type TreeNode } from "../linter/model.ts";
import { checkOptionLanguage, languageNames, needsValue, optionNames, ownershipModes } from "../linter/options.ts";
import type { Language } from "../linter/options.ts";
import type { Context } from "./context.ts";
import { directiveDocs, optionDocs } from "./documentation.ts";
import snippets from "./snippets.json" with { type: "json" };

export interface Item {
  label: string;
  kind: "directive" | "option" | "value" | "node" | "enum" | "enum-value" | "operation" | "type";
  /** Text to insert, as a VS Code snippet. The label is used if it is missing. */
  snippet?: string;
  detail?: string;
  documentation?: string;
  /** Items with a lower group are shown first. */
  group: number;
  suggestsMore?: boolean;
}

const builtInTypes = ["int", "bool", "char", "float", "double", "long", "const char *"];

/** Lists the suggestions for a context. `isCurrentCase` recognizes the case being typed. */
export function itemsFor(context: Context, spec: Specification, isCurrentCase: (candidate: Case) => boolean): Item[] {
  switch (context.kind) {
    case "none": return [];
    case "declaration": return [...declarationItems(), ...operationItems(spec, "\n{\n\t$0\n}")];
    case "operation-name": return operationItems(spec, "");
    case "literal": return directiveItems(["%{", "%decls", "%both", "%end"]);
    case "node-flag": return directiveItems(["%abstract", "%typedef"].filter((flag) => !includes(context.used, flag)));
    case "parent": return [...parentItems(spec, context.node), ...directiveItems(["%abstract", "%typedef"])];
    case "field": return [...typeItems(spec), ...directiveItems(["%nocreate"])];
    case "parameter": return typeItems(spec);
    case "type": return [
      ...typeItems(spec),
      ...(includes(context.used, "%operation") ? [{ label: "void", kind: "type", group: 0 } as const] : []),
      ...directiveItems(["%virtual", "%inline", "%split"].filter((flag) => !includes(context.used, flag))),
    ];
    case "option": return optionNames.map((name) => optionItem(name, spec.language));
    case "option-value": return optionValueItems(context.option, context.isQuoted);
    case "type-argument": return typeArgumentItems(spec);
    case "trigger": return triggerItems(spec, context.operation, context.previous, isCurrentCase);
  }
}

function includes(list: string[], text: string): boolean {
  return list.includes(text);
}

function declarationItems(): Item[] {
  return snippets.map(({ label, description, text }) => ({
    label,
    kind: "directive",
    snippet: text,
    detail: description,
    documentation: directiveDocs[label.match(/^%(\w+|\{)/)![0]],
    group: 1,
    suggestsMore: label === "%option",
  }));
}

function directiveItems(labels: string[]): Item[] {
  return labels.map((label) => ({ label, kind: "directive", documentation: directiveDocs[label], group: 2 }));
}

function operationItems(spec: Specification, body: string): Item[] {
  return [...spec.operations.values()].map(({ name, declaration, triggerCount }) => ({
    label: name,
    kind: "operation",
    snippet: `${name}(${triggerCount > 0 ? "$1" : ""})${body}`,
    detail: "case",
    documentation: `\`\`\`treecc\n${declaration}\n\`\`\``,
    group: 0,
    suggestsMore: triggerCount > 0,
  }));
}

function parentItems(spec: Specification, name: string): Item[] {
  const node = spec.nodes.get(name);
  return [...spec.nodes.values()]
    .filter((candidate) => candidate.kind === "node" && candidate !== node && !(node && inheritsFrom(candidate, node)))
    .map((candidate) => nodeItem(candidate, 1));
}

function typeItems(spec: Specification): Item[] {
  const declared = [...spec.nodes.values()].filter(({ kind }) => kind === "node" || kind === "enum");
  return [
    ...declared.flatMap((node) => (node.kind === "node" ? nodeTypeItems(node, spec) : [nodeItem(node, 0)])),
    ...builtInTypes.map((label) => ({ label, kind: "type", group: 1 }) as const),
  ];
}

function nodeTypeItems(node: TreeNode, spec: Specification): Item[] {
  const item = nodeItem(node, 0);
  const pointer = { ...item, snippet: `${node.name} *` };
  if (spec.language !== "C++17") return [spec.usesPointers ? pointer : item];
  const owned = `${spec.pointerName}<${node.name}>`;
  return [
    { ...pointer, label: `${node.name} *`, detail: "borrowed node" },
    { ...item, label: owned, snippet: owned, detail: "owned child" },
  ];
}

/** Lists what can go between `<` and `>`, where nodes are written without a pointer. */
function typeArgumentItems(spec: Specification): Item[] {
  const declared = [...spec.nodes.values()].filter(({ kind }) => kind === "node" || kind === "enum");
  return [
    ...declared.map((node) => nodeItem(node, 0)),
    ...builtInTypes.map((label) => ({ label, kind: "type", group: 1 }) as const),
  ];
}

function optionItem(name: string, language: Language): Item {
  const isSupported = checkOptionLanguage(name, language) === undefined;
  return {
    label: name,
    kind: "option",
    snippet: needsValue(name) ? `${name} = ` : name,
    detail: isSupported ? undefined : `not available in ${language}`,
    documentation: optionDocs[name],
    group: name === "lang" ? 0 : isSupported ? 1 : 2,
    suggestsMore: name === "lang" || name === "ownership",
  };
}

function optionValueItems(option: string, isQuoted: boolean): Item[] {
  if (option === "ownership") return ownershipModes.map((label, group) => ({ label, kind: "value", group }));
  if (option !== "lang") return [];
  return languageNames.map((name, group) => ({ label: isQuoted ? name : `"${name}"`, kind: "value", group }));
}

function triggerItems(
  spec: Specification,
  operationName: string,
  previous: string[],
  isCurrentCase: (candidate: Case) => boolean,
): Item[] {
  const operation = spec.operations.get(operationName);
  const parameter = operation?.parameters.filter(({ isTrigger }) => isTrigger)[previous.length];
  const root = parameter && spec.nodeOfType(parameter.type);
  if (!operation || !root) return [];
  const others = previousCases(operation, previous).filter((candidate) => !isCurrentCase(candidate));
  const used = others.map(({ triggers }) => triggers[previous.length]);
  return [...spec.nodes.values()].filter((node) => inheritsFrom(node, root)).map((node) => triggerItem(node, used));
}

/** Finds the cases that start with the triggers already written. */
function previousCases({ cases }: Operation, previous: string[]): Case[] {
  return cases.filter(({ triggers }) => previous.every((name, index) => triggers[index].name === name));
}

function triggerItem(node: TreeNode, used: TreeNode[]): Item {
  if (used.includes(node)) return { ...nodeItem(node, 2), detail: "already has a case" };
  const isMissing = !node.isAbstract && !used.some((ancestor) => inheritsFrom(node, ancestor));
  return isMissing ? { ...nodeItem(node, 0), detail: "missing" } : nodeItem(node, 1);
}

function nodeItem(node: TreeNode, group: number): Item {
  const kind = node.kind === "value" ? "enum-value" : node.kind === "enum" ? "enum" : "node";
  return { label: node.name, kind, detail: node.parent?.name, documentation: `\`\`\`treecc\n${node.declaration}\n\`\`\``, group };
}
