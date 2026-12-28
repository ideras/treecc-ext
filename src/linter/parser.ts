import { checkNodeByValue } from "./checks.ts";
import { parseCppDeclaration } from "./cpp-declaration.ts";
import type { Reporter } from "./diagnostics.ts";
import { triggerRoots } from "./dispatch.ts";
import { includedPath } from "./includes.ts";
import { Lexer, type Token, type TokenKind } from "./lexer.ts";
import { inheritsFrom, type Case, type Field, type Operation, type OutlineItem, type Parameter, type Reference, type Specification, type TreeNode } from "./model.ts";
import { checkOption, languageOf, type Language } from "./options.ts";
import { SourceFile, type Location } from "./source.ts";

export type ReadFile = (path: string) => string | undefined;

/** What can be written at the end of a text. */
export type Context =
  | { kind: "none" | "declaration" | "field" | "parameter" | "option" | "literal" | "operation-name" | "type-argument" }
  | { kind: "type" | "node-flag"; used: TokenKind[] }
  | { kind: "parent"; node: string }
  | { kind: "option-value"; option: string; isQuoted: boolean }
  | { kind: "trigger"; operation: string; previous: string[]; start: number };

interface TypeAndName {
  type?: string;
  name?: Token;
}

interface OperationHeader {
  returnType: string;
  name: Token;
  className?: Token;
}

const declarationStarts = new Set<TokenKind>([
  "eof", "identifier", "section", "rest", "%node", "%operation", "%option", "%header", "%output",
  "%both", "%decls", "%end", "%enum", "%common", "%include",
]);
const typeSuffixes = new Set<TokenKind>(["*", "&", "["]);

/** Follows treecc's parse.c, including the order in which names become known. */
export class Parser {
  private readonly spec: Specification;
  private readonly reporter: Reporter;
  private readonly readFile: ReadFile;
  private readonly openFiles: SourceFile[];
  private readonly lexer: Lexer;
  private context?: Context;

  constructor(
    source: SourceFile,
    spec: Specification,
    reporter: Reporter,
    readFile: ReadFile,
    includedFrom: SourceFile[] = [],
  ) {
    this.spec = spec;
    this.reporter = reporter;
    this.readFile = readFile;
    this.openFiles = [...includedFrom, source];
    this.lexer = new Lexer(source, reporter);
  }

  parse(): void {
    this.advance();
    while (!this.at("eof")) this.parseDeclaration();
    this.suggest({ kind: this.lexer.hasTextAfterLastToken ? "declaration" : "none" });
  }

  /** Tells what can be written after the text, once it is parsed. */
  contextAtEnd(): Context {
    const isUnfinishedValue = this.lexer.endsInside === "string" && this.context?.kind === "option-value";
    if (!this.context || (this.lexer.endsInside && !isUnfinishedValue)) return { kind: "none" };
    return this.context;
  }

  /** Records what can be written here if the text ends. The first call wins, since the rest are error recovery. */
  private suggest(context: Context): void {
    if (this.at("eof")) this.context ??= context;
  }

  /** Like `suggest`, where the declaration can also be complete. Then a new line starts another one. */
  private suggestOrEnd(context: Context): void {
    this.suggest(this.lexer.endsOnNewLine ? { kind: "declaration" } : context);
  }

  private parseDeclaration(): void {
    this.lexer.readsCpp17 = this.isCpp17;
    if (this.at("%node", "%enum", "%operation")) this.spec.hasDeclarations = true;
    switch (this.token.kind) {
      case "identifier": return this.parseCases();
      case "%node": return this.parseNode();
      case "%enum": return this.parseEnum();
      case "%operation": return this.parseOperation();
      case "%option": return this.parseOption();
      case "%include": return this.parseInclude();
      case "%header": return this.parseFileName("header filename expected");
      case "%output":
      case "%outdir": return this.parseFileName("output filename expected");
      case "%common": return this.advance();
      case "%both":
      case "%decls":
      case "%end":
      case "section":
      case "rest": return this.parseLiteral();
      default: return this.skipToDeclaration();
    }
  }

  private skipToDeclaration(): void {
    this.reporter.error("syntax", this.here(), "declaration expected");
    do this.advance();
    while (!declarationStarts.has(this.token.kind));
  }

  private parseLiteral(): void {
    while (this.at("%both", "%decls", "%end")) this.advance();
    this.suggest({ kind: "literal" });
    if (this.at("section", "rest")) this.advance();
    else this.syntaxError("literal definition block expected");
  }

  private parseFileName(message: string): void {
    this.advance();
    this.expect("string", message);
  }

  private parseInclude(): void {
    this.advance();
    this.skip("%readonly");
    if (this.at("string")) this.include(this.token.text);
    else this.syntaxError("include filename expected");
    this.advance();
  }

  private include(name: string): void {
    const path = includedPath(this.openFiles.at(-1)!.path, name);
    if (this.openFiles.some((file) => samePath(file.path, path))) {
      this.reporter.error("include", this.here(), `'${path}' includes itself`);
      return;
    }
    const text = this.readFile(path);
    if (text === undefined) {
      this.reporter.error("include", this.here(), `cannot open "${path}"`);
      return;
    }
    new Parser(new SourceFile(path, text), this.spec, this.reporter, this.readFile, this.openFiles).parse();
  }

  private parseOption(): void {
    this.advance();
    this.suggest({ kind: "option" });
    const name = this.token;
    if (!this.expect("identifier", "option name expected")) return;
    this.suggestOrEnd({ kind: "none" });
    const value = this.skip("=") ? this.parseOptionValue(name.text) : undefined;
    this.suggestOrEnd({ kind: "none" });
    const problem = checkOption(name.text, value);
    const location = this.lexer.locate(name);
    if (problem) {
      this.reporter.error("option", location, problem);
      return;
    }
    this.spec.options.push({ name: name.text, location });
    if (name.text === "ptr_name") this.spec.pointerName = value!;
    if (name.text === "kind_type") this.spec.kindType = value!;
    if (name.text === "lang") this.changeLanguage(languageOf(value!), location);
  }

  private parseOptionValue(option: string): string | undefined {
    this.suggest({ kind: "option-value", option, isQuoted: false });
    if (this.lexer.endsInside === "string") this.context ??= { kind: "option-value", option, isQuoted: true };
    if (this.at("identifier", "string")) return this.take().text;
    this.syntaxError("identifier or string expected");
    return undefined;
  }

  private changeLanguage(language: Language, location: Location): void {
    const changesParsing = this.isCpp17 !== (language === "C++17");
    if (changesParsing && this.spec.hasDeclarations) {
      this.reporter.error("option", location, "the language must be selected before the first node, enum or operation");
    } else this.spec.language = language;
  }

  private parseEnum(): void {
    const start = this.take();
    const name = this.token;
    if (!this.expect("identifier", "enumerated type name expected")) return;
    const details = { kind: "enum", isAbstract: true, isTypedef: true, declaration: this.lexer.textFrom(start) } as const;
    this.declareNode(name, undefined, details);
    const item = this.addToOutline("enum", name);
    this.parseEnumBody(name);
    item.fullLocation = this.lexer.locateFrom(start);
  }

  private parseEnumBody(name: Token): void {
    if (!this.at("=")) return this.syntaxError("'=' expected");
    this.advance(true);
    if (!this.expect("{", "'{' expected")) return;
    if (!this.at("identifier")) this.syntaxError("no values were specified for the enumeration");
    this.parseEnumValues(name);
    this.skip(",");
    this.expect("}", "'}' expected");
  }

  private parseEnumValues(parent: Token): void {
    while (this.at("identifier")) {
      const name = this.take();
      this.declareNode(name, parent, { kind: "value", isAbstract: false, isTypedef: false, declaration: name.text });
      this.addToOutline("value", name, "", this.spec.outline.at(-1)!.children);
      if (this.skip(",")) continue;
      if (!this.at("identifier")) return;
      this.syntaxError("',' expected");
    }
  }

  private parseNode(): void {
    const start = this.take();
    const name = this.token;
    if (!this.expect("identifier", "identifier expected")) return;
    this.suggestOrEnd({ kind: "parent", node: name.text });
    const parent = this.at("identifier") ? this.take() : undefined;
    const flags = new Set<TokenKind>();
    this.suggestOrEnd({ kind: "node-flag", used: [] });
    while (this.at("%abstract", "%typedef")) {
      flags.add(this.take().kind);
      this.suggestOrEnd({ kind: "node-flag", used: [...flags] });
    }
    const node = this.declareNode(name, parent, {
      kind: "node",
      isAbstract: flags.has("%abstract"),
      isTypedef: flags.has("%typedef"),
      declaration: this.lexer.textFrom(start),
    });
    if (parent) this.addReference("node", parent);
    const item = this.addToOutline("node", name, parent?.text);
    this.parseNodeBody(node);
    item.fullLocation = this.lexer.locateFrom(start);
  }

  private parseNodeBody(node: TreeNode): void {
    if (!this.at("=")) return;
    this.advance(true);
    if (this.expect("{", "field definition block expected")) this.parseFields(node);
  }

  private parseFields(node: TreeNode): void {
    this.suggest({ kind: "field" });
    while (!this.at("}", "eof")) {
      if (!this.at(";")) this.parseField(node);
      if (this.skip(";")) {
        this.suggest({ kind: "field" });
        continue;
      }
      this.syntaxError("';' expected");
      if (!this.at("identifier", "}")) this.advance();
    }
    this.advance();
  }

  private parseField(node: TreeNode): void {
    const isNocreate = this.skip("%nocreate");
    this.suggest({ kind: "type", used: ["%virtual", "%inline", "%split"] });
    const { type, name } = this.parseTypeAndName("field");
    if (!type || !name) {
      this.syntaxError(type ? "field name expected" : "field declaration expected");
      while (!this.at(";", "}", "identifier", "eof")) this.advance();
      return;
    }
    const value = this.parseDefaultValue("literal code constant expected");
    if (value && !isNocreate) {
      this.reporter.error("syntax", this.lexer.locate(value), "default values can only be specified for '%nocreate' fields");
    }
    this.addToOutline("field", name, type, this.spec.outline.at(-1)!.children);
    this.declareField(node, { name: name.text, type, location: this.lexer.locate(name) });
  }

  private parseDefaultValue(message: string): Token | undefined {
    if (!this.skip("=")) return undefined;
    if (this.at("code")) return this.take();
    this.syntaxError(message);
    return undefined;
  }

  private parseTypeAndName(kind: "field" | "parameter" | "operation"): TypeAndName {
    if (!this.isCpp17) return this.parseSimpleType();
    const { type, name, words, needsTypeArgument } = parseCppDeclaration(this.lexer, this.reporter, kind);
    if (needsTypeArgument) this.suggest({ kind: "type-argument" });
    for (const word of words) this.addReference("node", word);
    return { type, name };
  }

  private parseSimpleType(): TypeAndName {
    if (!this.at("identifier")) {
      this.syntaxError("type name expected");
      return {};
    }
    const words = [this.take()];
    while (this.at("identifier")) words.push(this.take());
    let name = words.length > 1 && !typeSuffixes.has(this.token.kind) ? words.pop() : undefined;
    for (const word of words) this.addReference("node", word);
    const type = words.map(({ text }) => text).join(" ") + this.parseTypeSuffixes();
    if (!name && this.at("identifier")) name = this.take();
    return { type, name };
  }

  private parseTypeSuffixes(): string {
    let suffixes = "";
    while (typeSuffixes.has(this.token.kind)) {
      const { kind } = this.take();
      suffixes += kind === "[" ? "[]" : ` ${kind}`;
      if (kind === "[") this.expect("]", "']' expected");
    }
    return suffixes;
  }

  private parseOperation(): void {
    const start = this.take();
    const isVirtual = this.parseOperationFlags();
    const header = this.parseOperationHeader(isVirtual);
    if (!header) return;
    const location = this.lexer.locate(header.name);
    const parameters = this.parseParameters();
    this.suggestOrEnd({ kind: "none" });
    const declaration = this.lexer.textFrom(start);
    const triggerCount = this.chooseTriggers(parameters, location);
    this.parseOperationDefault(header, isVirtual);
    this.skip(";");
    this.addReference("operation", header.name, true);
    this.addToOutline("operation", header.name, header.returnType).fullLocation = this.lexer.locateFrom(start);
    this.declareOperation({
      name: header.name.text,
      declaration,
      returnType: header.returnType,
      isVirtual: isVirtual && this.checkVirtual(parameters.list, triggerCount, location),
      parameters: parameters.list,
      triggerCount,
      cases: [],
      location,
    });
  }

  private parseOperationFlags(): boolean {
    const flags = new Set<TokenKind>();
    this.suggest({ kind: "type", used: ["%operation"] });
    while (this.at("%virtual", "%inline", "%split")) {
      flags.add(this.take().kind);
      this.suggest({ kind: "type", used: ["%operation", ...flags] });
    }
    if (flags.has("%virtual") && flags.has("%inline")) {
      this.syntaxError("'virtual' and 'inline' cannot be used together");
    }
    return flags.has("%virtual");
  }

  private parseOperationHeader(isVirtual: boolean): OperationHeader | undefined {
    const start = this.token;
    const { type: returnType, name: first } = this.parseTypeAndName("operation");
    if (returnType && this.isCpp17) this.checkByValue(returnType, start);
    if (!returnType || !first) {
      this.syntaxError(returnType ? "operation name expected" : "operation return type expected");
      return undefined;
    }
    if (!this.skip("::")) return this.checkClassName({ returnType, name: first }, isVirtual);
    const name = this.token;
    if (!this.expect("identifier", "operation name expected")) return undefined;
    return this.checkClassName({ returnType, name, className: first }, isVirtual);
  }

  private checkClassName(header: OperationHeader, isVirtual: boolean): OperationHeader {
    if (isVirtual || this.spec.language !== "C#") return header;
    const location = this.lexer.locate(header.name);
    if (!header.className) this.reporter.error("operation", location, "C# requires that a class name be specified");
    else if (header.className.text === header.name.text) {
      this.reporter.error("operation", location, "C# requires different class and operation names");
    }
    return header;
  }

  private parseOperationDefault({ returnType, name }: OperationHeader, isVirtual: boolean): void {
    if (this.at("=")) this.parseDefaultValue("default value expected");
    else if (!isVirtual && !this.isCpp17 && returnType !== "void") {
      this.reporter.error("operation", this.lexer.locate(name), "default value required");
    }
  }

  private parseParameters(): { list: Parameter[]; triggerCount: number } {
    const list: Parameter[] = [];
    let triggerCount = 0;
    if (!this.expect("(", "'(' expected")) return { list, triggerCount };
    this.suggest({ kind: "parameter" });
    while (this.atParameter()) {
      const parameter = this.parseParameter();
      if (parameter.isTrigger) triggerCount++;
      if (parameter.type !== "" && parameter.type !== "void") list.push(parameter);
      if (!this.skip(",")) break;
      this.suggest({ kind: "parameter" });
      if (!this.atParameter()) this.syntaxError("parameter declaration expected");
    }
    this.expect(")", "')' expected");
    return { list, triggerCount };
  }

  private atParameter(): boolean {
    return this.at("identifier", "[") || (this.isCpp17 && this.at("::"));
  }

  private parseParameter(): Parameter {
    const isTrigger = this.skip("[");
    this.suggest({ kind: "parameter" });
    const start = this.token;
    const { type = "", name } = this.parseTypeAndName("parameter");
    if (isTrigger) this.expect("]", "']' expected");
    if (type && this.isCpp17) this.checkByValue(type, start);
    if (!type) this.syntaxError("parameter declaration expected");
    else if (isTrigger && type !== "void") this.checkTriggerType(type, this.lexer.locate(start));
    return { type, name: name?.text, isTrigger };
  }

  private chooseTriggers(parameters: { list: Parameter[]; triggerCount: number }, location: Location): number {
    const [first] = parameters.list;
    if (parameters.triggerCount > 0 || !first) return parameters.triggerCount;
    first.isTrigger = true;
    this.checkTriggerType(first.type, location);
    return 1;
  }

  private checkTriggerType(type: string, location: Location): void {
    const node = this.spec.nodeOfType(type);
    if (!node) this.reporter.error("type", location, `'${type}' is not a valid trigger type`);
    else if (this.spec.usesPointers && node.kind !== "enum" && !type.endsWith(" *")) {
      this.reporter.error("type", location, "trigger types must end in '*'");
    }
  }

  private checkVirtual([first]: Parameter[], triggerCount: number, location: Location): boolean {
    const node = first && this.spec.nodeOfType(first.type);
    const problem = !first
      ? "virtual operations must have at least one parameter"
      : triggerCount !== 1 || !first.isTrigger
        ? "the first parameter of a virtual must be the trigger"
        : node?.kind === "enum" && "cannot use enumerated types as triggers for virtual operations";
    if (problem) this.reporter.error("operation", location, problem);
    return !problem && node !== undefined;
  }

  private declareOperation(operation: Operation): void {
    const previous = this.spec.operations.get(operation.name);
    if (!previous) {
      this.spec.operations.set(operation.name, operation);
      return;
    }
    this.reporter.error("duplicate-name", operation.location, `operation '${operation.name}' is already declared`, [
      { message: "previous declaration here", location: previous.location },
    ]);
  }

  private parseCases(): void {
    let start = this.token;
    while (this.at("identifier")) {
      start = this.token;
      this.parseCase();
      if (this.at("identifier")) {
        this.syntaxError("',' expected");
        continue;
      }
      if (!this.skip(",")) break;
      this.suggest({ kind: "operation-name" });
      if (!this.at("identifier")) this.syntaxError("identifier expected");
    }
    this.expect("code", "code block expected");
    this.spec.outline.at(-1)!.fullLocation = this.lexer.locateFrom(start);
  }

  private parseCase(): void {
    const name = this.take();
    const location = this.lexer.locate(name);
    const operation = this.spec.operations.get(name.text);
    if (!operation) this.reporter.error("unknown-name", location, `operation '${name.text}' is not declared`);
    this.addReference("operation", name);
    const triggers = this.parseCaseTriggers(name);
    const item = this.addToOutline("case", name);
    item.name = `${name.text}(${triggers.map(({ text }) => text).join(", ")})`;
    item.fullLocation = this.lexer.locateFrom(name);
    if (operation) this.addCase(operation, triggers, location);
  }

  private parseCaseTriggers({ text: operation, start }: Token): Token[] {
    const triggers: Token[] = [];
    if (!this.expect("(", "'(' expected")) return triggers;
    this.suggest({ kind: "trigger", operation, previous: [], start });
    while (this.at("identifier")) {
      triggers.push(this.parseCaseTrigger());
      if (!this.skip(",")) {
        if (!this.at(")")) this.syntaxError("',' expected");
        break;
      }
      this.suggest({ kind: "trigger", operation, previous: triggers.map(({ text }) => text), start });
      if (!this.at("identifier")) this.syntaxError("type name expected");
    }
    this.expect(")", "')' expected");
    return triggers;
  }

  private parseCaseTrigger(): Token {
    const name = this.take();
    this.addReference("node", name);
    if (!this.spec.nodes.has(name.text)) {
      this.reporter.error("unknown-name", this.lexer.locate(name), `node type '${name.text}' is not declared`);
    }
    return name;
  }

  private addCase(operation: Operation, names: Token[], location: Location): void {
    const related = [{ message: "operation declared here", location: operation.location }];
    if (names.length !== operation.triggerCount) {
      this.reporter.error("operation", location, "incorrect number of triggers for operation", related);
      return;
    }
    const triggers = names.map(({ text }) => this.spec.nodes.get(text));
    let isValid = triggers.every((node) => node !== undefined);
    triggerRoots(operation, this.spec).forEach((ancestor, index) => {
      const node = triggers[index];
      if (!ancestor || !node || inheritsFrom(node, ancestor)) return;
      isValid = false;
      this.reporter.error(
        "inheritance",
        this.lexer.locate(names[index]),
        `node type '${node.name}' does not inherit from '${ancestor.name}'`,
        related,
      );
    });
    if (isValid) operation.cases.push({ triggers, location } as Case);
  }

  private declareNode(
    name: Token,
    parentName: Token | undefined,
    details: Pick<TreeNode, "kind" | "isAbstract" | "isTypedef" | "declaration">,
  ): TreeNode {
    const parent = parentName && this.findOrAddNode(parentName);
    const node = this.findOrAddNode(name);
    const location = this.lexer.locate(name);
    this.addReference("node", name, true);
    if (node.kind !== "undeclared") {
      this.reporter.error("duplicate-name", location, `node type '${name.text}' is already declared`, [
        { message: "previous declaration here", location: node.location },
      ]);
      return node;
    }
    Object.assign(node, details, { location });
    if (parent) this.connect(node, parent, this.lexer.locate(parentName));
    return node;
  }

  private findOrAddNode(name: Token): TreeNode {
    const existing = this.spec.nodes.get(name.text);
    if (existing) return existing;
    const node: TreeNode = {
      name: name.text,
      declaration: "",
      kind: "undeclared",
      isAbstract: false,
      isTypedef: false,
      inCycle: false,
      children: [],
      fields: [],
      location: this.lexer.locate(name),
    };
    this.spec.nodes.set(node.name, node);
    return node;
  }

  private connect(node: TreeNode, parent: TreeNode, location: Location): void {
    if (inheritsFrom(parent, node)) {
      node.inCycle = true;
      this.reporter.error("inheritance", location, `node type '${node.name}' inherits from itself`);
      return;
    }
    node.parent = parent;
    node.parentLocation = location;
    parent.children.push(node);
  }

  private declareField(node: TreeNode, field: Field): void {
    for (let current: TreeNode | undefined = node; current; current = current.parent) {
      const previous = current.fields.find(({ name }) => name === field.name);
      if (previous) return this.duplicateField(field, previous);
    }
    const inherited = findInChildren(node, field.name);
    if (inherited) this.duplicateField(inherited, field);
    node.fields.push(field);
  }

  private duplicateField(field: Field, previous: Field): void {
    this.reporter.error("duplicate-name", field.location, `field '${field.name}' is already declared`, [
      { message: "previous declaration here", location: previous.location },
    ]);
  }

  private addReference(kind: Reference["kind"], name: Token, isDeclaration = false): void {
    this.spec.references.push({ kind, name: name.text, isDeclaration, location: this.lexer.locate(name) });
  }

  private addToOutline(kind: OutlineItem["kind"], name: Token, detail = "", list = this.spec.outline): OutlineItem {
    const location = this.lexer.locate(name);
    const item: OutlineItem = { kind, name: name.text, detail, location, fullLocation: location, children: [] };
    list.push(item);
    return item;
  }

  private checkByValue(type: string, start: Token): void {
    checkNodeByValue(type, this.lexer.locate(start), this.spec, this.reporter);
  }

  private get isCpp17(): boolean {
    return this.spec.language === "C++17";
  }

  private get token(): Token {
    return this.lexer.token;
  }

  private at(...kinds: TokenKind[]): boolean {
    return kinds.includes(this.token.kind);
  }

  private advance(fields = false): void {
    this.lexer.next(fields);
  }

  private take(): Token {
    const token = this.token;
    this.advance();
    return token;
  }

  private skip(kind: TokenKind): boolean {
    const found = this.at(kind);
    if (found) this.advance();
    return found;
  }

  private expect(kind: TokenKind, message: string): boolean {
    if (this.skip(kind)) return true;
    this.syntaxError(message);
    return false;
  }

  private here(): Location {
    return this.lexer.locate();
  }

  private syntaxError(message: string): void {
    this.suggest({ kind: "none" });
    this.reporter.error("syntax", this.lexer.locateMissing(), message);
  }
}

function findInChildren(node: TreeNode, name: string): Field | undefined {
  for (const child of node.children) {
    const field = child.fields.find((candidate) => candidate.name === name) ?? findInChildren(child, name);
    if (field) return field;
  }
  return undefined;
}

function samePath(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split(/[/\\]/)) {
    if (part === ".." && parts.length > 0 && parts.at(-1) !== "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}
