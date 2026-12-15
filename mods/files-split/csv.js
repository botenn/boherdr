// CSV and TSV text for the table view: parsing, column widths and sorting. No UI here.
// The app kills a script that runs too long in one go (a render can't parse even 3 MB), so the
// long loops work in slices: `pause` is an async function that lets the app run in between.
const SLICE = 6;
function slices(pause) {
  let started = Date.now();
  return { due: () => Date.now() - started > SLICE, rest: async () => { await pause(); started = Date.now(); } };
}

export const isTable = name => /\.(csv|tsv)$/i.test(name);

// Tabs for .tsv. A .csv uses whichever of comma, semicolon or tab its first line has most of.
export function delimiter(name, text) {
  if (/\.tsv$/i.test(name)) return "\t";
  const end = text.indexOf("\n"), line = end < 0 ? text : text.slice(0, end);
  const count = d => line.split(d).length;
  return [",", ";", "\t"].reduce((best, d) => count(d) > count(best) ? d : best);
}

// One record that has quotes, from `start`: its cells and where the next record starts, or null
// when a quoted cell never closes. A quote only opens a cell at the cell's start.
function quoted(text, start, sep) {
  const cells = [];
  for (let at = start; ;) {
    let cell = "";
    if (text[at] === '"') {
      for (at++; ;) {
        const close = text.indexOf('"', at);
        if (close < 0) return null;
        cell += text.slice(at, close);
        at = close + 1;
        if (text[at] !== '"') break;
        cell += '"'; at++;
      }
    }
    const end = text.indexOf("\n", at), stop = end < 0 ? text.length : end, rest = text.slice(at, stop), next = rest.indexOf(sep);
    if (next >= 0) { cells.push(cell + rest.slice(0, next)); at += next + 1; continue; }
    cells.push((cell + rest).replace(/\r$/, ""));
    return { cells, next: stop + 1 };
  }
}

// Records as arrays of cells. Blank lines are skipped; `numbers` keeps each record's place in the file.
export async function parse(text, sep, pause) {
  const rows = [], numbers = [], slice = slices(pause);
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0, number = 0, columns = 0, unclosed = false;
  while (at < text.length) {
    const end = text.indexOf("\n", at), stop = end < 0 ? text.length : end;
    let line = text.slice(at, stop), cells;
    if (++number % 64 === 0 && slice.due()) await slice.rest();
    const record = !unclosed && line.includes('"') ? quoted(text, at, sep) : undefined;
    if (record) { cells = record.cells; at = record.next; }
    else {
      // After one quote that never closes, the rest of the file is read line by line.
      if (record === null) unclosed = true;
      if (line.endsWith("\r")) line = line.slice(0, -1);
      at = stop + 1;
      if (!line) continue;
      cells = line.split(sep);
    }
    rows.push(cells); numbers.push(number);
    if (cells.length > columns) columns = cells.length;
  }
  return { rows, numbers, columns };
}

// The first record is the header. `order` lists the data records (indexes into rows) as shown.
export async function table(name, text, pause) {
  const { rows, numbers, columns } = await parse(text, delimiter(name, text), pause);
  // Widths come from about 300 rows spread over the whole file.
  const widths = [], step = Math.max(1, Math.floor(rows.length / 300));
  for (let c = 0; c < columns; c++) {
    let chars = (rows[0][c] ?? "").length + 2;
    for (let r = 1; r < rows.length; r += step) chars = Math.max(chars, (rows[r][c] ?? "").length);
    widths.push(Math.min(280, Math.max(48, Math.round(chars * 7.2) + 20)));
  }
  return { text, rows, numbers, columns, widths, sort: null, order: fileOrder(rows) };
}

const fileOrder = rows => Array.from({ length: Math.max(0, rows.length - 1) }, (_, i) => i + 1);

// "1,234", "$5" and "12%" count as numbers; anything else is NaN.
const number = text => {
  const plain = text.trim().replace(/^([-+]?)\$/, "$1").replace(/%$/, "").replace(/,(?=\d{3}(\D|$))/g, "");
  return plain === "" ? NaN : Number(plain);
};

// sort: { column, down } or null for file order. Blank cells go last either way. Returns the new order.
export async function sorted(data, sort, pause) {
  const order = fileOrder(data.rows);
  if (!sort) return order;
  const slice = slices(pause), text = [""], values = [NaN];
  let numeric = true;
  for (let r = 1; r < data.rows.length; r++) {
    text.push((data.rows[r][sort.column] ?? "").trim()); values.push(number(text[r]));
    if (text[r] !== "" && Number.isNaN(values[r])) numeric = false;
    if (r % 64 === 0 && slice.due()) await slice.rest();
  }
  const keys = numeric ? values : text;
  if (!numeric) for (let r = 1; r < keys.length; r++) {
    keys[r] = keys[r].toLowerCase();
    if (r % 64 === 0 && slice.due()) await slice.rest();
  }
  const way = sort.down ? -1 : 1;
  const compare = (a, b) => {
    if (text[a] === "" || text[b] === "") return text[a] === text[b] ? a - b : text[a] === "" ? 1 : -1;
    return keys[a] < keys[b] ? -way : keys[a] > keys[b] ? way : a - b;
  };
  // A merge sort, because one call of the built-in sort cannot pause: short runs, then merged in pairs.
  const RUN = 128;
  let from = [];
  for (let at = 0; at < order.length; at += RUN) {
    for (const r of order.slice(at, at + RUN).sort(compare)) from.push(r);
    if (slice.due()) await slice.rest();
  }
  for (let size = RUN; size < from.length; size *= 2) {
    const to = [];
    for (let at = 0; at < from.length; at += size * 2) {
      const middle = Math.min(at + size, from.length), end = Math.min(at + size * 2, from.length);
      let a = at, b = middle;
      while (a < middle || b < end) {
        to.push(b >= end || (a < middle && compare(from[a], from[b]) <= 0) ? from[a++] : from[b++]);
        if (to.length % 256 === 0 && slice.due()) await slice.rest();
      }
    }
    from = to;
  }
  return from;
}
