import type { Language } from "./options.ts";
import type { Location } from "./source.ts";

export type NodeKind = "undeclared" | "node" | "enum" | "value";

export interface Field {
  name: string;
  type: string;
  location: Location;
}

export interface OptionUse {
  name: string;
  location: Location;
}

export interface Reference {
  kind: "node" | "operation";
  name: string;
  isDeclaration: boolean;
  location: Location;
}

export interface OutlineItem {
  kind: "node" | "enum" | "value" | "field" | "operation" | "case";
  name: string;
  detail: string;
  location: Location;
  fullLocation: Location;
  children: OutlineItem[];
}

export interface TreeNode {
  name: string;
  declaration: string;
  kind: NodeKind;
  isAbstract: boolean;
  isTypedef: boolean;
  inCycle: boolean;
  parent?: TreeNode;
  parentLocation?: Location;
  children: TreeNode[];
  fields: Field[];
  location: Location;
}

export interface Parameter {
  name?: string;
  type: string;
  isTrigger: boolean;
}

export interface Operation {
  name: string;
  declaration: string;
  returnType: string;
  isVirtual: boolean;
  parameters: Parameter[];
  triggerCount: number;
  cases: Case[];
  location: Location;
}

export interface Case {
  triggers: TreeNode[];
  location: Location;
}

export class Specification {
  language: Language = "C";
  /** Name of the C++17 template for owned nodes. */
  pointerName = "ptr";
  /** Name of the C++17 type that lists the kinds of nodes. */
  kindType = "Kind";
  readonly options: OptionUse[] = [];
  hasDeclarations = false;
  readonly nodes = new Map<string, TreeNode>();
  readonly operations = new Map<string, Operation>();
  readonly references: Reference[] = [];
  readonly outline: OutlineItem[] = [];

  /** Finds the node that a field or parameter type refers to. */
  nodeOfType(type: string): TreeNode | undefined {
    const name = type.replace(/ \*$/, "");
    const node = this.nodes.get(name);
    if (node?.kind === "value") return undefined;
    if (node?.kind === "enum" && name !== type) return undefined;
    return node;
  }

  get usesPointers(): boolean {
    return this.language === "C" || this.language === "C++";
  }
}

export function inheritsFrom(node: TreeNode | undefined, ancestor: TreeNode): boolean {
  for (let current = node; current; current = current.parent) {
    if (current === ancestor) return true;
  }
  return false;
}

export function descendants(node: TreeNode): TreeNode[] {
  return [node, ...node.children.flatMap(descendants)];
}
