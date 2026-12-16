// The right-click menu of a row in the tree. main.js opens this mod once more as a popup, with
// props `menu`: { path, root, dir, folder, create, remove, forever }. `dir` is the tree path of the folder for
// a new file or folder; `folder` says that the row is one; `remove` is false for the root row.
// With `forever` it only asks whether to delete for good (the Delete key, when the trash failed).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, exec, notify, props, setShared, theme } from "herdr";

// Moves a file or folder to the trash. False when there is no trash on its disk, or no `gio`.
export async function toTrash(path) {
  const r = await exec("gio", ["trash", "--", path]).catch(() => null);
  return r?.code === 0;
}

export class RowMenu {
  constructor(menu, cx) {
    this.menu = menu; this.at = 0; this.question = null; this.busy = false;
    this.name = menu.path.split("/").pop();
    this.focus = cx.focus_handle();
    this.focus.focus();
    // The panel reads this in render() and shows the name box.
    const ask = folder => () => { this.close(); setShared("files-panel.new", { root: menu.root, dir: menu.dir, folder, at: Date.now() }); };
    this.items = [
      ...(menu.create ? [{ label: "New File", icon: "plus", action: ask(false) }, { label: "New Directory", icon: "folder-plus", action: ask(true) }] : []),
      { label: "Copy Path", icon: "file-text", action: cx => {
        this.close();
        cx.write_to_clipboard(menu.path);
        notify({ title: "Path copied", body: menu.path, timeout: 2000 });
      } },
      ...(menu.remove ? [{ label: menu.folder ? "Delete Directory" : "Delete File", icon: "x", danger: true, separated: true, action: cx => this.remove(cx) }] : []),
    ];
    if (menu.forever) this.askForever(cx);
  }

  close() { closeOverlay(props().overlay); }

  // Asks in the menu's place. Cancel comes first, so that a stray Enter deletes nothing.
  confirm(question, action, cx) {
    this.question = question; this.at = 0;
    this.items = [{ label: "Cancel", action: () => this.close() }, { label: "Delete", icon: "x", danger: true, action }];
    cx.notify();
  }

  // The popup stays open until it is done: closing it would end its tasks.
  task(work, cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async cx => {
      try { await work(cx); }
      catch (e) { this.close(); notify({ title: `${this.name} was not deleted`, body: String(e?.message ?? e), level: "error" }); }
      finally { this.busy = false; cx.notify(); }
    });
  }

  // A folder with anything in it, hidden files too, is asked about first.
  remove(cx) {
    this.task(async cx => {
      if (this.menu.folder) {
        // Without a / at the end, a link to a folder counts as empty: only the link goes.
        const r = await exec("sh", ["-c", 'set -e; [ -L "$1" ] || ls -A -- "$1" >/dev/null; find "$1" -mindepth 1 2>/dev/null | head -n 1001 | wc -l', "files", this.menu.path]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot look into this directory");
        const count = Number(r.stdout.trim());
        if (count) {
          this.confirm(`Delete ${this.name} and the ${count > 1000 ? "more than 1,000 items" : count === 1 ? "1 item" : `${count} items`} in it?`, cx => this.task(cx => this.trash(cx), cx), cx);
          return;
        }
      }
      await this.trash(cx);
    }, cx);
  }

  async trash(cx) {
    if (await toTrash(this.menu.path)) this.done();
    else this.askForever(cx);
  }

  askForever(cx) {
    this.confirm(`${this.name} cannot go to the trash. Delete it for good?`, cx => this.task(async () => {
      const gone = await exec("rm", [this.menu.folder ? "-rf" : "-f", "--", this.menu.path]);
      if (gone.code !== 0) throw new Error(gone.stderr.trim() || "Cannot delete it");
      this.done();
    }, cx), cx);
  }

  // The panel reads this in render(), closes the tabs and lists the folder again.
  done() {
    setShared("files-panel.deleted", { path: this.menu.path, at: Date.now() });
    this.close();
  }

  render() {
    const t = theme(), count = this.items.length;
    return v_flex().id("files-menu").track_focus(this.focus).w_full().p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.close();
        else if (e.key === "up" || e.key === "down") this.at = (this.at + (e.key === "down" ? 1 : count - 1)) % count;
        else if (e.key === "enter") { if (!this.busy) this.items[this.at].action(cx); }
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .when(Boolean(this.question), el => el.child(div().px(8).py(6).text_color(t.foreground).child(this.question ?? "")))
      .children(this.items.flatMap((item, i) => [
        ...(item.separated ? [div().mx(7).my(4).h(1).flex_none().bg(t.border)] : []),
        h_flex().id(`files-menu-${i}`).h(31).px(8).gap(9).flex_none().items_center().rounded(7).cursor_pointer()
          .text_color(item.danger ? t.blocked : t.foreground).when(i === this.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { if (!this.busy) item.action(cx); })
          .when(Boolean(item.icon), el => el.child(svg(`mods/workspace-chrome/${item.icon}.svg`).size(14).flex_none().text_color(item.danger ? t.blocked : t.muted)))
          .child(div().flex_1().truncate().child(item.label)),
      ]));
  }
}
