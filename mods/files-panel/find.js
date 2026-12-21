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

const FENCE = /^\s*(`{3,}|~{3,})/, HEADING = /^#{1,6}\s/, TITLE = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/, DEFINITION = /^ {0,3}\[[^\[\]]+\]:\s*\S/;

// A Markdown text cut before its headings into at most 300 pieces, so that the preview can scroll to
// one: [{ text, length, heads }]. Each is rendered on its own, so each gets the link definitions
// after its first `length` characters, which are the ones to search. `heads` has the piece's
// headings, { offset, title }: the first is at 0, except in the first and the last piece.
export function sections(text) {
  const starts = [0], heads = [[]], definitions = [];
  let at = 0, fence = null;
  for (const line of text.split("\n")) {
    const mark = FENCE.exec(line)?.[1], head = !fence && !mark && TITLE.exec(line);
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/.test(line)) fence = null; }
    else if (mark) fence = mark;
    else if (DEFINITION.test(line)) definitions.push(line);
    else if (head) {
      if (HEADING.test(line) && at > starts[starts.length - 1] && starts.length < 300) { starts.push(at); heads.push([]); }
      heads[heads.length - 1].push({ offset: at - starts[starts.length - 1], title: head[1] });
    }
    at += line.length + 1;
  }
  const tail = definitions.length && starts.length > 1 ? "\n\n" + definitions.join("\n") + "\n" : "";
  return starts.map((start, i) => {
    const body = text.slice(start, starts[i + 1]);
    return { text: body + tail, length: body.length, heads: heads[i] };
  });
}

// The name that a link to a heading uses for it, made the way GitHub does: "Check the work" is
// "check-the-work".
const slug = title => title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^<>]*>/g, "").toLowerCase()
  .replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

// Where the links of a Markdown text can go, in the pieces that sections() made: its headings by
// name, the second of a name with -1 after it, and HTML tags by their id or name. Names are in
// small letters. Each is { chunk, offset }.
export function anchors(list) {
  const out = new Map(), seen = new Map();
  list.forEach((piece, chunk) => {
    for (const { offset, title } of piece.heads ?? []) {
      const name = slug(title), count = seen.get(name) ?? 0;
      seen.set(name, count + 1);
      const id = count ? `${name}-${count}` : name;
      if (!out.has(id)) out.set(id, { chunk, offset });
    }
  });
  list.forEach((piece, chunk) => {
    if (piece.text) for (const m of piece.text.slice(0, piece.length).matchAll(/<[a-z][^<>]{0,400}?\s(?:id|name)\s*=\s*["']?([^"'\s<>]+)/gi)) {
      if (!out.has(m[1].toLowerCase())) out.set(m[1].toLowerCase(), { chunk, offset: m.index });
    }
  });
  return out;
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
