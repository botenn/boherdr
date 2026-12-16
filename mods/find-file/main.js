// Find a file by name and open it in the Files panel (the files-split mod). Searches the folder that
// the panel shows. Type to filter, ↑/↓ and Enter to open, Esc to leave. Opened by keys.json
// "ctrl-p": "mod.open:find-file" and by the search button in the panel's header.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, layout, run, theme, settings, props, closeOverlay, shared, setShared, notify, checking } from "herdr";
import { entry, places, search } from "./match.js";

// The same folder that files-split shows (its location()).
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

// Paths under $1, one per line, sorted. Skips .git and what .gitignore lists. rg leaves out
// symlinks, so Git adds the tracked ones that lead to a file. Dotfiles are listed except in the home
// folder, where they are over a million files of caches. exec returns at most 8 MiB, so the list
// stops short of that, with the line "//more".
const LIST = `cd "$1" || exit 1
{ if command -v rg >/dev/null; then
    if [ "$(pwd -P)" = "$(cd && pwd -P)" ]; then rg --no-config --files; else rg --no-config --files --hidden -g '!.git'; fi
    git -c core.quotePath=false ls-files -s | sed -n 's/^120000 [^\t]*\t//p' | while IFS= read -r p; do [ -f "$p" ] && printf '%s\\n' "$p"; done
  elif git rev-parse --git-dir >/dev/null; then git -c core.quotePath=false ls-files -co --exclude-standard
  else find . -name .git -prune -o -type f -print | sed 's|^\\./||'
  fi; } 2>/dev/null | LC_ALL=C awk '{ n += length($0) + 1; if (n > 7000000) { print "//more"; exit } print }' | LC_ALL=C sort -u`;

// EDGE: the app keeps a popup this far from the window's left and top edge.
const ROW = 30, WIDTH = 640, EDGE = 8;

const findNode = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, child) => hit ?? findNode(child, id), null);

// Where the box goes, in px from the window's edges. At the top of the Files panel, as wide as fits in it;
// at the top of the window, in the middle, when that panel is hidden.
// shortcut: the main layout's sizes (46 px top bar, 8 px right margin, 368 px panel), as in side-tree's dropZone().
function spot() {
  const panel = findNode(layout(), "panel");
  if (!panel || panel.hidden) return { width: WIDTH, top: 40 };
  const room = panel.size?.px ?? 368, width = Math.min(WIDTH, room - 16);
  return { width, top: 46 + 6, right: 8 + (room - width) / 2 };
}
const commas = n => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

export default class FindFile extends View {
  init(_props, cx) {
    const { cwd, on } = location();
    this.root = cwd; this.on = on ?? null;
    this.files = null; this.more = false; this.error = null;
    this.query = ""; this.at = 0; this.scroll = ScrollHandle.new();
    // files-split keeps this list: the files opened last, newest first, and which have a tab.
    this.recent = (shared("files-split.recent") ?? []).map(file => {
      const inside = (file.on ?? null) === this.on && cwd && file.full.startsWith(this.under(""));
      return { ...entry(inside ? file.full.slice(this.under("").length) : file.full), full: file.full, on: file.on ?? null, open: file.open, inside };
    });
    this.recentPaths = new Set(this.recent.filter(file => file.inside).map(file => file.path));
    this.blank();
    this.input = InputState.new({ placeholder: `Search files in ${cwd?.split(/[\\/]/).pop() || "this folder"}…` });
    this.input.on("change", (_e, cx) => this.type(this.input.value(), cx));
    this.input.on("submit", (_e, cx) => this.enter(cx));
    this.input.focus();
    if (checking()) return;
    cx.spawn(async cx => {
      try {
        if (!cwd) throw new Error("No folder");
        const r = await exec("sh", ["-c", LIST, "find-file", cwd], { on: on || undefined });
        if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
        const paths = r.stdout.split("\n"), pause = this.pacer(cx, () => true), files = [];
        for (let i = 0; i < paths.length; i++) {
          if (i % 64 === 0) await pause();
          if (paths[i] === "//more") this.more = true;
          else if (paths[i]) files.push(entry(paths[i]));
        }
        this.files = files;
        if (this.query.trim()) this.find(cx); else this.opening = false;
      } catch (e) { this.error = String(e?.message ?? e); this.opening = false; }
      cx.notify();
    });
  }

  under(path) { return `${this.root.endsWith("/") ? this.root : this.root + "/"}${path}`; }

  // Before anything is typed: the last files. The one being shown is first, so start on the one before it.
  blank() {
    this.shown = this.recent; this.matched = null; this.matchedFor = null; this.searching = false;
    this.at = this.recent.length > 1 && this.recent[0].open ? 1 : 0;
  }

  // The app stops long work without an error, so it runs in short slices. False when out of date.
  pacer(cx, current) {
    let until = Date.now() + 6;
    return async () => {
      if (Date.now() >= until) { await cx.sleep(1); until = Date.now() + 6; }
      return current();
    };
  }

  type(query, cx) {
    if (query === this.query) return;
    this.query = query; this.opening = false;
    if (query.trim()) this.find(cx);
    else { this.run = null; this.blank(); this.scroll.scroll_to_item(0); }
    cx.notify();
  }

  find(cx) {
    this.searching = true;
    if (!this.files) return; // The listing calls find() when it is done.
    const query = this.query, mine = this.run = {};
    // A longer query can only match what the shorter one did.
    const from = this.matched && query.startsWith(this.matchedFor) ? this.matched : this.files;
    cx.spawn(async cx => {
      const found = await search(from, query, { pause: this.pacer(cx, () => this.run === mine), recent: this.recentPaths });
      if (!found || this.run !== mine) return;
      this.shown = found.shown; this.matched = found.matched; this.matchedFor = query;
      this.searching = false; this.at = 0; this.scroll.scroll_to_item(0);
      if (this.opening) { this.opening = false; this.open(this.shown[0]); }
      cx.notify();
    });
  }

  // Enter before the results are in opens the first one when they are.
  enter(cx) {
    if (this.searching) { this.opening = true; cx.notify(); }
    else this.open(this.shown[this.at]);
  }

  open(file) {
    if (!file) return;
    closeOverlay(props().overlay);
    if (!JSON.stringify(layout()).includes('"mod":"files-split"')) { notify({ title: "This layout has no Files panel", level: "warning" }); return; }
    // The ids are those of the main layout's side panel, as in files-split/link.js.
    run("layout.select", { stack: "panel-body", child: "files" });
    run("layout.show", { id: "panel" });
    setShared("files-split.open", { path: file.full ?? this.under(file.path), on: file.full ? file.on : this.on, at: Date.now() });
  }

  // Text with the matched letters in the accent color. `from` is where the text starts in the path.
  marked(text, from, hits, t) {
    const parts = [];
    for (let i = 0; i < text.length;) {
      const hit = hits.has(from + i);
      let end = i + 1;
      while (end < text.length && hits.has(from + end) === hit) end++;
      parts.push(div().flex_none().when(hit, el => el.text_color(t.accent)).child(text.slice(i, end)));
      i = end;
    }
    return parts;
  }

  row(file, i, t, width) {
    const hits = this.matchedFor ? places(this.matchedFor, file) : new Set();
    const name = file.path.slice(file.nameAt), folder = file.path.slice(0, Math.max(0, file.nameAt - 1));
    // Long folders lose their start: the end says more.
    const room = Math.max(12, Math.floor((width - 80) / 6.6) - Math.ceil(name.length * 1.15)), cut = Math.max(0, folder.length - room);
    return h_flex().id(`find-${i}`).h(ROW).flex_none().px(10).gap(10).items_center().overflow_hidden().rounded(7).cursor_pointer()
      .when(i === this.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click(() => this.open(file))
      .child(svg("mods/files-split/file.svg").size(14).flex_none().text_color(t.muted))
      .child(h_flex().flex_none().text_color(t.foreground).children(this.marked(name, file.nameAt, hits, t)))
      .child(h_flex().flex_1().min_w(0).overflow_hidden().text_size(11.5).text_color(t.dim)
        .when(cut > 0, el => el.child(div().flex_none().child("…"))).children(this.marked(folder.slice(cut), cut, hits, t)))
      .when(Boolean(file.on), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(file.on)))
      .when(Boolean(file.open), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child("open")));
  }

  render() {
    const t = theme(), list = this.shown, typed = Boolean(this.query.trim());
    const empty = this.error ?? (typed ? (this.searching ? (this.files ? "Searching…" : "Listing files…") : "No matching files") : "Type part of a file name");
    const count = !typed ? (list.length ? "Recent files" : "") : this.searching ? (list.length ? (this.files ? "Searching…" : "Listing files…") : "") : !this.matched ? ""
      : `${commas(this.matched.length)} match${this.matched.length === 1 ? "" : "es"}${this.matched.length > list.length ? `, best ${list.length} shown` : ""}`;
    const { width, top, right } = spot(), close = () => closeOverlay(props().overlay);
    const box = v_flex().id("find-file").w(width).flex_none().max_h_full().min_h(0).p(10).gap(8).bg(t.popover).text_size(13).text_color(t.foreground)
      .rounded(10).border_1().border_color(t.border).shadow_lg()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => {
        if (e.key === "escape") { closeOverlay(props().overlay); return; }
        const step = e.key === "down" ? 1 : e.key === "up" ? -1 : 0;
        if (!step || !list.length) return;
        this.at = (this.at + step + list.length) % list.length;
        this.scroll.scroll_to_item(this.at);
        cx.stop_propagation(); cx.notify();
      })
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)))
      .child(v_flex().id("find-list").h(Math.min(12, Math.max(1, list.length)) * ROW).min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(list.length ? list.map((file, i) => this.row(file, i, t, width))
          : [h_flex().h(ROW).px(10).items_center().text_color(this.error ? t.blocked : t.dim).child(empty)]))
      .when(Boolean(count) || this.more, el => el.child(h_flex().px(10).gap(8).flex_none().text_size(11).text_color(t.dim).child(count)
        .when(this.more, el => el.child(div().text_color(t.blocked).child(`Only ${commas(this.files?.length ?? 0)} files are searched: this folder has more`)))));
    // The overlay is the whole window, see-through: a press beside the box closes it.
    return h_flex().id("find-file-back").size_full().items_start().pt(top - EDGE).pb(24)
      .when(right === undefined, el => el.justify_center().pr(2 * EDGE)).when(right !== undefined, el => el.justify_end().pr(right + EDGE))
      .on_mouse_down("left", close).on_mouse_down("right", close).child(box);
  }
}
