import type { Operation, Reference, Specification, TreeNode } from "./model.ts";

const listedNames = 10;

/** Describes a node or operation in Markdown. */
export function describe(spec: Specification, { kind, name }: Reference): string | undefined {
  if (kind === "node") return describeNode(spec.nodes.get(name));
  const operation = spec.operations.get(name);
  return operation && describeOperation(operation);
}

function describeNode(node: TreeNode | undefined): string | undefined {
  if (!node || node.kind === "undeclared") return undefined;
  if (node.kind === "value") return `${codeBlock(node.name)}\n\nValue of \`${node.parent?.name}\``;
  const children = node.children.map(({ name }) => name);
  if (node.kind === "enum") return joinParts(codeBlock(node.declaration), `Values: ${listNames(children)}`);
  return joinParts(
    codeBlock(node.declaration),
    node.parent && `Inherits from ${ancestorsOf(node).map(({ name }) => `\`${name}\``).join(" → ")}`,
    describeFields(node),
    children.length > 0 && `Children: ${listNames(children)}`,
  );
}

function describeFields(node: TreeNode): string | undefined {
  const lines = [node, ...ancestorsOf(node)].reverse().flatMap((owner) =>
    owner.fields.map(({ type, name }) => {
      const field = `- \`${type}${/[*&]$/.test(type) ? "" : " "}${name}\``;
      return owner === node ? field : `${field} from \`${owner.name}\``;
    }),
  );
  return lines.length > 0 ? `Fields:\n${lines.join("\n")}` : undefined;
}

function describeOperation({ declaration, cases }: Operation): string {
  const names = cases.map(({ triggers }) => `(${triggers.map(({ name }) => name).join(", ")})`);
  return joinParts(codeBlock(declaration), cases.length > 0 ? `Cases: ${listNames(names)}` : "No cases");
}

function ancestorsOf(node: TreeNode): TreeNode[] {
  return node.parent ? [node.parent, ...ancestorsOf(node.parent)] : [];
}

function listNames(names: string[]): string {
  const listed = names.slice(0, listedNames).map((name) => `\`${name}\``).join(", ");
  return names.length > listedNames ? `${listed} and ${names.length - listedNames} more` : listed;
}

function codeBlock(text: string): string {
  return `\`\`\`treecc\n${text}\n\`\`\``;
}

function joinParts(...parts: (string | false | undefined)[]): string {
  return parts.filter(Boolean).join("\n\n");
}
