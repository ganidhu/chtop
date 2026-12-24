import type { Color, TextSpan } from "@zenbu-labs/pixel";

/**
 * Builds one line of text with several colors. A row drawn as a single text
 * node keeps its columns exactly aligned and is much cheaper than a box per cell.
 */
export class Line {
  text = "";
  readonly spans: TextSpan[] = [];
  /** Characters so far. */
  length = 0;
  private bytes = 0;

  add(text: string, color: Color, bold = false): this {
    // The renderer counts span offsets in UTF-8 bytes.
    const end = this.bytes + Buffer.byteLength(text);
    if (end > this.bytes) this.spans.push({ start: this.bytes, end, color, bold });
    this.text += text;
    this.length += text.length;
    this.bytes = end;
    return this;
  }
}
