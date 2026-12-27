export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  file: string;
  range: Range;
}

export class SourceFile {
  readonly path: string;
  readonly text: string;
  private readonly lineStarts: number[];

  constructor(path: string, text: string) {
    this.path = path;
    this.text = text;
    this.lineStarts = [0, ...[...text.matchAll(/\r\n|\r|\n/g)].map((match) => match.index + match[0].length)];
  }

  locate(start: number, end: number): Location {
    return { file: this.path, range: { start: this.position(start), end: this.position(end) } };
  }

  /** Positions ignore the byte order mark, as editors do. */
  private position(offset: number): Position {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    const hiddenCharacters = low === 0 && offset > 0 && this.text.startsWith("\uFEFF") ? 1 : 0;
    return { line: low, character: offset - this.lineStarts[low] - hiddenCharacters };
  }
}
