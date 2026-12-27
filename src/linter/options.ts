export const languageNames = ["C++", "C", "Java", "C#", "Ruby", "PHP", "Python"] as const;

export type Language = (typeof languageNames)[number];

const languages: Record<string, Language> = {
  c: "C", C: "C",
  "c++": "C++", "C++": "C++",
  java: "Java", Java: "Java",
  "c#": "C#", "C#": "C#", csharp: "C#",
  ruby: "Ruby", Ruby: "Ruby",
  php: "PHP", PHP: "PHP",
  python: "Python", Python: "Python",
};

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
};

function isNumber(value: string): boolean {
  return /^[0-9]+$/.test(value);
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
  return values[name](value) ? undefined : `invalid value for option '${name}'`;
}
