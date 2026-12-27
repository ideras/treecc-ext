export const languageNames = ["C++", "C++17", "C", "Java", "C#", "Ruby", "PHP", "Python"] as const;

export type Language = (typeof languageNames)[number];

const languages: Record<string, Language> = {
  c: "C", C: "C",
  "c++": "C++", "C++": "C++",
  "c++17": "C++17", "C++17": "C++17",
  java: "Java", Java: "Java",
  "c#": "C#", "C#": "C#", csharp: "C#",
  ruby: "Ruby", Ruby: "Ruby",
  php: "PHP", PHP: "PHP",
  python: "Python", Python: "Python",
};

export const ownershipModes = ["unique", "shared"];

const onlyCpp17 = new Set(["ownership", "ptr_name", "kind_type"]);
const notCpp17 = new Set([
  "no_reentrant", "virtual_factory", "abstract_factory", "block_size", "allocator", "no_allocator", "gc_allocator",
]);

const flags = new Set([
  "track_lines", "no_track_lines", "singletons", "no_singletons", "reentrant", "no_reentrant",
  "force", "no_force", "virtual_factory", "no_virtual_factory", "abstract_factory",
  "no_abstract_factory", "kind_in_node", "kind_in_vtable", "strip_filenames", "no_strip_filenames",
  "print_lines", "no_print_lines", "internal_access", "public_access", "allocator", "no_allocator",
  "gc_allocator", "no_gc_allocator",
]);

const values: Record<string, (value: string) => boolean> = {
  prefix: () => true,
  state_type: () => true,
  namespace: () => true,
  package: () => true,
  base_type: () => true,
  base: isNumber,
  block_size: isNumber,
  lang: (value) => Object.hasOwn(languages, value),
  ownership: (value) => ownershipModes.includes(value),
  ptr_name: isName,
  kind_type: isName,
};

function isNumber(value: string): boolean {
  return /^[0-9]+$/.test(value);
}

function isName(value: string): boolean {
  return /^[A-Za-z_]\w*$/.test(value);
}

export const optionNames = [...flags, ...Object.keys(values)];

export function needsValue(option: string): boolean {
  return Object.hasOwn(values, option);
}

export function languageOf(value: string): Language {
  return languages[value];
}

export function checkOption(name: string, value: string | undefined): string | undefined {
  if (flags.has(name)) return value === undefined ? undefined : `option '${name}' does not take a value`;
  if (!Object.hasOwn(values, name)) return `unknown option '${name}'`;
  if (value === undefined) return `option '${name}' requires a value`;
  if (name === "ownership" && value === "arena") return "'arena' is not implemented yet for option 'ownership'";
  return values[name](value) ? undefined : `invalid value for option '${name}'`;
}

/** Checks an option against the language that the whole specification uses. */
export function checkOptionLanguage(name: string, language: Language): string | undefined {
  if (language === "C++17" && notCpp17.has(name)) return `option '${name}' is not supported for C++17`;
  if (language !== "C++17" && onlyCpp17.has(name)) return `option '${name}' is only supported for C++17`;
  return undefined;
}
