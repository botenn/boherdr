// Fuzzy matching of file paths. No UI here.

export const entry = path => ({ path, lower: path.toLowerCase(), nameAt: path.lastIndexOf("/") + 1 });

// Words are matched separately and in any order; every one has to match.
export const words = query => query.toLowerCase().split(/\s+/).filter(Boolean);

function follows(word, text, at) {
  for (const c of word) {
    at = text.indexOf(c, at) + 1;
    if (!at) return false;
  }
  return true;
}

const starts = (path, i) => i === 0 || "/-_. ".includes(path[i - 1])
  || (path[i] >= "A" && path[i] <= "Z" && path[i - 1] >= "a" && path[i - 1] <= "z");

// The word as one piece: in the file name (3000 up), else anywhere in the path (2000 up). Null if it is not.
function whole(word, { path, lower, nameAt }) {
  let at = lower.indexOf(word, nameAt), inName = at >= 0;
  if (!inName) at = lower.indexOf(word);
  if (at < 0) return null;
  // Prefer an occurrence that starts a word over the first one.
  for (let next = at; next >= 0; next = lower.indexOf(word, next + 1)) if (starts(path, next)) { at = next; break; }
  let score = (inName ? 3000 : 2000) + (starts(path, at) ? 150 : 0);
  if (inName) {
    const name = lower.slice(nameAt), dot = name.lastIndexOf(".");
    if (at === nameAt) score += 200;
    if (name === word) score += 500;
    else if (dot > 0 && name.slice(0, dot) === word) score += 400;
    score += 100 * word.length / name.length;
  }
  return { score, at };
}

// The word's letters in order with gaps: the best placement, favouring runs, starts of words and
// the file name. Returns the score, or fills `places` if it is given.
function loose(word, { path, lower, nameAt }, places) {
  const n = lower.length, m = word.length, from = places ? [] : null;
  let before = null;
  for (let i = 0; i < m; i++) {
    const row = new Array(n).fill(-Infinity), back = places ? new Array(n).fill(-1) : null;
    let best = -Infinity, bestAt = -1;
    for (let j = i; j < n; j++) {
      // best: the top score of the letters so far that ends before j - 1.
      if (before && j >= 2 && before[j - 2] > best) { best = before[j - 2]; bestAt = j - 2; }
      if (lower[j] !== word[i]) continue;
      const own = (starts(path, j) ? 9 : 0) + (j >= nameAt ? 2 : 0);
      if (!before) { row[j] = own; continue; }
      const run = before[j - 1] + 8, jump = best - 3;
      row[j] = own + Math.max(run, jump);
      if (back) back[j] = run >= jump ? j - 1 : bestAt;
    }
    before = row; from?.push(back);
  }
  let end = 0;
  for (let j = 1; j < n; j++) if (before[j] > before[end]) end = j;
  // Letters that all fit in the file name beat any that need the folders.
  if (!places) return 1000 + before[end] + (follows(word, lower, nameAt) ? 40 : 0);
  for (let i = m - 1, j = end; i >= 0; i--) { places.push(j); j = from[i][j]; }
}

// The places in the path that the words matched, for drawing.
export function places(query, file) {
  const out = new Set();
  for (const word of words(query)) {
    const hit = whole(word, file);
    if (hit) for (let i = 0; i < word.length; i++) out.add(hit.at + i);
    else if (follows(word, file.lower, 0)) { const at = []; loose(word, file, at); at.forEach(i => out.add(i)); }
  }
  return out;
}

const order = (a, b) => b.score - a.score || a.file.path.length - b.file.path.length || (a.file.path < b.file.path ? -1 : 1);

// The best `limit` files for the query, best first, as { shown, matched }. `matched` is every file
// that matches: a longer query that starts with this one can search only those. `recent` (a Set of
// paths) wins ties. Placing letters is slow, so at most MOST loose matches get it, names first.
// Returns null when `pause`, awaited every few files, says that the search is out of date.
const MOST = 2000;
export async function search(files, query, { pause, recent = new Set(), limit = 100 }) {
  const list = words(query), matched = [], inName = [], rest = [];
  let top = [], worst = -Infinity;
  const keep = (file, score) => {
    if (recent.has(file.path)) score += 60;
    if (score < worst) return;
    top.push({ file, score });
    if (top.length >= limit * 4) { top = top.sort(order).slice(0, limit); worst = top[limit - 1].score; }
  };
  for (let i = 0; i < files.length; i++) {
    if (i % 64 === 0 && !await pause()) return null;
    const file = files[i];
    if (!list.every(word => follows(word, file.lower, 0))) continue;
    matched.push(file);
    let score = 0;
    for (const word of list) {
      const hit = whole(word, file);
      if (!hit) { score = null; break; }
      score += hit.score;
    }
    if (score !== null) keep(file, score);
    else (list.every(word => follows(word, file.lower, file.nameAt)) ? inName : rest).push(file);
  }
  const some = inName.concat(rest);
  for (let i = 0; i < some.length && i < MOST; i++) {
    if (i % 4 === 0 && !await pause()) return null;
    keep(some[i], list.reduce((sum, word) => sum + (whole(word, some[i])?.score ?? loose(word, some[i])), 0));
  }
  return { shown: top.sort(order).slice(0, limit).map(hit => hit.file), matched };
}
