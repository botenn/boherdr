// The table view of a CSV or TSV file in the preview. Read-only: edits happen in the source view.
import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { notify, settings } from "herdr";
import { table, sorted } from "./csv.js";
import { lit } from "./find.js";

const ROW = 26;

// The tab's parsed table, or null while the first one is being made. It is made again when the
// tab's text changed, in the background; until then the old one shows. Widths and sort survive that.
function tableOf(tab, cx) {
  const text = tab.raw ?? (tab.dirty ? tab.state.value() : tab.saved);
  if (tab.table?.text === text || tab.making?.text === text) return tab.table ?? null;
  const making = tab.making = { text };
  cx.spawn(async cx => {
    const pause = () => cx.sleep(1), data = await table(tab.name, text, pause), old = tab.table;
    if (old && old.columns === data.columns) {
      data.widths = old.widths;
      if (old.sort) { data.order = await sorted(data, old.sort, pause); data.sort = old.sort; }
    }
    if (tab.making !== making) return;
    tab.table = data; tab.making = null;
    cx.notify();
  });
  return tab.table ?? null;
}

// The newest click wins when a big table is still being sorted by the one before.
function sortBy(data, sort, cx) {
  const sorting = data.sorting = { column: sort?.column };
  cx.notify();
  cx.spawn(async cx => {
    const order = await sorted(data, sort, () => cx.sleep(1));
    if (data.sorting !== sorting) return;
    data.order = order; data.sort = sort; data.sorting = null;
    cx.notify();
  });
}

// Moves and ends a column drag; the panel's root calls these, so the pointer can leave the header.
export function dragColumn(view, e) {
  const drag = view.columnDrag;
  if (!drag) return false;
  if (e.pressed_button !== "left") { view.columnDrag = null; return true; }
  drag.data.widths[drag.column] = Math.min(1200, Math.max(36, Math.round(drag.width + (e.position.x - drag.x) / (settings()?.zoom || 1))));
  return true;
}

// `found` has the find bar's hits (seek in main.js): their cells are painted.
export function tableView(view, t, tab, cx, found) {
  const data = tableOf(tab, cx);
  if (!data) return div().p(12).text_color(t.dim).child("Loading table…");
  const { rows, numbers, order, widths, sort } = data;
  if (!rows.length) return div().p(12).text_color(t.dim).child("Empty file");
  const id = `files-table-${tab.id}`;
  const total = widths.reduce((sum, w) => sum + w, 0);
  const gutter = String(numbers[numbers.length - 1]).length * 7.5 + 18;
  // One line per cell, and no more text than a column can show.
  const shown = text => text === undefined ? "" : (text.length > 300 ? text.slice(0, 300) : text).replace(/\s*[\r\n]+\s*/g, " ⏎ ");
  const copy = (row, x, cx) => {
    let column = 0;
    for (let edge = widths[0]; column < widths.length && x >= edge; edge += widths[++column]);
    const value = rows[row]?.[column];
    if (value === undefined) return;
    cx.stop_propagation(); cx.write_to_clipboard(value);
    notify({ title: "Cell copied", body: value.length > 120 ? value.slice(0, 120) + "…" : value || "(empty)", timeout: 2000 });
  };
  const zoom = settings()?.zoom || 1;
  const marks = found?.mode === "table" ? found.marks : null, current = marks ? found.hits[found.at] : null;
  const paint = (el, r, c) => marks?.get(r)?.includes(c) ? el.bg(lit(t, current?.row === r && current.column === c)) : el;
  // An unseen box over the current hit's column: goTo scrolls sideways to it.
  const left = current ? widths.slice(0, current.column).reduce((sum, w) => sum + w, 0) : 0;
  const stripe = (el, i) => el.h(ROW).items_center().border_b(1).border_color(t.border).when(i % 2 === 1, el => el.bg(t.surface));
  const header = h_flex().id("files-table-header").h(ROW).w(total).flex_none().bg(t.raised).border_b(1).border_color(t.border)
    .on_mouse_down("right", (e, cx) => { if (e.local_position) copy(0, e.local_position.x / zoom, cx); })
    .children(widths.map((width, c) => paint(h_flex().id(`files-table-head-${c}`).relative().w(width).h_full().flex_none().px(8).gap(4).items_center(), 0, c)
      .border_r(1).border_color(t.border).cursor_pointer().hover(s => s.bg(t.hover)).tooltip(shown(rows[0][c]) || `Column ${c + 1}`)
      .on_click((_e, cx) => {
        sortBy(data, sort?.column !== c ? { column: c, down: false } : sort.down ? null : { column: c, down: true }, cx);
      })
      .child(div().min_w(0).truncate().font_medium().text_color(t.foreground).child(shown(rows[0][c])))
      .when(data.sorting?.column === c, el => el.child(div().flex_none().text_color(t.dim).child("…")))
      .when(!data.sorting && sort?.column === c, el => el.child(div().flex_none().text_color(t.accent).child(sort.down ? "↓" : "↑")))
      .child(div().id(`files-table-edge-${c}`).absolute().top(0).bottom(0).right(0).w(7).cursor_col_resize().hover(s => s.bg(t.accent))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); view.columnDrag = { data, column: c, width: widths[c], x: e.position.x }; })
        .on_click((_e, cx) => cx.stop_propagation()))));
  // The numbers and the cells are two lists on one scroll handle, so the numbers stay put sideways.
  // The numbers come last: a sideways wheel also moves the handle, until the cells' list clamps it.
  return h_flex().id("files-table").flex_1().min_h(0).w_full().relative().pl(gutter).items_start().overflow_hidden().text_size(12).border_t(1).border_color(t.border)
    .child(div().flex_1().min_w(0).h_full().relative()
      .child(div().id(`${id}-sideways`).size_full().relative().overflow_x_scrollbar().track_scroll(tab.sideScroll)
        .child(v_flex().w(total).h_full()
          .child(header)
          .child(div().id("files-table-cells").flex_1().min_h(0).w(total)
            .on_mouse_down("right", (e, cx) => {
              if (!e.local_position) return;
              copy(order[Math.floor((e.local_position.y / zoom + tab.rowScroll.offset().y) / ROW)], e.local_position.x / zoom, cx);
            })
            .child(v_virtual_list(id, order.length, ROW, i => String(order[i]),
              range => order.slice(range.start, range.end).map((r, i) => stripe(h_flex(), range.start + i).w(total)
                .children(widths.map((width, c) => paint(div().w(width).flex_none().px(8).truncate(), r, c).child(shown(rows[r][c]))))))
              .track_scroll(tab.rowScroll).size_full())))
        .child(div().absolute().top(0).h(1).left(left).w(current ? widths[current.column] : 0)))
      .child(div().absolute().top(ROW).bottom(0).left(0).right(0).child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0())))
    .child(v_flex().absolute().top(0).bottom(0).left(0).w(gutter).border_r(1).border_color(t.border).text_color(t.dim)
      .child(div().h(ROW).flex_none().bg(t.raised).border_b(1).border_color(t.border))
      .child(div().flex_1().min_h(0).child(v_virtual_list(`${id}-numbers`, order.length, ROW, i => String(order[i]),
        range => order.slice(range.start, range.end).map((r, i) => stripe(h_flex(), range.start + i).w_full().px(8).justify_end().child(String(numbers[r]))))
        .track_scroll(tab.rowScroll).size_full())));
}
