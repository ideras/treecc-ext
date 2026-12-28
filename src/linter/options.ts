const languageNames = ["C++", "C++17", "C", "Java", "C#", "Ruby", "PHP", "Python"] as const;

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

const ownershipModes = ["unique", "shared"];

export interface Option {
  /** Checks the value. Options without it don't take one. */
  accepts?: (value: string) => boolean;
  /** Values to suggest. */
  values?: readonly string[];
  /** Whether C++17 is the only language that supports the option, or the one that doesn't. */
  cpp17?: "only" | "never";
  documentation: string;
}

export const options: Record<string, Option> = {
  lang: {
    accepts: (value) => Object.hasOwn(languages, value),
    values: languageNames,
    documentation: "Output language. The default is C. `C++17` must be selected before the first node, enum or operation.",
  },
  ownership: {
    accepts: (value) => ownershipModes.includes(value),
    values: ownershipModes,
    cpp17: "only",
    documentation: "Chooses what `ptr<T>` means: `std::unique_ptr` for `unique` or `std::shared_ptr` for `shared`. Only for C++17. The default is `unique`.",
  },
  ptr_name: {
    accepts: isName,
    cpp17: "only",
    documentation: "Name to use instead of `ptr`. Only for C++17.",
  },
  kind_type: {
    accepts: isName,
    cpp17: "only",
    documentation: "Name to use instead of `Kind`, the generated type that lists the kinds of nodes. Only for C++17.",
  },
  track_lines: { documentation: "Saves the file name and line number in each node. (default)" },
  no_track_lines: { documentation: "Doesn't save the file name and line number in each node." },
  reentrant: { documentation: "Keeps the state in an object instead of global variables." },
  no_reentrant: {
    cpp17: "never",
    documentation: "Uses global state. (default)",
  },
  namespace: {
    accepts: isAnything,
    documentation: "Namespace for the generated code.",
  },
  package: {
    accepts: isAnything,
    documentation: "Same as `namespace`.",
  },
  prefix: {
    accepts: isAnything,
    documentation: "Prefix to use instead of `yy`.",
  },
  state_type: {
    accepts: isAnything,
    documentation: "Name of the state class. The default is `YYNODESTATE`.",
  },
  base_type: {
    accepts: isAnything,
    documentation: "Base class of the root node. The default is none.",
  },
  base: {
    accepts: isNumber,
    documentation: "First number used to identify node types. The default is 1.",
  },
  singletons: { documentation: "Creates only one instance of each node without fields. It needs `no_track_lines`. (default)" },
  no_singletons: { documentation: "Always creates new instances." },
  force: { documentation: "Writes the output files even if they haven't changed." },
  no_force: { documentation: "Writes only the output files that changed. (default)" },
  virtual_factory: {
    cpp17: "never",
    documentation: "Makes the functions that create nodes virtual.",
  },
  no_virtual_factory: { documentation: "Doesn't make the functions that create nodes virtual. (default)" },
  abstract_factory: {
    cpp17: "never",
    documentation: "Makes the functions that create nodes abstract, so you must implement them.",
  },
  no_abstract_factory: { documentation: "Implements the functions that create nodes. (default)" },
  kind_in_node: { documentation: "Saves the node's kind in each node. (default)" },
  kind_in_vtable: { documentation: "Saves the node's kind in its method table. Only C uses it." },
  print_lines: { documentation: "Writes `#line` directives, so compiler errors point to the `.tc` file. (default)" },
  no_print_lines: { documentation: "Doesn't write `#line` directives, so compiler errors point to the generated file." },
  strip_filenames: { documentation: "Writes file names without folders in `#line` directives." },
  no_strip_filenames: { documentation: "Writes complete paths in `#line` directives. (default)" },
  allocator: {
    cpp17: "never",
    documentation: "Uses treecc's memory allocator. (default)",
  },
  no_allocator: {
    cpp17: "never",
    documentation: "Doesn't use treecc's memory allocator, so you can provide your own.",
  },
  gc_allocator: {
    cpp17: "never",
    documentation: "Uses the libgc garbage collector.",
  },
  no_gc_allocator: { documentation: "Doesn't use the libgc garbage collector. (default)" },
  block_size: {
    accepts: isNumber,
    cpp17: "never",
    documentation: "Size of the memory blocks used to create nodes.",
  },
  internal_access: { documentation: "Makes the classes internal. Only C# uses it." },
  public_access: { documentation: "Makes the classes public. Only C# uses it. (default)" },
};

function isAnything(): boolean {
  return true;
}

function isNumber(value: string): boolean {
  return /^[0-9]+$/.test(value);
}

function isName(value: string): boolean {
  return /^[A-Za-z_]\w*$/.test(value);
}

export function languageOf(value: string): Language {
  return languages[value];
}

export function checkOption(name: string, value: string | undefined): string | undefined {
  if (!Object.hasOwn(options, name)) return `unknown option '${name}'`;
  const { accepts } = options[name];
  if (!accepts) return value === undefined ? undefined : `option '${name}' does not take a value`;
  if (value === undefined) return `option '${name}' requires a value`;
  if (name === "ownership" && value === "arena") return "'arena' is not implemented yet for option 'ownership'";
  return accepts(value) ? undefined : `invalid value for option '${name}'`;
}

/** Checks an option against the language that the whole specification uses. */
export function checkOptionLanguage(name: string, language: Language): string | undefined {
  const { cpp17 } = options[name];
  if (language === "C++17" && cpp17 === "never") return `option '${name}' is not supported for C++17`;
  if (language !== "C++17" && cpp17 === "only") return `option '${name}' is only supported for C++17`;
  return undefined;
}
