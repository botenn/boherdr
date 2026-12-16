// Pictures for the Files panel: which files are pictures, where a Markdown text shows them, and
// getting them to a place the app can draw from. No UI here (picture.js draws).
import { appHome, exec } from "herdr";

const IMAGE = /\.(png|jpe?g|jfif|gif|webp|bmp|ico|tiff?|svg)$/i;
export const isImage = name => IMAGE.test(name);
export const isSvg = name => /\.svg$/i.test(name);

// image() only reads files in the app's folder, but follows links there, up to 16 MiB. So each
// picture gets a link in this folder. The name has the file's time and size in it, because the app
// keeps a decoded picture by name. Nothing under data/ reloads a mod.
const folder = () => `${appHome()}/data/files-split-images`;
const LIMIT = 16 * 1024 * 1024;
const LINK = `d=$1; shift; mkdir -p "$d" || exit 1
for p; do
  s=$(stat -Lc %Y-%s -- "$p" 2>/dev/null || stat -Lf %m-%z -- "$p" 2>/dev/null)
  if ! [ -f "$p" ] || ! [ -r "$p" ] || [ -z "$s" ]; then printf 'missing\\0'
  elif [ "\${s##*-}" -gt ${LIMIT} ]; then printf 'large\\0'
  else n=$(printf %s "$p" | cksum | tr ' ' -)-$s.\${p##*.}; ln -sfn -- "$p" "$d/$n" && printf 'ok %s\\0' "$n" || printf 'missing\\0'; fi
done`;
// A picture on another machine is copied here first, and named by its content.
const COPY = `d=$1; on=$2; shift 2; mkdir -p "$d" || exit 1
for p; do
  t=$(mktemp "$d/part.XXXXXX") || exit 1
  if ! hc exec --on "$on" -- head -c ${LIMIT + 1} "$p" >"$t" 2>/dev/null; then rm -f "$t"; printf 'missing\\0'
  elif [ "$(wc -c <"$t")" -gt ${LIMIT} ]; then rm -f "$t"; printf 'large\\0'
  else n=$(cksum <"$t" | tr ' ' -).\${p##*.}; mv -f "$t" "$d/$n"; printf 'ok %s\\0' "$n"; fi
done`;

// For each path, what image() takes as { src }, or { error }.
export async function pictureFiles(paths, on) {
  if (!paths.length) return [];
  const r = on ? await exec("sh", ["-c", COPY, "files", folder(), on, ...paths], { timeout: 120000 })
    : await exec("sh", ["-c", LINK, "files", folder(), ...paths]);
  if (r.code !== 0) throw new Error(r.stderr || "Cannot read this picture");
  const out = r.stdout.split("\0");
  return paths.map((_, i) => out[i]?.startsWith("ok ") ? { src: `data/files-split-images/${out[i].slice(3)}` }
    : { error: out[i] === "large" ? "Picture is over 16 MiB" : "Picture not found" });
}

// Links and copies not used for a week.
export const dropOldPictures = () => exec("find", [folder(), "-type", "l", "-mtime", "+7", "-delete", "-o", "-type", "f", "-mtime", "+7", "-delete"]).catch(() => null);

// The file a Markdown picture names, as an absolute path, or null when it is not a local picture.
export function picturePath(src, document) {
  let path = src.trim();
  if (/^file:\/\//i.test(path)) path = path.replace(/^file:\/\/(localhost)?/i, "");
  else if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return null;
  path = path.replace(/[?#].*$/, "");
  try { path = decodeURIComponent(path); } catch {}
  if (!isImage(path)) return null;
  const parts = [];
  for (const part of (path.startsWith("/") ? path : `${document.slice(0, document.lastIndexOf("/"))}/${path}`).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return "/" + parts.join("/");
}

const DEST = String.raw`\(\s*(<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)`;
const ALT = String.raw`!\[([^\[\]]{0,1000})\]`;
// [![alt](src)](link), ![alt](src), ![alt][ref] or ![ref], <img …>
const PICTURE = new RegExp(`\\[${ALT}${DEST}\\]${DEST}|${ALT}${DEST}|${ALT}(?:\\[([^\\[\\]]{0,1000})\\])?|<img\\b[^<>]{0,4000}>`, "gi");
const DEFINITION = /^ {0,3}\[([^\[\]]+)\]:\s*(<[^<>]*>|\S+)/;
const FENCE = /^\s*(`{3,}|~{3,})/, LIST = /^\s*([-*+]|\d{1,9}[.)])(\s|$)/;
const HEADING = /^ {0,3}#{1,6}\s|^\s*<h[1-6]\b/i, KEPT = /^\s*(>|<(table|ul|ol|dl|details|blockquote|pre)\b)/i;
const TABLE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-*:?\s*)+$/;

// The text as blocks, { kind, text }: "code", "list", "heading", "kept" (tables, quotes) or "text".
async function blocks(text, pause) {
  const out = [];
  let lines = [], kind = null, blank = false, fence = null;
  const flush = () => { if (lines.length) out.push({ kind: kind ?? "text", text: lines.join("\n") }); lines = []; kind = null; blank = false; };
  let count = 0;
  for (const line of text.split("\n")) {
    if (++count % 50 === 0) await pause();
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      lines.push(line);
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && /^\s*[`~]+\s*$/.test(line)) { fence = null; if (kind === "code") flush(); }
      continue;
    }
    if (!line.trim()) { lines.push(line); blank = true; continue; }
    const indented = /^( {2,}|\t)/.test(line), list = LIST.test(line);
    if (kind === "heading" || (kind === "list" ? blank && !indented && !list : blank || (list && kind === "text"))) flush();
    if (mark && !(kind === "list" && indented)) flush();
    if (kind === null) kind = mark ? "code" : /^( {4,}|\t)/.test(line) ? "code" : list ? "list" : HEADING.test(line) ? "heading" : KEPT.test(line) ? "kept" : "text";
    else if (kind === "text" && TABLE.test(line)) kind = "kept";
    if (mark) fence = mark;
    lines.push(line); blank = false;
  }
  flush();
  return out;
}

const attribute = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? m[1] ?? m[2] ?? m[3] : "";
};
// Tags other than <img>. The lengths are bounded so that unclosed ones stay cheap.
const TAGS = /<(?!img\b)[^<>]{0,4000}>/gi;
const bare = dest => dest.startsWith("<") ? dest.slice(1, -1) : dest;

// A Markdown text cut at its local pictures: [{ text } | { pictures: [{ path, alt, width }] }], or
// null when it has none. The app's renderer draws web pictures itself but refuses local ones.
// In running text the cut is where the picture is. Lists, tables and quotes cannot be cut, so they
// keep the picture's alt text and the pictures come right after them.
// `pause` is awaited between blocks, for the caller to give way to the window.
export async function splitMarkdown(text, document, pause = async () => {}) {
  if (!/!\[|<img\b/i.test(text)) return null;
  const found = await blocks(text, pause), refs = new Map(), definitions = [];
  for (const block of found) {
    await pause();
    if (block.kind !== "code" && block.text.includes("]:")) for (const line of block.text.split("\n")) {
      const m = DEFINITION.exec(line);
      if (m) { definitions.push(line); if (!refs.has(m[1].toLowerCase())) refs.set(m[1].toLowerCase(), bare(m[2])); }
    }
  }
  const parts = [];
  let buffer = "";
  // Text that is only tags, such as <p align="center"> around a picture, shows nothing.
  const shows = text => Boolean(text.length > 2000 || text.replace(TAGS, "").trim());
  const addPictures = pictures => {
    if (shows(buffer)) parts.push({ text: buffer });
    buffer = "";
    const last = parts[parts.length - 1];
    if (last?.pictures) last.pictures.push(...pictures); else parts.push({ pictures });
  };
  for (const { kind, text: source } of found) {
    await pause();
    const hits = [];
    if (kind !== "code" && /!\[|<img\b/i.test(source)) {
      const visible = source.replace(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)|<!--[\s\S]{0,4000}?-->/g, m => " ".repeat(m.length));
      for (const m of visible.matchAll(PICTURE)) {
        const tag = m[0][0] === "<";
        const alt = tag ? attribute(m[0], "alt") : m[1] ?? m[4] ?? m[6] ?? "";
        const src = tag ? attribute(m[0], "src") : m[2] !== undefined ? bare(m[2]) : m[5] !== undefined ? bare(m[5]) : refs.get((m[7] || alt).toLowerCase());
        const path = src ? picturePath(src, document) : null;
        if (path) hits.push({ at: m.index, end: m.index + m[0].length, picture: { path, alt, width: tag ? attribute(m[0], "width") : "" } });
      }
    }
    if (!hits.length) { buffer += source + "\n"; continue; }
    const pictures = hits.map(hit => hit.picture);
    if (kind === "text") {
      let at = 0;
      for (const hit of hits) { buffer += source.slice(at, hit.at); addPictures([hit.picture]); at = hit.end; }
      buffer += source.slice(at).replace(/^[ \t]+/, "") + "\n";
      continue;
    }
    let left = "", at = 0;
    for (const hit of hits) { left += source.slice(at, hit.at) + (kind === "heading" ? "" : hit.picture.alt || hit.picture.path.split("/").pop()); at = hit.end; }
    left += source.slice(at) + "\n";
    // A logo in a heading goes above it.
    if (kind === "heading") { addPictures(pictures); buffer += left; } else { buffer += left; addPictures(pictures); }
  }
  if (!parts.length) return null;
  if (shows(buffer)) parts.push({ text: buffer });
  // Each piece is rendered on its own, so each needs the link definitions.
  if (definitions.length) for (const part of parts) if (part.text) part.text += "\n\n" + definitions.join("\n") + "\n";
  return parts;
}
