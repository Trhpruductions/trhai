// A small Markdown reader for assistant replies.
//
// This parses to a structure. It never produces HTML, and there is no
// dangerouslySetInnerHTML anywhere downstream — the renderer walks these
// nodes and builds elements. That is the whole reason for the shape: a model
// writes this text, a model can be talked into writing anything, and the
// difference between "renders a link" and "runs a script" should not depend
// on my escaping being airtight. There is nothing to escape if no string is
// ever interpreted as markup.
//
// It is deliberately not a full CommonMark implementation. It covers what a
// local model actually emits when answering a question — fenced code, inline
// code, headings, lists, quotes, emphasis and links — and anything it does
// not recognise falls through as literal text rather than being dropped.
// Silently swallowing input would be worse than rendering it plainly.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; children: Inline[] }
  | { kind: "italic"; children: Inline[] }
  | { kind: "link"; href: string; children: Inline[] };

export type Block =
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: Inline[] }
  | { kind: "code"; language: string | null; text: string }
  /** `start` is the first number of a numbered list that does not begin at 1. A line break inside an item is a "\n" in its text. */
  | { kind: "list"; ordered: boolean; items: Inline[][]; start?: number }
  | { kind: "quote"; children: Inline[] }
  | { kind: "rule" }
  | { kind: "table"; align: TableAlign[]; header: Inline[][]; rows: Inline[][][] };

export type TableAlign = "left" | "center" | "right" | null;

/**
 * Schemes a link may use.
 *
 * An allowlist rather than a blocklist of "javascript:" and friends: the set
 * of dangerous schemes is open-ended (data:, vbscript:, and whatever a
 * browser adds next), while the set of ones worth supporting here is three
 * long. A link with any other scheme keeps its text and loses its href, so
 * the reply still reads correctly and nothing becomes clickable that should
 * not be.
 */
const safeSchemes = ["http://", "https://", "mailto:"];

export function isSafeHref(href: string): boolean {
  const trimmed = href.trim().toLowerCase();
  // A relative link cannot carry a scheme, so it is safe by construction —
  // but "//evil.com" is protocol-relative and is not relative at all.
  if (trimmed.startsWith("//")) return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) return true;
  return safeSchemes.some((scheme) => trimmed.startsWith(scheme));
}

/** Finds the matching closing run of `marker`, or -1. */
function findClosing(text: string, marker: string, from: number): number {
  let index = from;
  for (;;) {
    const found = text.indexOf(marker, index);
    if (found === -1) return -1;
    // An empty span ("**" immediately followed by "**") is not emphasis; it
    // is four literal asterisks, and treating it as emphasis would delete
    // them from the output.
    if (found > from) return found;
    index = found + marker.length;
  }
}

/**
 * Parse the inline span markers inside one line of text.
 *
 * Code is handled before emphasis, deliberately: `**` inside a backtick span
 * is two literal asterisks, and a parser that ran emphasis first would eat
 * them out of the middle of someone's code.
 */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buffer = "";

  const flush = () => {
    if (buffer) {
      out.push({ kind: "text", text: buffer });
      buffer = "";
    }
  };

  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);

    // Inline code first — its contents are literal.
    if (rest.startsWith("`")) {
      const close = findClosing(text, "`", index + 1);
      if (close !== -1) {
        flush();
        out.push({ kind: "code", text: text.slice(index + 1, close) });
        index = close + 1;
        continue;
      }
    }

    // A link: [label](href). The href is checked before it is kept.
    if (rest.startsWith("[")) {
      const closeLabel = text.indexOf("]", index + 1);
      if (closeLabel !== -1 && text[closeLabel + 1] === "(") {
        const closeHref = text.indexOf(")", closeLabel + 2);
        if (closeHref !== -1) {
          const label = text.slice(index + 1, closeLabel);
          const href = text.slice(closeLabel + 2, closeHref);
          flush();
          if (isSafeHref(href)) {
            out.push({ kind: "link", href: href.trim(), children: parseInline(label) });
          } else {
            // The text survives; only the link does. A reply that mentions a
            // javascript: URL should still be readable.
            out.push(...parseInline(label));
          }
          index = closeHref + 1;
          continue;
        }
      }
    }

    for (const [marker, kind] of [["**", "bold"], ["__", "bold"], ["*", "italic"], ["_", "italic"]] as const) {
      if (!rest.startsWith(marker)) continue;
      // An underscore inside a word is part of the word: "search_memory" and "BP_Kat" were shown as
      // "searchmemory" and "BPKat", with what lay between two of them in italics.
      const underscore = marker.startsWith("_");
      if (underscore && letterOrDigit.test(text.slice(0, index).replace(/_+$/, "").slice(-1))) continue;
      let close = findClosing(text, marker, index + marker.length);
      while (underscore && close !== -1 && letterOrDigit.test(text.slice(close).replace(/^_+/, "").slice(0, 1))) {
        close = findClosing(text, marker, close + 1);
      }
      if (close === -1) continue;

      flush();
      out.push({ kind, children: parseInline(text.slice(index + marker.length, close)) });
      index = close + marker.length;
      break;
    }
    // The loop above may have advanced index; re-check before consuming a
    // character, or a matched marker would also be emitted as literal text.
    if (index < text.length && text.slice(index) === rest) {
      buffer += text[index];
      index += 1;
    }
  }

  flush();
  return out;
}

const letterOrDigit = /[\p{L}\p{N}]/u;

const orderedItem = /^(\d+)[.)]\s+(.*)$/;
const unorderedItem = /^[-*+]\s+(.*)$/;
const headingLine = /^(#{1,6})\s+(.*)$/;
/** A line set in under a list item, which is more of that item. A marker or a fence set in is its own thing. */
const detailLine = /^(?: {2,}|\t)\s*(?![-*+]\s|\d+[.)]\s|```)\S/;
const ruleLine = /^\s*([-*_])\s*(\1\s*){2,}$/;
const tableSeparator = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/**
 * Whether `line` and the one after it start a table: a row with a pipe in it,
 * then a row of dashes. The second line is what makes it a table: a sentence
 * that mentions "a | b" is still a sentence.
 */
function startsTable(line: string, next: string | undefined): boolean {
  return line.includes("|") && line.trim() !== "" && next !== undefined && tableSeparator.test(next) && next.includes("-") && next.includes("|");
}

/**
 * The cells of one table row, the same way the document maker reads them: an
 * escaped pipe is a pipe, and a pipe inside inline code is not a column.
 */
function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "\\" && text[at + 1] === "|") { cell += "|"; at += 1; continue; }
    if (text[at] === "`") {
      const end = text.indexOf("`", at + 1);
      if (end > 0) { cell += text.slice(at, end + 1); at = end; continue; }
    }
    if (text[at] === "|") { cells.push(cell.trim()); cell = ""; continue; }
    cell += text[at];
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * Parse a reply into blocks.
 *
 * Written as an explicit line walk rather than a set of regexes over the
 * whole string, because fenced code has to suspend every other rule: a "#"
 * inside a code block is a comment, not a heading, and a parser that finds
 * headings globally will corrupt exactly the content people paste most.
 */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];

  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: "paragraph", children: parseInline(paragraph.join(" ").trim()) });
    paragraph = [];
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flushParagraph();
      const language = trimmed.slice(3).trim();
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        body.push(lines[index]);
        index += 1;
      }
      // An unclosed fence still produces a code block. A model that stops
      // mid-answer should not turn the rest of the reply into prose.
      index += 1;
      blocks.push({ kind: "code", language: language || null, text: body.join("\n") });
      continue;
    }

    if (trimmed === "") {
      flushParagraph();
      index += 1;
      continue;
    }

    if (ruleLine.test(line)) {
      flushParagraph();
      blocks.push({ kind: "rule" });
      index += 1;
      continue;
    }

    const heading = headingLine.exec(trimmed);
    if (heading) {
      flushParagraph();
      blocks.push({
        kind: "heading",
        level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        children: parseInline(heading[2])
      });
      index += 1;
      continue;
    }

    // A table. Until 2026-12-08 there was none here, and a query's rows - or
    // any table a model wrote - showed as one long line of pipes. It ends at
    // the first line without a pipe, so "4 rows." under it stays a sentence.
    if (startsTable(line, lines[index + 1])) {
      flushParagraph();
      const header = splitRow(line);
      const align = splitRow(lines[index + 1]).map((cell): TableAlign => {
        const left = cell.startsWith(":");
        const right = cell.endsWith(":");
        return left && right ? "center" : right ? "right" : left ? "left" : null;
      });
      index += 2;
      const rows: Inline[][][] = [];
      while (index < lines.length && lines[index].trim() !== "" && lines[index].includes("|")) {
        const cells = splitRow(lines[index]);
        // As many cells as the header: a short row is filled, a long one cut.
        rows.push(Array.from({ length: header.length }, (_, column) => parseInline(cells[column] ?? "")));
        index += 1;
      }
      blocks.push({ kind: "table", align: header.map((_, column) => align[column] ?? null), header: header.map((cell) => parseInline(cell)), rows });
      continue;
    }

    if (trimmed.startsWith("> ") || trimmed === ">") {
      flushParagraph();
      const quoted: string[] = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        if (!current.startsWith(">")) break;
        quoted.push(current.replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "quote", children: parseInline(quoted.join(" ").trim()) });
      continue;
    }

    const ordered = orderedItem.exec(trimmed);
    const unordered = unorderedItem.exec(trimmed);
    if (ordered || unordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      const items: string[] = [];

      while (index < lines.length) {
        if (items.length > 0 && detailLine.test(lines[index]) && !startsTable(lines[index], lines[index + 1])) {
          items[items.length - 1] += `\n${lines[index].trim()}`;
          index += 1;
          continue;
        }
        const current = lines[index].trim();
        const nextOrdered = orderedItem.exec(current);
        const nextUnordered = unorderedItem.exec(current);
        // A list ends when the marker style changes, so "1. a" followed by
        // "- b" is two lists rather than one with a wrong number on it.
        if (isOrdered && nextOrdered) items.push(nextOrdered[2]);
        else if (!isOrdered && nextUnordered) items.push(nextUnordered[1]);
        else break;
        index += 1;
      }

      // Numbering that goes on after a list of bullets or a code block is not numbering that starts again.
      const first = ordered ? Number(ordered[1]) : 1;
      blocks.push({ kind: "list", ordered: isOrdered, items: items.map(parseInline), ...(first !== 1 ? { start: first } : {}) });
      continue;
    }

    paragraph.push(trimmed);
    index += 1;
  }

  flushParagraph();
  return blocks;
}

/** The plain text of a parsed reply, for speech and for search. */
export function inlineText(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      if (node.kind === "text" || node.kind === "code") return node.text;
      return inlineText(node.children);
    })
    .join("");
}

/**
 * A reply as it should be read aloud.
 *
 * Without this the voice reads the markup: "asterisk asterisk all asterisk
 * asterisk". Once replies are rendered as formatted text, hearing the raw
 * characters is a plain mismatch between what is on screen and what is said.
 *
 * Code blocks are announced rather than recited. Reading thirty lines of
 * punctuation aloud is useless to a listener, but silently dropping them
 * would be worse — you would not know the answer contained code at all. The
 * line count is said instead, so the listener knows what is on screen.
 *
 * A link is read as its label, not its URL, for the same reason: nobody wants
 * "h t t p s colon slash slash" read out.
 */
export function speakableText(source: string): string {
  const spoken = parseMarkdown(source).map((block) => {
    if (block.kind === "code") {
      const lines = block.text.split("\n").filter((line) => line.trim().length > 0).length;
      const language = block.language ? `${block.language} ` : "";
      if (lines === 0) return "";
      return `(${lines} ${lines === 1 ? "line" : "lines"} of ${language}code)`;
    }
    if (block.kind === "rule") return "";
    // Announced, like code: every cell read aloud in turn is no use to a
    // listener, but the columns and the size say what is on screen.
    if (block.kind === "table") {
      const columns = block.header.map((cell) => inlineText(cell).trim()).filter(Boolean);
      const rows = block.rows.length;
      return `(a table of ${rows} ${rows === 1 ? "row" : "rows"}${columns.length ? `: ${columns.join(", ")}` : ""})`;
    }
    if (block.kind === "list") {
      // Ends each item with a full stop so the voice pauses between them
      // rather than running the whole list into one sentence.
      return block.items
        .map((item) => {
          const text = inlineText(item).trim();
          return /[.!?]$/.test(text) ? text : `${text}.`;
        })
        .join(" ");
    }

    const text = inlineText(block.children).trim();
    // A heading is a sentence of its own; without a stop the voice runs it
    // straight into the paragraph beneath.
    if (block.kind === "heading" && text && !/[.!?:]$/.test(text)) return `${text}.`;
    return text;
  });

  return spoken.filter((part) => part.length > 0).join(" ").replace(/\s+/g, " ").trim();
}
