// Draws a picture that images.js made ready: { src } or { error }, plus the size once it is known.
import { div, image } from "gpui-kit";
import { settings } from "herdr";

// The app has no call for a picture's size, so it is first laid out unseen at its own size.
function measure(asset, id, cx) {
  if (!asset.waiting) {
    asset.waiting = true;
    cx.spawn(async cx => { await cx.sleep(8000); if (!asset.width) { asset.failed = true; cx.notify(); } });
  }
  return div().absolute().top(0).left(0).opacity(0).child(div().id(`${id}-size`).flex_none().child(image(asset.src).flex_none())
    .on_size_change((size, cx) => {
      const zoom = settings()?.zoom || 1;
      if (size.width < 1 || size.height < 1 || asset.width) return;
      asset.width = size.width / zoom; asset.height = size.height / zoom; asset.failed = false;
      cx.notify();
    }));
}

const note = (t, text) => div().text_size(12).text_color(t.dim).child(text);

// The picture alone, shrunk to fit the preview and never enlarged.
export function pictureView(t, asset, cx) {
  const box = div().id("files-picture").relative().flex_1().min_h(0).overflow_hidden().p(12).flex().items_center().justify_center();
  if (!asset || asset.error) return box.child(note(t, asset?.error || "Loading picture…"));
  if (!asset.width) return box.child(note(t, asset.failed ? "Cannot show this picture" : "Loading picture…")).child(measure(asset, "files-picture", cx));
  return box.child(image(asset.src).size_full().max_w(asset.width).max_h(asset.height));
}

// A picture in Markdown, at most `room` wide. `width` is the one an <img> tag asks for.
export function inlinePicture(t, asset, { id, alt, width, room, path, open }, cx) {
  const box = div().id(id).relative().flex_none().max_w_full().overflow_hidden();
  if (!asset || asset.error || !asset.width) {
    const problem = asset?.error || (asset?.failed ? "Cannot show this picture" : "");
    return box.child(note(t, problem ? `${alt || path.split("/").pop()} · ${problem}` : "Loading picture…")).tooltip(path)
      .when(Boolean(asset?.src), el => el.child(measure(asset, id, cx)));
  }
  const asked = parseFloat(width) > 0 ? (/%\s*$/.test(width) ? room * parseFloat(width) / 100 : parseFloat(width)) : asset.width;
  const w = Math.max(1, Math.min(asked, room));
  return box.cursor_pointer().tooltip(alt || path).on_click((_e, cx) => open(cx))
    .child(image(asset.src).w(w).h(Math.max(1, w * asset.height / asset.width)));
}
