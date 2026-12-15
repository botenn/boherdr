// Changed from Herdr app 0.1.21's defaults/mods/sheet-pane/main.js (Apache 2.0). See README.md.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, terminals, spaces, hc, notify } from "herdr";

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

export default class Pane extends View {
  init() { this.hovered = false; }

  // `command`: an app command and its args, or a function to call with the click's cx.
  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (typeof command === "function") command(cx);
        else run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  // In a split tab the X puts the terminal back in the side tree as a tab of its own, still running:
  // park takes its pane away, then the core's tab labels give it a new tab without showing it.
  // It goes to the space it was dragged from (label `sidetree.home`) when that still exists.
  minimize(p, cx) {
    const address = p.terminal;
    const machine = address.includes("/") ? address.split("/")[0] : null;
    const local = id => machine && id.startsWith(`${machine}/`) ? id.slice(machine.length + 1) : id;
    const all = spaces();
    const wanted = terminals().find(k => k.address === address)?.labels?.["sidetree.home"];
    const target = all.find(s => (s.machine ?? null) === machine && local(s.id) === wanted)
      ?? all.find(s => s.tabs.some(tab => tab.id === p.tab));
    if (!target) return;
    cx.spawn(async cx => {
      run("terminal.park", { terminal: address });
      for (let i = 0; i < 60 && panes().some(o => o.terminal === address); i++) await cx.sleep(50);
      const tab = "tb" + Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
      let moved = false;
      try { moved = (await hc(["label", address, `herdr.space=${local(target.id)}`, `herdr.tab=${tab}`])).code === 0; } catch {}
      if (!moved) {
        // Never leave it without a pane.
        run("terminal.keep", { terminal: address });
        notify({ title: "Couldn't move it to the side tree", body: "It went to a new tab here instead.", level: "warning", timeout: 5000 });
        return;
      }
      // A name given to the pane follows it to its tab.
      if (!p.name) return;
      const id = machine ? `${machine}/${tab}` : tab;
      for (let i = 0; i < 60 && !spaces().some(s => s.tabs.some(k => k.id === id)); i++) await cx.sleep(50);
      run("tab.rename", { id, name: p.name });
    });
  }

  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(all.filter(o => o.tab === p.tab).length > 1 && p.terminal
          ? this.button(t, `ph-x-${pane}`, "close", cx => this.minimize(p, cx)).tooltip("Back to the side tree (keeps running)")
          : this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
