import { dirname, resolve } from "node:path";
import { listIncludes } from "../linter/includes.ts";
import { SourceFile } from "../linter/source.ts";

/** Knows which files include which, to find the root files that treecc would receive. */
export class IncludeGraph {
  private readonly includes = new Map<string, string[]>();

  update(path: string, text: string): void {
    const names = listIncludes(new SourceFile(path, text));
    this.includes.set(path, names.map((name) => resolve(dirname(path), name)));
  }

  remove(path: string): void {
    this.includes.delete(path);
  }

  /** Finds the specifications a file belongs to, each one as its list of root files. */
  specificationsOf(path: string, configured: string[][]): string[][] {
    const ancestors = this.ancestorsOf(path);
    const matching = configured.filter((roots) => roots.some((root) => ancestors.has(root)));
    if (matching.length > 0) return matching;
    const roots = [...ancestors].filter((file) => this.includersOf(file).length === 0);
    return roots.length > 0 ? roots.map((root) => [root]) : [[path]];
  }

  private ancestorsOf(path: string): Set<string> {
    const found = new Set([path]);
    for (const file of found) {
      for (const includer of this.includersOf(file)) found.add(includer);
    }
    return found;
  }

  private includersOf(path: string): string[] {
    return [...this.includes].filter(([, included]) => included.includes(path)).map(([file]) => file);
  }
}
