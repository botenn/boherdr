// Changed from Herdr app 0.1.21's defaults/mods/files/main.js (Apache 2.0). See README.md.
// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView, InputState, Input, ScrollHandle, VirtualListScrollHandle } from "gpui-base";
import { spaces, machines, panes, focused, exec, readTextFile, writeTextFile, watchFolder, theme, settings, window, props, notify, layoutOptions, shared, setShared, run, openOverlay, checking, nextCommand } from "herdr";
import { isTable } from "./csv.js";
import { tableView, dragColumn } from "./table.js";
import { isImage, isSvg, pictureFiles, dropOldPictures, splitMarkdown } from "./images.js";
import { pictureView, inlinePicture } from "./picture.js";
import { RowMenu, toTrash } from "./menu.js";
import { linesView } from "./lines.js";
import { MAX_HITS, lit, lineHits, chunkHits, cellHits, sections, anchors, depth } from "./find.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
// Closed for good: its machine lists its spaces and this one is not there. An offline machine's spaces are not closed.
function closed(space) {
  const machine = space.includes("/") ? space.split("/")[0] : null;
  return machines().some(m => (m.name ?? null) === machine && m.layout === "ready") && !spaces().some(s => s.id === space);
}
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
// The name box's place in rowPaths: no file can have this name.
const boxPath = dir => dir ? `${dir}/\0` : "\0";
// A file opened from a terminal link (link.js) outside the shown folder keeps its absolute path.
const absolute = path => path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;
// exec returns at most 8 MiB of output: the most of a CSV or TSV file that is loaded.
const TABLE_BYTES = 8 * 1024 * 1024;

// A file's text, as { text, partial }. CSV and TSV files may be over readTextFile's 1 MiB; past
// TABLE_BYTES only the first part is read, up to its last whole line.
async function fileText(tab) {
  const on = tab.on || undefined;
  if (!isTable(tab.name)) return { text: await readTextFile(tab.full, { on }) };
  const size = await exec("sh", ["-c", 'wc -c < "$1"', "files", tab.full], { on }).catch(() => null);
  const bytes = size?.code === 0 ? Number(size.stdout.trim()) : 0;
  if (!(bytes > 1024 * 1024)) return { text: await readTextFile(tab.full, { on }) };
  const r = await exec("head", ["-c", String(TABLE_BYTES - 1024), "--", tab.full], { on });
  if (r.code !== 0) throw new Error(r.stderr);
  const partial = bytes > TABLE_BYTES - 1024;
  return { text: partial ? r.stdout.slice(0, r.stdout.lastIndexOf("\n") + 1) : r.stdout, partial };
}

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    // Opened as a row's right-click menu. The props come from props(), not from init's argument.
    const menu = props()?.menu;
    if (menu) { this.menu = new RowMenu(menu, cx); return; }
    this.saved = new Map();
    // Share of the panel below the header that the tree takes while a preview is open.
    const split = Number(localStorage.getItem("split"));
    this.split = split >= 0.15 && split <= 0.85 ? split : 0.5;
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    // Open files of every space, as tabs over the preview. Only those of the shown space are drawn
    // (shownTabs), and pinned ones, which every space shows. `active` has the shown tab's id for each space, which can be a pinned one; null stands for "no space yet".
    this.tabs = []; this.active = new Map(); this.space = null; this.tabCount = 0;
    this.assets = new Map(); // Pictures by what image() takes, with their sizes.
    // The tree's scroll position, for the folder line under the header (crumbFolder).
    // `picked` is the file last clicked in the tree, which the Delete key deletes.
    this.treeFocus = cx.focus_handle(); this.picked = null;
    this.scroll = ScrollHandle.new(); this.rowPaths = []; this.crumb = null;
    // The find bar under the preview's tabs: { input, query } while it is open. `found` has its hits
    // (seek), `mode` is the kind of preview shown. `mdScroll` scrolls rendered Markdown to a hit,
    // `lineScroll` and `lineSide` the source lines (lines.js).
    this.finder = null; this.found = null; this.mode = null; this.mdScroll = ScrollHandle.new();
    this.lineScroll = VirtualListScrollHandle.new(); this.lineSide = ScrollHandle.new();
    // Scrolling does not re-render a mod, so look at the position a few times a second.
    cx.timer.every(150, cx => { if (window()?.visible !== false && this.crumbFolder() !== this.crumb) cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => { this.refreshIfDue(cx); this.syncIfDue(cx); });
    if (checking()) return;
    dropOldPictures();
    try {
      const kept = JSON.parse(localStorage.getItem("tabs") || "null");
      // Files are read when they are first shown (followSpace, reveal). A list from before tabs
      // belonged to spaces has no `space`, and names the shown file in `active`.
      const tabs = (kept?.files ?? []).map(f => Object.assign(this.add(f.full, f.on ?? null, f.space ?? null), { pinned: Boolean(f.pinned) }));
      const before = tabs.find(tab => kept.active === JSON.stringify([tab.on, tab.full]));
      if (before) this.active.set(null, before.id);
      for (const [space, at] of Array.isArray(kept?.active) ? kept.active : []) if (tabs[at]) this.active.set(space, tabs[at].id);
    } catch {}
    // keys.json "mod:files-panel": { "ctrl-s": "files-panel.save", "ctrl-f": "files-panel.find" }
    cx.spawn(async cx => { for (;;) { const c = await nextCommand(); if (c === "save") this.save(this.tab(), cx); else if (c === "find") this.openFind(cx); cx.notify(); } });
    // Ctrl+X in the editor (cutLine). The editor takes the key for its own cut before keys.json and
    // key handlers see it, so it is bound as an action in the editor's own key context.
    cx.bind_keys([{ keystroke: "ctrl-x", action: "files-cut", context: "FilesEditor > Input" }]);
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
    // No watch (another machine, or too many folders for one): list every few seconds.
    else if (context.cwd && !context.watch && now >= (context.listAt ?? 0)) this.relist([context.cwd], context, cx);
  }

  // Lists the folders that a watch batch names, right away. refresh() follows with the Git marks,
  // and can wait for a slow scan.
  relist(paths, context, cx) {
    if (window()?.visible === false) return; // refreshIfDue catches up.
    const root = context.cwd, base = under(root, ""), shown = new Set(["", ...this.folders]), due = context.due ??= new Set();
    for (const full of paths) {
      // The root, or a path in another form than the root's: everything.
      if (!full.startsWith(base)) { for (const path of shown) due.add(path); break; }
      const path = full.slice(base.length), parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      for (const folder of [parent, path]) if (shown.has(folder)) due.add(folder);
    }
    if (context.listing || !due.size) return;
    context.listing = true;
    cx.spawn(async cx => {
      const began = Date.now();
      try {
        while (due.size && this.current(context)) {
          const [path] = due;
          due.delete(path);
          try { await this.loadFolder(path, context); }
          catch { if (path) { this.folders.delete(path); this.entries.delete(path); } }
        }
      } finally {
        context.listing = false;
        context.listAt = Date.now() + Math.max(3000, 20 * (Date.now() - began));
        cx.notify();
      }
    });
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.relist(paths, context, cx);
            this.syncSoon(cx);
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, folded: this.folded });
        this.endNaming(cx);
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders); this.folded = Boolean(saved?.folded);
      this.pending = new Set(); this.marks = {}; this.error = null; this.limited = false;
      this.loading = false;
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          try { await this.loadFolder(path, context); }
          catch (e) {
            if (!path) throw e;
            this.folders.delete(path); this.entries.delete(path); // An open folder that was deleted.
          }
        }
        cx.notify(); // The Git marks follow.
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  // "" is the root row. Folding it keeps the folders under it as they are.
  toggle(path, cx) {
    if (!path) this.folded = !this.folded;
    else if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Shows an empty name box at the top of a folder ("" is the root), for a new file or folder.
  nameNew(dir, folder, cx) {
    const context = this.context;
    cx.spawn(async cx => {
      await cx.sleep(50); // The menu gives the keyboard back as it closes: take it after that.
      if (!this.current(context)) return;
      this.endNaming(cx);
      if (dir ? !this.folders.has(dir) : this.folded) this.toggle(dir, cx);
      const naming = this.naming = { dir, folder, input: InputState.new({ placeholder: folder ? "Directory name" : "File name" }), error: null };
      naming.input.on("change", (_e, cx) => { if (naming.error) { naming.error = null; cx.notify(); } });
      naming.input.on("submit", (_e, cx) => this.create(naming, cx));
      naming.input.on("blur", (_e, cx) => { if (this.naming === naming && !naming.input.value().trim()) this.endNaming(cx); });
      naming.input.focus();
      cx.notify();
      await cx.sleep(50); // Drawn by now, so its row is known.
      const at = this.rowPaths.indexOf(boxPath(dir));
      if (this.naming === naming && at >= 0) { this.scroll.scroll_to_item(at); cx.notify(); }
    });
  }

  endNaming(cx) {
    const naming = this.naming;
    if (!naming) return;
    this.naming = null;
    cx.spawn(async cx => { await cx.sleep(1); naming.input.blur(); naming.input.release(); });
    cx.notify();
  }

  create(naming, cx) {
    if (this.naming !== naming || naming.saving) return;
    const name = naming.input.value().trim(), { dir, folder } = naming, context = this.context;
    if (!name) { this.endNaming(cx); return; }
    if (/[\\/]/.test(name) || name === "." || name === "..") { naming.error = "Type one name, without slashes"; cx.notify(); return; }
    const path = dir ? `${dir}/${name}` : name, full = under(this.root, path);
    naming.saving = true;
    cx.spawn(async cx => {
      try {
        // Both are refused when the name is taken.
        if (folder) {
          const made = await exec("mkdir", ["--", full]);
          if (made.code !== 0) throw new Error(made.stderr.trim() || "Cannot create this folder");
        } else await writeTextFile(full, "", null);
      } catch (e) {
        naming.saving = false;
        naming.error = /stale|match|changed|exist/i.test(String(e)) ? `${name} already exists` : String(e);
        // The box is gone when the space changed meanwhile.
        if (this.naming !== naming) notify({ title: `${name} was not created`, body: naming.error, level: "error" });
        cx.notify();
        return;
      }
      if (this.naming === naming) this.endNaming(cx);
      if (!this.current(context)) return;
      await this.loadFolder(dir, context).catch(() => {}); // The next refresh lists it otherwise.
      if (!this.current(context)) return;
      if (folder) {
        cx.notify();
        await cx.sleep(50); // Drawn by now, so its row is known.
        const at = this.rowPaths.indexOf(path);
        if (at >= 0) { this.scroll.scroll_to_item(at); cx.notify(); }
        return;
      }
      await cx.sleep(20); // After the box gave up the keyboard.
      this.open(full, null, cx);
      const tab = this.tab();
      // An empty file has nothing to render: show its source, with the cursor in it.
      if (tab) { tab.fresh = true; tab.state?.focus(); }
      cx.notify();
    });
  }

  tab() { return this.shownTabs().find(tab => tab.id === this.active.get(this.space)) ?? null; }
  // Pinned tabs first, then the shown space's own.
  shownTabs() { return [...this.tabs.filter(tab => tab.pinned), ...this.tabs.filter(tab => !tab.pinned && tab.space === this.space)]; }
  find(full, on) { return this.shownTabs().find(tab => tab.full === full && tab.on === on); }

  // Pins a tab to every space, or leaves it only in the space that it was pinned from. The shown
  // space takes it when that one is closed.
  pin(tab, cx) {
    tab.pinned = !tab.pinned;
    if (!tab.pinned) {
      if (tab.space === null || closed(tab.space)) tab.space = this.space;
      const next = this.tab() ?? this.shownTabs()[0];
      if (next && next.id !== this.active.get(this.space)) this.reveal(next, cx);
    } else {
      // The pinned tab takes the place of the file's tabs in other spaces, except those with unsaved edits.
      for (const twin of this.tabs.filter(other => other !== tab && other.full === tab.full && other.on === tab.on && !other.dirty)) {
        for (const [space, id] of this.active) if (id === twin.id) this.active.set(space, tab.id);
        this.drop(twin);
      }
    }
    this.remember();
    cx.notify();
  }

  // Switches to the shown space's tabs, and clears up after closed spaces.
  followSpace(cx) {
    const space = location().space;
    if (!space) return;
    const visiting = space !== this.space, before = this.tab();
    this.space = space;
    // A pinned file that is being looked at stays in view.
    if (visiting && before?.pinned) this.active.set(space, before.id);
    const stray = this.tabs.filter(tab => !tab.pinned && (tab.space === null || (tab.space !== space && closed(tab.space))));
    for (const tab of stray) {
      // Unsaved edits of a closed space move here, so that they are not lost.
      if (tab.dirty || (tab.space === null && !this.find(tab.full, tab.on))) tab.space = space;
      else this.drop(tab);
    }
    const moved = stray.filter(tab => tab.space === space);
    if (moved.length && !this.tab()) this.active.set(space, (moved.find(tab => tab.id === this.active.get(null)) ?? moved[0]).id);
    if (!visiting && !stray.length) return;
    for (const id of [...this.active.keys()]) if (id === null || (id !== space && closed(id))) this.active.delete(id);
    const tab = this.tab() ?? this.shownTabs()[0];
    if (tab) this.reveal(tab, cx);
    else this.remember();
  }

  remember() {
    if (checking()) return;
    localStorage.setItem("tabs", JSON.stringify({
      files: this.tabs.map(tab => ({ full: tab.full, on: tab.on, space: tab.space, pinned: tab.pinned })),
      active: [...this.active].map(([space, id]) => [space, this.tabs.findIndex(tab => tab.id === id)]),
    }));
    // For the find-file mod: the last files shown, newest first, then this space's tabs not shown since.
    const ids = new Set(), recent = [], old = shared("files-panel.recent") ?? [], tabs = this.shownTabs();
    for (const file of [...[this.tab()].filter(Boolean), ...old, ...tabs]) {
      const { full, on = null } = file, id = JSON.stringify([on, full]);
      if (ids.has(id)) continue;
      ids.add(id);
      const open = tabs.some(tab => tab.full === full && tab.on === on);
      if (open || recent.length < 30) recent.push({ full, on, open });
    }
    if (JSON.stringify(recent) !== JSON.stringify(old)) setShared("files-panel.recent", recent);
  }

  // A file clicked in the tree.
  show(path, cx) { this.open(under(this.root, path), this.on ?? null, cx); }

  // Shows the file's tab in the shown space, opening one if it has none.
  open(full, on, cx) { this.reveal(this.find(full, on) ?? this.add(full, on, this.space), cx); }

  add(full, on, space) {
    const tab = { id: `tab-${this.tabCount++}`, full, on, space, pinned: false, name: full.split(/[\\/]/).pop(), state: null, saved: null, dirty: false, error: null };
    this.tabs.push(tab);
    return tab;
  }

  // A tab without unsaved edits re-reads its file.
  reveal(tab, cx) {
    this.active.set(this.space, tab.id);
    for (const other of this.tabs) other.confirm = false;
    this.remember();
    if (!tab.dirty && !tab.loading) this.load(tab, cx);
    cx.notify();
  }

  // `quiet` is a look for changes on disk (syncIfDue, syncSoon): what shows stays until the text differs.
  load(tab, cx, quiet = false) {
    tab.loading = true;
    if (!quiet) tab.split = null; // Look at the pictures in Markdown again too.
    const began = Date.now();
    cx.spawn(async cx => {
      try {
        if (isImage(tab.name)) {
          const [asset] = await this.pictures([tab.full], tab.on);
          if (!this.tabs.includes(tab)) return;
          tab.picture = asset;
          cx.notify();
          if (!isSvg(tab.name)) return; // An SVG is also text that can be edited.
        }
        const { text, partial = false } = await fileText(tab);
        if (!this.tabs.includes(tab)) return;
        const truncated = text !== null && text.length > 400000;
        const value = truncated ? text.slice(0, 400000) + "\n… (file truncated)" : text;
        const same = Boolean(tab.state) && value === tab.saved && (tab.raw ?? text) === text;
        // Unsaved edits stay as they are, and the preview says that the file changed (staleBar).
        if (tab.dirty) { if (!tab.saving) tab.stale = same ? null : text === null ? "gone" : "changed"; return; }
        tab.stale = null;
        tab.error = null;
        if (text === null) tab.error = "This file is no longer available";
        else if (text.includes("\0")) tab.error = "Binary file · no text preview";
        if (tab.error) { tab.state?.release(); tab.state = null; return; }
        tab.partial = partial;
        if (same) return;
        // Only whole local files can be written back.
        tab.truncated = truncated;
        tab.readonly = Boolean(tab.on) || tab.truncated;
        tab.saved = value;
        // The table shows everything loaded; the source view is cut at the same length as any file.
        tab.raw = tab.truncated && isTable(tab.name) ? text : null;
        if (isTable(tab.name)) { tab.rowScroll ??= VirtualListScrollHandle.new(); tab.sideScroll ??= ScrollHandle.new(); }
        if (tab.state) {
          // The cursor stays at its place, as far as the new text goes.
          const { start, end } = tab.state.selected_range();
          tab.state.set_value(value);
          tab.state.set_selected_range({ start: Math.min(start, value.length), end: Math.min(end, value.length) });
          return;
        }
        const t = theme(), ext = tab.name.includes(".") ? tab.name.split(".").pop() : "txt";
        tab.state = EditorState.new({ language: LANG[ext] ?? ext, readonly: tab.readonly, value,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        if (tab.fresh && this.tab() === tab) tab.state.focus();
        tab.state.on("change", (_e, cx) => {
          const dirty = !tab.readonly && tab.state.value() !== tab.saved;
          if (dirty !== tab.dirty) { tab.dirty = dirty; tab.confirm = false; if (!dirty) tab.syncAt = 0; cx.notify(); }
        });
      } catch { if (!tab.state) tab.error = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally {
        tab.loading = false;
        // A slow read (a large table, another machine) is repeated less often.
        tab.syncAt = Date.now() + Math.max(2000, 20 * (Date.now() - began));
        if (tab.again && this.tabs.includes(tab)) { tab.again = false; this.load(tab, cx, true); }
        cx.notify();
      }
    });
  }

  // Reads the shown file again every few seconds. No watch tells of a file in a Git-ignored folder,
  // outside the shown folder or on another machine.
  syncIfDue(cx) {
    const tab = this.tab();
    if (!tab || tab.loading || tab.saving || window()?.visible === false || Date.now() < (tab.syncAt ?? 0)) return;
    if (tab.on && isImage(tab.name)) return; // Each look would copy the picture here.
    this.load(tab, cx, true);
  }

  // After a watch batch, which may be about the shown file. The pause is for a writer that empties
  // the file before it writes.
  syncSoon(cx) {
    cx.spawn(async cx => {
      await cx.sleep(80);
      const tab = this.tab();
      if (!tab || tab.on) return;
      if (tab.loading) tab.again = true;
      else this.load(tab, cx, true);
    });
  }

  // The button on the notice of a change on disk: drops the unsaved edits for the file as it is now.
  reload(tab, cx) {
    if (!tab.state) return;
    tab.state.set_value(tab.saved);
    tab.dirty = false; tab.confirm = false; tab.stale = null;
    // A look that is under way shows the new text itself, now that the edits are gone.
    if (!tab.loading) this.load(tab, cx);
    cx.notify();
  }

  staleBar(t, tab) {
    return h_flex().id("files-stale").min_h(28).flex_none().px(10).py(4).gap(8).items_center().text_size(12).bg(t.selected).text_color(t.foreground)
      .child(div().size(6).flex_none().rounded_full().bg(t.blocked))
      .child(div().min_w(0).child(tab.stale === "gone" ? "This file was deleted or moved. Your edits are not saved." : "This file changed on disk. Your edits are not saved."))
      .when(tab.stale !== "gone", el => el.child(div().id("files-stale-reload").px(8).h(20).flex_none().rounded(5).cursor_pointer().text_size(11).items_center().flex()
        .border_1().border_color(t.border).hover(s => s.bg(t.hover)).tooltip("Show the file as it is on disk, without your edits")
        .on_click((_e, cx) => this.reload(tab, cx)).child("Reload")));
  }

  // The pictures at these paths, ready to draw. One that did not change keeps its known size.
  async pictures(paths, on) {
    const found = await pictureFiles(paths, on).catch(e => paths.map(() => ({ error: String(e) })));
    return found.map(asset => {
      if (!asset.src) return asset;
      if (!this.assets.has(asset.src)) this.assets.set(asset.src, asset);
      return this.assets.get(asset.src);
    });
  }

  // Finds the local pictures in a Markdown tab's text, outside render() because it can take long.
  // Until it is done, the text shows as it was before.
  splitPictures(tab, text, cx) {
    if (tab.split === text) return;
    tab.split = text;
    cx.spawn(async cx => {
      // A task runs inside the render up to its first await, and a long render is stopped.
      let since = 0;
      const pause = async () => { if (Date.now() - since > 6) { await cx.sleep(1); since = Date.now(); } };
      await pause();
      const parts = await splitMarkdown(text, tab.full, pause);
      if (tab.split !== text) return;
      const paths = [...new Set((parts ?? []).flatMap(part => part.pictures ?? []).map(picture => picture.path))].slice(0, 300);
      const assets = await this.pictures(paths, tab.on);
      if (tab.split !== text) return;
      tab.parts = parts;
      tab.assets = new Map(paths.map((path, i) => [path, assets[i]]));
      cx.notify();
    });
  }

  markdown(t, tab, cx, found) {
    const text = tab.state.value(), zoom = settings()?.zoom || 1;
    this.splitPictures(tab, text, cx);
    // The handle is on in both ways of drawing, so that the place is kept from one to the other.
    const view = div().id("files-md").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.mdScroll).px(16).pb(16).text_size(13).text_color(t.foreground);
    const room = Math.max(40, (this.width || 368) / zoom - 34);
    const words = (id, source) => TextView.markdown(id, source).selectable(true).on_link_click((url, cx) => this.follow(tab, url, cx));
    const pictures = (part, i) => h_flex().flex_wrap().items_end().gap(6).py(6).children(part.pictures.map((picture, n) => inlinePicture(t, tab.assets.get(picture.path),
      { ...picture, id: `files-md-picture-${i}-${n}`, room, open: cx => this.open(picture.path, tab.on, cx) }, cx)));
    if (this.finder || tab.cut) {
      // In pieces, with the find bar's hits painted. Each piece reports its height, for goTo and
      // toAnchor. The last child is the unseen box that they scroll to.
      const { list, heights } = this.chunks(tab, text), hits = found?.mode === "markdown" ? found.hits : [], spot = tab.spot;
      let h = 0;
      return view.relative().children(list.map((chunk, i) => {
        let piece = chunk.pictures ? pictures(chunk, i) : words(`files-md-${tab.id}-find-${i}`, chunk.text);
        for (; h < hits.length && hits[h].chunk === i; h++) piece = piece.highlight_range(hits[h].start, hits[h].end, lit(t, h === found.at));
        return div().id(`files-md-piece-${i}`).on_size_change(size => { heights[i] = size.height / zoom; }).child(piece);
      })).child(div().absolute().left(0).w(1).top(spot?.top ?? 0).h(spot?.height ?? 0));
    }
    if (!tab.parts) return view.child(words(`files-md-${tab.id}`, text));
    return view.children(tab.parts.map((part, i) => part.text ? words(`files-md-${tab.id}-${i}`, part.text) : pictures(part, i)));
  }

  // A link clicked in rendered Markdown. One to a place in the same file scrolls there, a web link
  // opens in the browser, and one to another file opens that file in a tab.
  follow(tab, url, cx) {
    const hash = url.indexOf("#"), plain = text => { try { return decodeURIComponent(text); } catch { return text; } };
    const file = plain((hash < 0 ? url : url.slice(0, hash)).replace(/^file:\/\//i, ""));
    if (hash >= 0 && (!file || file.split(/[\\/]/).pop() === tab.name)) { this.toAnchor(tab, plain(url.slice(hash + 1)).toLowerCase(), cx); return; }
    if (/^[a-z][a-z0-9+.-]+:/i.test(url) && !/^file:/i.test(url)) {
      const platform = window()?.platform;
      exec(...(platform === "windows" ? ["cmd", ["/c", "start", "", url]] : [platform === "macos" ? "open" : "xdg-open", [url]])).catch(() => {});
      return;
    }
    if (!file) return;
    const folder = tab.full.slice(0, Math.max(0, tab.full.search(/[\\/][^\\/]*$/))), names = [];
    for (const name of (absolute(file) ? file : `${folder}/${file}`).split("/")) {
      if (name === "..") names.pop(); else if (name !== ".") names.push(name);
    }
    this.open(names.join("/"), tab.on, cx);
  }

  // Scrolls rendered Markdown so that a heading, or a tag with that id, is at the top. From then on
  // the tab draws its Markdown in pieces, one for each heading, whose heights say where each is.
  toAnchor(tab, name, cx) {
    tab.cut = true;
    cx.notify();
    cx.spawn(async cx => {
      // The pieces are drawn after the next render; pictures can make them again.
      for (let tries = 0; tries < 40; tries++) {
        await cx.sleep(25);
        if (this.tab() !== tab || !tab.state || this.mode !== "markdown") return;
        const { list, heights, anchors: places } = this.chunks(tab), place = places.get(name);
        if (!place) return;
        let top = 0;
        for (let i = 0; i < place.chunk; i++) top += heights[i];
        if (!(top >= 0) || !(heights[place.chunk] >= 0)) continue;
        const chunk = list[place.chunk], columns = Math.max(20, ((this.width || 368) / (settings()?.zoom || 1) - 34) / 7);
        if (place.offset) top += depth(chunk.text.slice(0, chunk.length), place.offset, columns) * heights[place.chunk];
        // A box as high as the preview brings its top to the preview's top.
        tab.spot = { top, height: Math.max(1, Math.min(this.mdScroll.viewport_size().height, this.mdScroll.content_size().height - top)) };
        this.mdScroll.scroll_to_item(list.length);
        cx.notify();
        return;
      }
    });
  }

  // A Markdown tab's text in pieces that the preview can scroll to, while the find bar is open:
  // [{ text, length } | { pictures }], and each one's drawn height once it is known.
  chunks(tab, text = tab.state.value()) {
    const parts = tab.parts ?? null;
    if (tab.chunks?.source === text && tab.chunks.parts === parts) return tab.chunks;
    const list = (parts ?? [{ text }]).flatMap(part => part.text ? sections(part.text) : [part]);
    tab.spot = null;
    return tab.chunks = { source: text, parts, heights: [], list, anchors: anchors(list) };
  }

  // A tab's source as lines, for the find bar: `starts` has each line's offset in the text.
  lines(tab) {
    const text = tab.state.value();
    if (tab.lines?.text === text) return tab.lines;
    const list = text.split("\n"), starts = [];
    let at = 0, longest = 0;
    for (const line of list) { starts.push(at); at += line.length + 1; if (line.length > longest) longest = line.length; }
    return tab.lines = { text, list, starts, longest };
  }

  // Ctrl+F or the bar's search button: opens the find bar, or selects its text when it is open.
  openFind(cx) {
    if (!this.mode || this.mode === "picture") return;
    if (!this.finder) {
      const input = InputState.new({ placeholder: "Find in file" }), finder = this.finder = { input, query: "" };
      input.on("change", (_e, cx) => { finder.query = input.value(); this.seek(this.tab(), cx, { at: 0, near: true }); cx.notify(); });
      input.on("submit", (e, cx) => this.seek(this.tab(), cx, { by: e.shift ? -1 : 1 }));
    }
    const { input } = this.finder;
    input.focus();
    input.set_selected_range({ start: 0, end: input.value().length });
    cx.notify();
  }

  closeFind(cx) {
    const finder = this.finder, tab = this.tab(), found = this.found, hit = found?.mode === "source" && found.tab === tab ? found.hits[found.at] : null;
    if (!finder) return;
    this.finder = null; this.found = null;
    cx.spawn(async cx => {
      await cx.sleep(1);
      finder.input.blur(); finder.input.release();
      if (!hit || this.tab() !== tab || !tab.state) return;
      // The editor is back: it gets the keyboard, with the last hit selected and in view.
      await cx.sleep(30);
      tab.state.set_selected_range({ start: hit.start, end: hit.end });
      tab.state.focus();
    });
    cx.notify();
  }

  // The hits of the find bar's text in the shown preview. They are looked for again when the text,
  // the kind of preview or the table's order changed. `jump` also shows a hit: { at } that one
  // ({ near } in source: the first one from the cursor on), { by } the one that many after the
  // current one, around the ends.
  seek(tab, cx, jump = null) {
    const query = this.finder?.query, mode = this.mode, old = this.found;
    if (!query || !tab?.state || !["source", "markdown", "table"].includes(mode)) return this.found = null;
    const basis = mode === "table" ? tab.table ?? null : mode === "markdown" ? this.chunks(tab) : this.lines(tab);
    let found = old;
    if (!old || old.tab !== tab || old.mode !== mode || old.query !== query || old.basis !== basis || old.order !== basis?.order) {
      // Until a table is searched, its hits from before stay.
      const kept = old?.tab === tab && old.mode === mode ? old : null;
      found = this.found = { tab, mode, query, basis, order: basis?.order, hits: kept?.hits ?? [], marks: kept?.marks, at: kept?.at ?? 0, spot: null, jump: kept?.jump ?? null };
      if (mode === "markdown") found.hits = chunkHits(basis.list, query);
      else if (mode === "source") Object.assign(found, lineHits(basis, query));
      else if (basis) {
        found.searching = true;
        cx.spawn(async cx => {
          const { hits, marks } = await cellHits(basis, query, () => cx.sleep(1));
          if (this.found !== found) return;
          Object.assign(found, { hits, marks, searching: false, at: Math.min(found.at, Math.max(0, hits.length - 1)) });
          if (found.jump) this.goTo(found, found.jump);
          cx.notify();
        });
      }
      found.at = Math.min(found.at, Math.max(0, found.hits.length - 1));
    }
    if (jump && found.searching) found.jump = jump;
    else if (jump) { this.goTo(found, jump); cx.notify(); }
    return found;
  }

  // Shows a hit: selected in the editor, scrolled to in a table or in rendered Markdown.
  goTo(found, jump) {
    const { hits, tab, mode } = found, n = hits.length;
    found.jump = null;
    if (!n) return;
    let at = "at" in jump ? Math.min(jump.at, n - 1) : (found.at + jump.by + n) % n;
    if (jump.near && mode === "source") { const cursor = tab.state.selected_range().start; at = Math.max(0, hits.findIndex(hit => hit.start >= cursor)); }
    const hit = hits[found.at = at];
    if (mode === "source") {
      // The editor's selection is where a longer text is looked for from, and where the editor is when the bar closes.
      tab.state.set_selected_range({ start: hit.start, end: hit.end });
      this.lineScroll.scroll_to_item(hit.line, "center");
      this.lineSide.scroll_to_item(1); // The box that linesView draws over the hit.
    }
    else if (mode === "table") {
      if (hit.index >= 0) tab.rowScroll.scroll_to_item(hit.index, "center");
      tab.sideScroll.scroll_to_item(1); // The box that tableView draws over the hit's column.
    } else {
      // No call scrolls to a place inside a text. So the preview draws an unseen box about where the
      // hit is, from the heights of the pieces and the hit's line in its own, and scrolls to that.
      const { list, heights } = found.basis, chunk = list[hit.chunk];
      let top = 0;
      for (let i = 0; i < hit.chunk; i++) top += heights[i];
      if (!(top >= 0) || !(heights[hit.chunk] >= 0)) { tab.spot = null; this.mdScroll.scroll_to_item(hit.chunk); return; }
      const zoom = settings()?.zoom || 1, columns = Math.max(20, ((this.width || 368) / zoom - 34) / 7);
      const margin = Math.max(40, Math.min(140, this.mdScroll.viewport_size().height / 3));
      const y = top + depth(chunk.text.slice(0, chunk.length), hit.start, columns) * heights[hit.chunk];
      tab.spot = { top: Math.max(0, y - margin), height: margin * 2 };
      this.mdScroll.scroll_to_item(list.length);
    }
  }

  findBar(t, found) {
    const { input, query } = this.finder, n = found?.hits.length ?? 0, none = Boolean(query) && !n && !found?.searching;
    const count = !query ? "" : n ? `${found.at + 1} / ${n >= MAX_HITS ? `${MAX_HITS}+` : n}` : none ? "No results" : "…";
    const button = (id, label, tip, act) => div().id(id).w(22).h(22).flex().flex_none().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => act(cx)).child(label);
    return h_flex().id("files-find-bar").h(30).flex_none().px(8).gap(4).items_center().border_t(1).border_color(t.border).text_size(12)
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.closeFind(cx); } })
      .child(h_flex().flex_1().min_w(0).h(22).px(6).gap(6).items_center().rounded(5).border_1().border_color(none ? t.blocked : t.border)
        .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
        .child(Input.new(input).flex_1().h_full().text_size(12).text_color(t.foreground)))
      .child(div().id("files-find-count").min_w(52).flex_none().text_size(11).text_color(none ? t.blocked : t.dim).child(count))
      .child(button("files-find-prev", "↑", "Previous (Shift+Enter)", cx => this.seek(this.tab(), cx, { by: -1 })))
      .child(button("files-find-next", "↓", "Next (Enter)", cx => this.seek(this.tab(), cx, { by: 1 })))
      .child(button("files-find-close", "×", "Close (Esc)", cx => this.closeFind(cx)));
  }

  save(tab, cx) {
    if (!tab?.state || !tab.dirty || tab.readonly || tab.saving) return;
    const value = tab.state.value();
    tab.saving = true;
    cx.spawn(async cx => {
      try {
        // Refused when the file on disk is no longer what was opened or last saved.
        await writeTextFile(tab.full, value, tab.saved);
        tab.saved = value;
        tab.dirty = tab.state.value() !== value;
        tab.stale = null;
      } catch (e) {
        notify({ title: `${tab.name} was not saved`, body: /stale|match|changed/i.test(String(e)) ? "The file changed on disk after it was opened. Copy your edits, close the tab and open the file again." : String(e), level: "error" });
      } finally { tab.saving = false; cx.notify(); }
    });
  }

  // Ctrl+X in the editor: cuts the selection, or the cursor's line when nothing is selected, as one
  // undo step.
  cutLine(cx) {
    const tab = this.tab(), state = tab?.state;
    if (!state || tab.readonly || this.mode !== "source") return;
    const { start, end } = state.selected_range(), text = state.value();
    if (start !== end) { cx.write_to_clipboard(text.slice(start, end)); state.replace(""); return; }
    if (!text) return;
    const from = text.lastIndexOf("\n", start - 1) + 1, next = text.indexOf("\n", start), to = next < 0 ? text.length : next + 1;
    cx.write_to_clipboard(next < 0 ? text.slice(from) + "\n" : text.slice(from, to));
    // The last line goes with the line break before it.
    state.set_selected_range({ start: next < 0 && from > 0 ? from - 1 : from, end: to });
    state.replace("");
  }

  // Closing a tab with unsaved edits takes a second click.
  close(tab, cx) {
    if (tab.dirty && !tab.confirm) { tab.confirm = true; cx.notify(); return; }
    const at = this.shownTabs().indexOf(tab), shown = this.tab() === tab;
    this.drop(tab);
    const left = this.shownTabs(), next = left[at] ?? left[at - 1];
    if (shown && next) this.reveal(next, cx); // It may not be read yet.
    else this.remember();
    cx.notify();
  }

  // After a delete: closes the tabs of what is gone, except those with unsaved edits.
  forget(path, cx) {
    const gone = full => full === path || full.startsWith(path + "/"), shown = this.tab();
    for (const tab of this.tabs.filter(tab => !tab.on && !tab.dirty && gone(tab.full))) this.drop(tab);
    for (const folder of [...this.folders]) if (gone(under(this.root, folder))) { this.folders.delete(folder); this.entries.delete(folder); }
    if (this.naming?.dir && gone(under(this.root, this.naming.dir))) this.endNaming(cx);
    const next = this.shownTabs()[0];
    if (shown && !this.tabs.includes(shown) && next) this.reveal(next, cx);
    else this.remember();
    if (this.context) this.context.catchUp = true; // refreshIfDue lists the folder again.
    cx.notify();
  }

  drop(tab) {
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    tab.state?.release(); tab.rowScroll?.release(); tab.sideScroll?.release();
  }

  tabStrip(t, tab) {
    return h_flex().id("files-tabs").flex_1().min_w(0).h_full().gap(2).items_center().overflow_x_scroll().children(this.shownTabs().map((item, i) => {
      const on = item === tab;
      return h_flex().id(`files-tab-${i}`).h(22).pl(8).pr(4).gap(5).flex_none().items_center().rounded(5).cursor_pointer()
        .text_color(on ? t.foreground : t.muted).when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).tooltip(item.full)
        .on_click((_e, cx) => this.reveal(item, cx))
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.close(item, cx); })
        .when(item.dirty, el => el.child(div().size(6).flex_none().rounded_full().bg(t.working)))
        .child(div().max_w(160).truncate().child(item.name))
        // On the shown tab and on pinned ones.
        .when(on || item.pinned, el => el.child(div().id(`files-tab-pin-${i}`).p(2).flex_none().rounded(4)
          .hover(s => s.bg(t.hover)).tooltip(item.pinned ? "Unpin: keep only in the space it was pinned from" : "Pin: show in every space")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.pin(item, cx); })
          .child(svg("mods/workspace-chrome/pin.svg").size(12).text_color(item.pinned ? t.accent : t.dim))))
        .child(div().id(`files-tab-close-${i}`).px(3).flex_none().rounded(4).text_color(item.confirm ? t.blocked : t.dim)
          .hover(s => s.bg(t.hover).text_color(item.confirm ? t.blocked : t.foreground)).tooltip(item.dirty ? "Unsaved edits: click twice to discard" : "Close")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.close(item, cx); })
          .child(item.confirm ? "discard?" : "×"));
    }));
  }

  // The folder that the tree's top visible row is in, as a tree path ("" is the root), or null
  // while the root's own row is at the top.
  // Every row is 28 px high, under the list's 6 px padding.
  crumbFolder() {
    if (!this.rowPaths.length) return null;
    const at = Math.floor((this.scroll.offset().y - 6 + 14) / 28);
    const path = this.rowPaths[Math.min(Math.max(at, 0), this.rowPaths.length - 1)];
    if (!path) return null;
    return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  }

  rootName() { return this.root?.split(/[\\/]/).filter(Boolean).pop() ?? this.root ?? ""; }

  // The right-click menu of a row (menu.js). `path` "" is the root.
  openMenu(path, dir) {
    if (!this.root) return;
    // Files on another machine cannot be written from here.
    openOverlay({ mod: "files-panel", kind: "popup", width: 200, props: { menu: {
      path: path ? under(this.root, path) : this.root, root: this.root, dir: dir ? path : path.slice(0, Math.max(0, path.lastIndexOf("/"))),
      folder: dir, create: !this.on, remove: !this.on && Boolean(path) } } });
  }

  // Keys while the tree has the keyboard, which a click on a file gives it. Keys typed in the name
  // box come through here too, so check that the tree itself has it.
  treeKey(e, cx) {
    if (this.naming || !this.treeFocus.is_focused()) return;
    if (e.keystroke === "delete" && !e.is_held) this.deletePicked(cx);
    else if (e.keystroke === "escape") { const pane = focused()?.pane; if (pane) run("pane.focus", { pane }); }
    else return;
    cx.stop_propagation();
  }

  // Only the clicked file that is still marked in the tree. The next file that shows after a delete
  // was not clicked, so pressing Delete again leaves it alone.
  deletePicked(cx) {
    const path = this.picked;
    if (!path || path !== this.shown || this.on) return;
    this.picked = null;
    cx.spawn(async cx => {
      if (await toTrash(path)) this.forget(path, cx);
      else openOverlay({ mod: "files-panel", kind: "dialog", width: 320, props: { menu: { path, forever: true } } });
    });
  }

  // One row of the tree. `path` "" is the root.
  row(path, name, dir, open, depth, t) {
    const full = path ? under(this.root, path) : this.root, mark = path && this.marks[full];
    this.rowPaths.push(path);
    return h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().when(!dir && this.shown === full, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (dir) { this.toggle(path, cx); return; }
        this.show(path, cx);
        this.picked = full; this.treeFocus.focus(); // For the Delete key (treeKey).
      })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openMenu(path, dir); })
      .child(dir ? svg(`mods/files-panel/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
      .child(svg(`mods/files-panel/${dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(name))
      .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark)));
  }

  // The box for a new file's or folder's name, as high as a row (crumbFolder counts on it).
  nameRow(depth, t) {
    const { dir, folder, input, error } = this.naming;
    this.rowPaths.push(boxPath(dir));
    return h_flex().id("files-new").h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center()
      .on_mouse_down("right", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.endNaming(cx); } })
      .child(div().w(12).flex_none())
      .child(svg(`mods/files-panel/${folder ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
      .child(h_flex().flex_1().min_w(0).h(24).px(6).items_center().rounded(5).border_1().border_color(error ? t.blocked : t.accent)
        .child(Input.new(input).flex_1().h_full().text_size(13).text_color(t.foreground)))
      .when(Boolean(error), el => el.child(div().id("files-new-error").max_w(170).flex_none().truncate().text_size(11).text_color(t.blocked).tooltip(error).child(error)));
  }

  rows(prefix, depth, out, t) {
    if (this.naming?.dir === prefix) out.push(this.nameRow(depth, t));
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path);
      out.push(this.row(path, entry.name, entry.dir, open, depth, t));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (this.menu) return this.menu.render();
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    this.followSpace(cx);
    // A file link clicked in a terminal (link.js) or a file picked in find-file: open it once, in a tab.
    const link = shared("files-panel.open");
    if (link?.path && link.at !== this.linked) {
      this.linked = link.at;
      // The value is persisted: an older one is a click from before a restart or a reload.
      if (Date.now() - link.at < 10000) this.open(link.path, link.on ?? null, cx);
    }
    // "New File" or "New Directory" picked in a row's menu (menu.js).
    const wanted = shared("files-panel.new");
    if (wanted && wanted.at !== this.wanted) {
      this.wanted = wanted.at;
      if (Date.now() - wanted.at < 10000 && wanted.root === this.root && !this.on) this.nameNew(wanted.dir, Boolean(wanted.folder), cx);
    }
    // A file or folder deleted from that menu.
    const deleted = shared("files-panel.deleted");
    if (deleted && deleted.at !== this.deletedAt) {
      this.deletedAt = deleted.at;
      if (Date.now() - deleted.at < 10000) this.forget(deleted.path, cx);
    }
    const t = theme();
    const tab = this.tab();
    // The tree marks the shown file when it is in this folder, on this machine.
    this.shown = tab && (tab.on ?? null) === (this.on ?? null) ? tab.full : null;
    const font = tab?.state ? settings() : null;
    const bare = props()?.bare === true;
    const header = bare ? 32 : 42, zoom = settings()?.zoom || 1;
    // With Pane gaps on, the tree and the preview are two cards that far apart, like split panes.
    const gap = tab ? Number(layoutOptions()?.pane_gaps) || 0 : 0;
    // Markdown files preview rendered unless the bar's MD toggle was turned off (remembered).
    const md = Boolean(tab?.state) && /\.(md|markdown)$/i.test(tab.name);
    const rendered = localStorage.getItem("md") !== "source" && !tab?.fresh;
    // CSV and TSV files show as a table unless the bar's Table toggle was turned off (remembered).
    const csv = Boolean(tab?.state) && isTable(tab.name), asTable = csv && localStorage.getItem("table") !== "source" && !tab.fresh;
    // An SVG shows as a picture unless the bar's SVG toggle was turned off (remembered).
    const picture = Boolean(tab) && isImage(tab.name), svgToggle = picture && isSvg(tab.name) && Boolean(tab.state);
    const asPicture = picture && !(svgToggle && (tab.fresh || localStorage.getItem("svg") === "source"));
    // What the find bar searches. Pictures have no text.
    const mode = this.mode = asTable ? "table" : asPicture ? "picture" : md && rendered ? "markdown" : tab?.state ? "source" : null;
    const finding = Boolean(this.finder) && Boolean(mode) && mode !== "picture", found = finding ? this.seek(tab, cx) : null;
    this.rowPaths = [];
    const rows = this.root ? [this.row("", this.rootName(), true, !this.folded, 0, t)] : [];
    if (this.root && !this.folded) this.rows("", 1, rows, t);
    const crumb = this.crumb = this.crumbFolder();
    // The whole path, dropping folders from the left when the panel is too narrow for it.
    const parts = crumb === null ? [] : [this.rootName(), ...crumb.split("/").filter(Boolean)], room = Math.max(12, Math.floor(((this.width || 368 * zoom) / zoom - 28) / 6.6));
    let crumbText = parts.join(" / ");
    for (let cut = 1; crumbText.length > room && cut < parts.length; cut++) crumbText = "… / " + parts.slice(cut).join(" / ");
    const endDrag = () => { if (this.drag) { this.drag = false; localStorage.setItem("split", String(this.split)); } };
    const treeHeight = tab && this.height ? Math.round(this.split * (this.height / zoom - header)) : null;
    return v_flex().id("files").size_full()
      // Ctrl+F while anything in the panel has the keyboard: the tree, the editor, the find bar itself.
      .on_key_down((e, cx) => {
        if (e.keystroke === "ctrl-f") { cx.stop_propagation(); this.openFind(cx); cx.notify(); }
      })
      .on_size_change((size, cx) => { this.height = size.height; this.width = size.width; cx.notify(); })
      .on_window_mouse_move((e, cx) => {
        if (dragColumn(this, e)) { cx.notify(); return; }
        if (!this.drag) return;
        if (e.pressed_button !== "left") { endDrag(); cx.notify(); return; }
        if (!e.local_position || !this.height) return;
        const top = header * zoom;
        this.split = Math.min(0.85, Math.max(0.15, (e.local_position.y - top) / (this.height - top)));
        cx.notify();
      })
      .on_window_mouse_up("left", (_e, cx) => { this.columnDrag = null; if (this.drag) { endDrag(); cx.notify(); } }).min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .when(gap > 0, el => el.bg(t.chrome))
      .child(v_flex().id("files-top").min_h(0).overflow_hidden()
        .when(treeHeight === null, el => el.flex_1()).when(treeHeight !== null, el => el.h(header + treeHeight).flex_none())
        .when(gap > 0, el => el.bg(t.background).rounded_b(11))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1())
        .child(div().id("files-find").p(4).flex_none().rounded(5).cursor_pointer().text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Find a file (Ctrl+P)").on_click(() => run("mod.open", { name: "find-file" }))
          .child(svg("mods/workspace-chrome/search.svg").size(14).text_color(t.muted))))
      .when(Boolean(this.root), el => el.child(h_flex().id("files-crumb").h(22).flex_none().px(14).items_center().text_size(11.5).text_color(t.muted)
        .when(crumb !== null, el => el.cursor_pointer().hover(s => s.text_color(t.foreground)).tooltip(`${crumb || this.rootName()} · click to scroll to this folder`)
          .on_click((_e, cx) => { this.scroll.scroll_to_item(this.rowPaths.indexOf(crumb)); cx.notify(); }))
        .child(div().min_w(0).truncate().child(crumbText))))
      .child(v_flex().id("files-tree").flex_1().min_h(0).track_focus(this.treeFocus).on_key_down((e, cx) => this.treeKey(e, cx))
        // Rows stop their own right-clicks: this is the empty space under them.
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openMenu("", true); })
        .overflow_y_scrollbar().track_scroll(this.scroll).p(6).children(rows)
        .when(Boolean(this.error) || (!this.folded && !this.naming && !this.entries.get("")?.length), el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      // The preview sits below the tree; drag the handle between them to resize.
      .when(Boolean(tab), el => el.child(div().id("files-panel-handle").h(gap || 5).flex_none().cursor_row_resize()
        .when(gap === 0, el => el.border_t(1).border_color(this.drag ? t.accent : t.border).hover(s => s.border_color(t.accent)))
        .when(gap > 0, el => el.bg(this.drag ? t.accent : t.chrome).hover(s => s.bg(t.accent)))
        .on_mouse_down("left", (_e, cx) => { this.drag = true; cx.stop_propagation(); cx.notify(); })))
      .when(Boolean(tab), el => el.child(v_flex().id("files-preview").flex_1().min_h(0).overflow_hidden()
        .when(gap > 0, el => el.bg(t.background).rounded_t(11))
        .child(h_flex().h(30).flex_none().px(8).gap(8).items_center().text_size(12).text_color(t.muted)
          .child(this.tabStrip(t, tab))
          .when(Boolean(tab?.partial), el => el.child(div().id("files-partial").flex_none().text_size(11).text_color(t.blocked)
            .tooltip("This file is over 8 MiB. Only the rows in its first 8 MiB are loaded, and sorting covers only those.").child("first 8 MiB")))
          .when(Boolean(tab?.readonly && tab.state && !asTable && !asPicture), el => el.child(div().flex_none().text_size(11).text_color(t.dim)
            .tooltip(tab.on ? "Files on another machine cannot be saved from here" : "Only part of this file is loaded").child("read-only")))
          .when(Boolean(tab?.dirty), el => el.child(div().id("files-save").px(6).h(20).flex_none().rounded(5).cursor_pointer()
            .text_size(11).items_center().flex().bg(t.selected).text_color(t.foreground).hover(s => s.bg(t.hover)).tooltip("Save (Ctrl+S)")
            .on_click((_e, cx) => this.save(tab, cx)).child(tab.saving ? "Saving…" : "Save")))
          .when(Boolean(mode) && mode !== "picture", el => el.child(div().id("files-find-toggle").p(4).flex_none().rounded(5).cursor_pointer()
            .when(finding, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).tooltip("Find in this file (Ctrl+F)")
            .on_click((_e, cx) => { if (this.finder) this.closeFind(cx); else this.openFind(cx); })
            .child(svg("mods/workspace-chrome/search.svg").size(12).text_color(finding ? t.foreground : t.muted))))
          .when(md, el => el.child(div().id("files-md-toggle").px(6).h(20).flex_none().rounded(5).cursor_pointer()
            .text_size(11).items_center().flex().tooltip(rendered ? "Show Markdown source" : "Render Markdown")
            .when(rendered, el => el.bg(t.selected).text_color(t.foreground)).hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { tab.fresh = false; localStorage.setItem("md", rendered ? "source" : "rendered"); cx.notify(); })
            .child("MD")))
          .when(csv, el => el.child(div().id("files-table-toggle").px(6).h(20).flex_none().rounded(5).cursor_pointer()
            .text_size(11).items_center().flex().tooltip(asTable ? "Show the source, to edit it" : "Show as a table")
            .when(asTable, el => el.bg(t.selected).text_color(t.foreground)).hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { tab.fresh = false; localStorage.setItem("table", asTable ? "source" : "table"); cx.notify(); })
            .child("Table")))
          .when(asPicture && Boolean(tab.picture?.width), el => el.child(div().flex_none().text_size(11).text_color(t.dim)
            .child(`${Math.round(tab.picture.width)} × ${Math.round(tab.picture.height)}`)))
          .when(svgToggle, el => el.child(div().id("files-svg-toggle").px(6).h(20).flex_none().rounded(5).cursor_pointer()
            .text_size(11).items_center().flex().tooltip(asPicture ? "Show the source, to edit it" : "Show as a picture")
            .when(asPicture, el => el.bg(t.selected).text_color(t.foreground)).hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { tab.fresh = false; localStorage.setItem("svg", asPicture ? "source" : "picture"); cx.notify(); })
            .child("SVG")))
        )
        .when(Boolean(tab?.stale && tab.dirty && tab.state), el => el.child(this.staleBar(t, tab)))
        .when(finding, el => el.child(this.findBar(t, found)))
        .child(asTable ? tableView(this, t, tab, cx, found)
          : asPicture ? pictureView(t, tab.picture, cx)
          : md && rendered ? this.markdown(t, tab, cx, found)
          : mode === "source" && found?.hits.length ? linesView(this, t, tab, found, font)
          : tab?.state
          ? v_flex().flex_1().min_h(0).key_context("FilesEditor").on_action("files-cut", (_e, cx) => this.cutLine(cx))
            .child(Editor.new(tab.state).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0))
          : div().p(12).text_color(t.dim).child(tab?.error || "Loading file…"))));
  }
}
