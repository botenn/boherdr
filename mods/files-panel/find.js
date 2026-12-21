// Find in the preview: where the find bar's text is in a file's text, in a table's cells and in
// rendered Markdown. No UI here. Letter case is ignored.
export const MAX_HITS = 2000;
const pattern = (query, flags) => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);

// The color behind a hit; the one that Next and Previous are at is stronger.
export const lit = (t, current) => t.ansi3 + (current ? "90" : "40");

// Hits in a text, as { start, end } (UTF-16 offsets) plus `extra`, added to `out`.
export function textHits(text, query, out = [], extra) {
  const re = pattern(query, "gi");
  for (let m; out.length < MAX_HITS && (m = re.exec(text));) out.push({ ...extra, start: m.index, end: m.index + m[0].length });
  return out;
}

// Hits in a source text that main.js cut into lines: each also has its `line` and its place in
// it, `from` and `to`. `marks` has each line's hits.
export function lineHits({ text, starts }, query) {
  const hits = textHits(text, query), marks = new Map();
  let line = 0;
  for (const hit of hits) {
    while (line + 1 < starts.length && starts[line + 1] <= hit.start) line++;
    Object.assign(hit, { line, from: hit.start - starts[line], to: hit.end - starts[line] });
    if (marks.has(line)) marks.get(line).push(hit); else marks.set(line, [hit]);
  }
  return { hits, marks };
}

// Hits in rendered Markdown: each is in one of the pieces that sections() made, { chunk, start, end }.
export function chunkHits(list, query) {
  const out = [];
  list.forEach((chunk, i) => { if (chunk.text) textHits(chunk.text.slice(0, chunk.length), query, out, { chunk: i }); });
  return out;
}

// Hits in a table (csv.js), in the order shown, the header first: { row, column, index }, where
// `index` is the row's place in `data.order` (-1 for the header). `marks` has each row's hit columns.
// `pause` lets the app run in between, as in csv.js.
export async function cellHits(data, query, pause) {
  const re = pattern(query, "i"), hits = [], marks = new Map(), order = data.order;
  await pause(); // A task runs inside the render up to its first await.
  let since = Date.now();
  for (let i = -1; i < order.length && hits.length < MAX_HITS; i++) {
    const r = i < 0 ? 0 : order[i], row = data.rows[r];
    for (let c = 0; c < row.length; c++) if (re.test(row[c])) {
      hits.push({ row: r, column: c, index: i });
      if (marks.has(r)) marks.get(r).push(c); else marks.set(r, [c]);
    }
    if (i % 64 === 0 && Date.now() - since > 6) { await pause(); since = Date.now(); }
  }
  return { hits, marks };
}

const FENCE = /^\s*(`{3,}|~{3,})/, HEADING = /^#{1,6}\s/, DEFINITION = /^ {0,3}\[[^\[\]]+\]:\s*\S/;

// A Markdown text cut before headings into at most 300 pieces of 1,500 characters or more, so that
// the preview can scroll to one: [{ text, length }]. Each is rendered on its own, so each gets the
// link definitions after its first `length` characters, which are the ones to search.
export function sections(text) {
  const bodies = [], definitions = [];
  let start = 0, at = 0, fence = null;
  for (const line of text.split("\n")) {
    const mark = FENCE.exec(line)?.[1];
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/.test(line)) fence = null; }
    else if (mark) fence = mark;
    else if (DEFINITION.test(line)) definitions.push(line);
    else if (HEADING.test(line) && at - start >= 1500 && bodies.length < 299) { bodies.push(text.slice(start, at)); start = at; }
    at += line.length + 1;
  }
  bodies.push(text.slice(start));
  const tail = definitions.length && bodies.length > 1 ? "\n\n" + definitions.join("\n") + "\n" : "";
  return bodies.map(body => ({ text: body + tail, length: body.length }));
}

// About how far down its rendered text an offset is, from 0 to 1: counted in lines, a long one as
// the lines that it wraps to at `columns` characters, a blank one as half.
export function depth(text, offset, columns) {
  let before = 0, all = 0, at = 0;
  for (const line of text.split("\n")) {
    const weight = line.trim() ? Math.ceil(line.length / columns) : 0.5;
    if (at + line.length < offset) before += weight;
    all += weight; at += line.length + 1;
  }
  return all ? before / all : 0;
}
