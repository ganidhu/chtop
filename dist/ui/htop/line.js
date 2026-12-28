"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Line = void 0;
/**
 * Builds one line of text with several colors. A row drawn as a single text
 * node keeps its columns exactly aligned and is much cheaper than a box per cell.
 */
class Line {
    text = "";
    spans = [];
    /** Characters so far. */
    length = 0;
    bytes = 0;
    add(text, color, bold = false) {
        // The renderer counts span offsets in UTF-8 bytes.
        const end = this.bytes + Buffer.byteLength(text);
        if (end > this.bytes)
            this.spans.push({ start: this.bytes, end, color, bold });
        this.text += text;
        this.length += text.length;
        this.bytes = end;
        return this;
    }
}
exports.Line = Line;
