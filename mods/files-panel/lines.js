// A file's source as plain lines with the find bar's hits painted, in place of the editor, which
// cannot paint them. Read-only and without syntax colors; the editor is back when the bar closes.
import { div } from "gpui-kit";
import { h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { lit } from "./find.js";

const CUT = 2000; // The most of a line that is drawn.
const show = text => text.replace(/\t/g, "  ");

// `found` is from seek in main.js: its basis has the lines, its marks each line's hits.
export function linesView(view, t, tab, found, font) {
  const { list, longest } = found.basis, current = found.hits[found.at], id = `files-lines-${tab.id}`;
  const size = font?.font_size || 14, row = Math.round(size * 1.65), wide = size * 0.62;
  const total = Math.max(200, Math.min(longest, CUT) * wide + 60), gutter = String(list.length).length * wide + 26;
  const line = i => {
    const text = list[i].length > CUT ? list[i].slice(0, CUT) : list[i], marks = found.marks.get(i);
    const el = h_flex().h(row).w(total).flex_none().items_center().whitespace_nowrap();
    if (!marks) return el.child(show(text));
    const parts = [];
    let at = 0;
    for (const hit of marks) {
      if (hit.from >= text.length) break;
      if (hit.from > at) parts.push(div().flex_none().child(show(text.slice(at, hit.from))));
      parts.push(div().flex_none().rounded(2).bg(lit(t, hit === current)).child(show(text.slice(hit.from, hit.to))));
      at = hit.to;
    }
    if (at < text.length) parts.push(div().flex_none().child(show(text.slice(at))));
    return el.children(parts);
  };
  const rows = draw => range => Array.from({ length: range.end - range.start }, (_, n) => draw(range.start + n));
  // An unseen box over the current hit: goTo scrolls sideways to it.
  const left = current ? Math.max(0, Math.min(current.from, CUT) * wide - 60) : 0;
  // Two lists on one scroll handle, the numbers last, as in table.js.
  return h_flex().id("files-lines").flex_1().min_h(0).w_full().relative().pl(gutter).items_start().overflow_hidden()
    .font_family(font?.font_family).text_size(size).text_color(t.foreground)
    .child(div().flex_1().min_w(0).h_full().relative()
      .child(div().id(`${id}-sideways`).size_full().relative().overflow_x_scrollbar().track_scroll(view.lineSide)
        .child(div().w(total).h_full().pl(10).child(v_virtual_list(id, list.length, row, i => String(i), rows(line)).track_scroll(view.lineScroll).size_full()))
        .child(div().absolute().top(0).h(1).left(left).w(current ? Math.min(total - left, (current.to - current.from) * wide + 200) : 0)))
      .child(div().absolute().inset_0().child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0())))
    .child(div().absolute().top(0).bottom(0).left(0).w(gutter).text_color(t.dim)
      .child(v_virtual_list(`${id}-numbers`, list.length, row, i => String(i), rows(i => h_flex().h(row).w_full().pr(10).justify_end().child(String(i + 1))))
        .track_scroll(view.lineScroll).size_full()));
}
