// The number on the Changes button: how many files git reports changed where the Changes panel looks.
import { spaces, panes, focused, exec, watchFolder, window, checking } from "herdr";

// Both as in the shipped changes mod, so the number matches the length of its list.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
// Writes nothing under .git, so the folder watch does not see its own read.
const STATUS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"];

// Keeps `view.changed` current: on a move to another folder, on a file change (local repos), and every 10 s.
export function countChanges(view, cx) {
  const s = { key: null, root: null, watch: null, dirty: false, loading: false, pollAt: 0, watchAt: 0 };
  view.changed = 0;

  const watch = (root, cx) => {
    if (s.watch?.root === root) return;
    s.watch?.pending?.cancel();
    const mine = s.watch = root ? { root } : null;
    if (!mine) return;
    cx.spawn(async () => {
      try {
        while (s.watch === mine) {
          mine.pending = watchFolder(root);
          if ((await mine.pending).length && s.watch === mine) s.dirty = true;
        }
      } catch {
        if (s.watch === mine) s.watch = null;
      }
    });
  };

  const tick = cx => {
    if (checking() || s.loading || window()?.active === false) return;
    const { cwd, on } = location(), key = JSON.stringify([on, cwd]), now = Date.now();
    const moved = key !== s.key;
    if (!moved && !(s.dirty && now >= s.watchAt) && now < s.pollAt) return;
    if (moved) s.root = null;
    s.key = key; s.dirty = false; s.loading = true;
    cx.spawn(async cx => {
      const started = Date.now();
      let count = 0;
      try {
        if (cwd && !s.root) {
          const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
          s.root = top.code === 0 ? top.stdout.trim() : null;
        }
        if (cwd && s.root) {
          const status = await exec("git", STATUS, { cwd: s.root, on });
          if (status.code === 0) count = status.stdout.split("\0").filter(Boolean).length;
        }
      } catch {
        // Couldn't ask (the machine is away): keep the number of the folder it is still in.
        count = moved ? 0 : view.changed;
      }
      watch(on ? null : s.root, cx);
      // A slow git (a huge repo) waits longer before its next run.
      const finished = Date.now(), took = finished - started, delay = took < 500 ? 0 : Math.min(60000, 5 * took);
      s.watchAt = finished + delay;
      s.pollAt = finished + Math.max(10000, delay);
      s.loading = false;
      if (count !== view.changed) { view.changed = count; cx.notify(); }
    });
  };

  cx.timer.every(500, tick);
  tick(cx);
}
