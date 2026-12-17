// Changed from Herdr app 0.1.21's defaults/mods/sheet-side/main.js (Apache 2.0). See README.md.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, closeOverlay, focused, hc, keys, layout, notify, openOverlay, panes, props, run, setAgentOrder, settings, shared, spaces, terminals, theme, updates, window } from "herdr";
import { AgentList, appIcon, groupedBySpace } from "./agents.js";
import { SidebarMenu, formatShortcut, icon } from "./menus.js";
import { SpaceList } from "./spaces.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

// The most agents the Agent activity panel lists.
const ACTIVITY_LIMIT = 50;
const ACTIVITY_ROW = 28;

export default class SheetSide extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu) { this.menu = new SidebarMenu(options, cx); return; }
    // Opened as the preview of where a dragged row would land.
    if (options?.drop) { this.drop = true; return; }
    this.part = options?.part ?? "spaces";
    const persist = !checking();
    if (this.part === "spaces") {
      this.spaces = new SpaceList(cx, persist);
      this.scroll = ScrollHandle.new();
    } else if (this.part === "agents") {
      this.agents = new AgentList(cx, persist);
    } else if (this.part === "tree") {
      this.spaces = new SpaceList(cx, persist);
      this.agents = new AgentList(cx, persist);
      this.agents.onPress = (source, e) => this.pressRow(source, e);
      this.spaces.onCardMove = (space, cx) => { if (this.drag?.space !== space) this.overTab(null, cx); };
      this.scroll = ScrollHandle.new();
      this.activityOpen = localStorage.getItem("activity.open") === "true";
      // The list's height in px before zoom, as last dragged; five rows until then.
      this.activityHeight = Number(localStorage.getItem("activity.height")) || 5 * ACTIVITY_ROW;
    }
  }

  button(t, id, glyph, label, action) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(icon(glyph, 15));
  }

  search(t, mac, width) {
    const hint = formatShortcut(keys().find(k => k.section === "global" && k.action === "app.palette")?.keys, mac);
    return h_flex().id("sheet-search").h(28).flex_1().min_w(0).items_center().px(9).gap(8).rounded(7)
      .bg(t.hover).text_color(t.dim).hover(s => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("app.palette"))
      .child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Search or run"))
      .when(Boolean(hint) && width >= 210, el => el.child(div().flex_none().text_size(11).child(hint)));
  }

  top(t, narrow, mac, width) {
    const label = narrow ? "Expand sidebar" : sidebarMode() === "hide" ? "Hide sidebar" : "Fold sidebar";
    const toggle = this.button(t, "sheet-sidebar-toggle", "sidebar", label,
      toggleSidebar);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      // The bottom expand button stays clear of the native title bar at any zoom.
      const rail = h_flex().size_full().justify_center();
      return hasLights && window()?.titlebar === "none" ? rail : rail.pt(11).items_center().child(toggle);
    }

    // The window buttons take this row's left side, so the search field sits under them.
    // pt(11): the row's middle meets the tab labels' (46 - 35/2), one line across the top.
    if (hasLights) return h_flex().size_full().pt(11).pr(8).items_center().justify_end().child(toggle);
    return h_flex().size_full().pt(11).pl(10).pr(8).gap(3).items_center().child(this.search(t, mac, width)).child(toggle);
  }

  // "Agents 12": the window has no status row to count them. Grouped by space, no
  // "Needs you" group says how many need you, so the heading does.
  agentsTitle(t) {
    const list = agents();
    const needs = groupedBySpace() ? list.filter(a => a.status === "blocked").length : 0;
    return h_flex().gap(6).items_center().child("Agents")
      .when(list.length > 0, el => el.child(div().text_color(t.dim).opacity(0.8).child(String(list.length))))
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
  }

  heading(t, title) {
    return h_flex().h(30).flex_none().px(8).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim).child(title);
  }

  footer(t, narrow) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    const label = machine ?? "This computer";
    const openMachines = () => openOverlay({ mod: "side-tree", kind: "popup", width: 220, height: 320,
      props: { menu: "machines" } });
    const { app, mode } = updates();
    const settings = this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))
      .relative().when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(div().absolute().top(3).right(3).size(5).rounded_full().bg(t.accent)));
    if (narrow) return h_flex().size_full().items_center().justify_center()
      .child(this.button(t, "sheet-machines", machine ? "server" : "monitor", label, openMachines).w(22))
      .child(settings.w(22));

    // A hairline like the one over Agents: a long list ends here instead of running into the footer.
    return h_flex().size_full().px(8).items_center().justify_between().border_t(1).border_color(t.border)
      .child(h_flex().id("sheet-machines").h(28).min_w(0).px(8).gap(9).items_center().rounded(7)
        .text_size(12.5).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().on_click(openMachines)
        .child(icon(machine ? "server" : "monitor", 15))
        .child(div().min_w(0).truncate().child(label)).child(icon("chevron-down", 13)))
      .child(settings);
  }

  revealSpace() {
    if (this.spaces.activeAt >= 0) this.scroll.scroll_to_item(this.spaces.activeAt);
  }

  cancelSpaceDrag(cx) {
    if (this.spaces.pressed === null) return;
    this.spaces.pressed = this.spaces.over = null;
    cx.notify();
  }

  spaceList(t, narrow, mac, width) {
    const searchRow = mac && !narrow && !window()?.fullscreen;
    const allSpaces = spaces();
    const spaceRows = this.spaces.rows(t, narrow, allSpaces);
    const active = allSpaces.find(s => s.active)?.id;
    if (active !== this.revealed || this.spaces.activeAt !== this.revealedAt || this.narrow !== narrow) {
      this.revealed = active;
      this.revealedAt = this.spaces.activeAt;
      this.narrow = narrow;
      this.revealSpace();
    }
    return v_flex().size_full().min_h(0).text_size(13)
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") this.cancelSpaceDrag(cx);
      })
      .when(searchRow, el => el.child(h_flex().flex_none().px(8).child(this.search(t, mac, width))))
      .child(this.heading(t, narrow ? "" : "Spaces").mt(1).mx(narrow ? 0 : 8)
        .when(narrow, el => el.justify_center().px(0))
        .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new"))))
      .child(v_flex().id("sheet-spaces").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        .on_size_change((_size, cx) => {
          if (this.spaces.activeAt < 0) return;
          this.revealSpace();
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => this.spaces.drop(cx))
        .children(spaceRows));
  }

  agentList(t, narrow) {
    const grouped = groupedBySpace();
    const sort = this.button(t, "sheet-agent-sort", grouped ? "layers" : "clock",
      `Sort agents: ${grouped ? "Grouped by space" : "Priority"}`,
      () => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }));
    return v_flex().size_full().min_h(0).text_size(13)
      .when(!narrow, el => el.child(this.heading(t, this.agentsTitle(t)).mx(8).mt(6).child(sort)))
      .when(!narrow && agents().length === 0, el => el.child(div().px(16).text_size(12).line_height("18px").text_color(t.dim)
        .tooltip("Older versions and agents inside tmux may not report it.")
        .child("Agents show up here once they report their status.")))
      .child(v_flex().id("sheet-agents").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").children(this.agents.rows(t, narrow)))
      .when(narrow, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("sheet-agents-expand").text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
  }

  // Dragging an agent or tab row inside its space's card reorders the tabs. Onto the main panel, it
  // moves that terminal into the shown tab, split beside the focused pane on the side it was dropped.
  // `terminal`: null for a row that can only be reordered. `inSplit`: a pane of a split, which has no
  // place of its own in the order (its split row has).
  pressRow(source, e) {
    this.drag = { ...source, x: e.position.x, y: e.position.y, active: false, zone: null, over: null };
  }

  // The tab a dragged row is over, in the same space, or null.
  overTab(tab, cx) {
    const d = this.drag;
    if (!d?.active) return;
    const over = d.inSplit || tab === d.tab ? null : tab;
    if (d.over === over) return;
    d.over = over;
    cx.notify();
  }

  // The dragged tab takes the place of the one it is dropped on.
  moveTab(d) {
    const index = spaces().find(s => s.id === d.space)?.tabs.findIndex(tab => tab.id === d.over) ?? -1;
    if (index !== -1) run("tab.move", { id: d.tab, index: index + 1 });
  }

  // All rows of one tab (an agent and its helpers, a split and its panes), with the line that shows
  // where a dragged tab would land: below this one when it comes from above, else above it.
  tabBlock(t, space, tab, rows, extra) {
    const d = this.drag;
    const place = id => space.tabs.findIndex(x => x.id === id);
    const below = d?.over === tab.id && place(d.tab) < place(tab.id);
    return v_flex().id(`tree-block-${tab.id}`).relative().flex_none()
      .when(Boolean(d?.active) && !d.inSplit && d.tab === tab.id, el => el.opacity(0.5))
      .on_mouse_move((_e, cx) => { if (this.drag?.space === space.id) this.overTab(tab.id, cx); })
      .children(rows)
      .when(d?.over === tab.id, el => el.child(div().absolute().left(extra + 4).right(4).h(2).rounded(1).bg(t.accent)
        .when(below, line => line.bottom(0)).when(!below, line => line.top(0))));
  }

  // Off the list there is nowhere to land: take the line away.
  leaveList(e, cx) {
    const p = e.position, b = e.bounds;
    if (p.x >= b.x && p.y >= b.y && p.x <= b.x + b.width && p.y <= b.y + b.height) return;
    this.spaces.dragOver(null, cx);
    this.overTab(null, cx);
  }

  // The side of the main panel under `pos` (window px) and the half it stands for, or null outside it.
  dropZone(pos) {
    const z = settings()?.zoom || 1, root = layout();
    const sidebar = findNode(root, SIDEBAR.id), panel = findNode(root, "panel");
    const work = shared("workspace.work_width");
    if (!this.treeHeight) return null;
    // shortcut: the main layout's sizes (46 px top bar, 32 px sidebar footer, 8 px margins).
    const x0 = (sidebar?.size?.px ?? DEFAULT_SIDEBAR_WIDTH) * z, y0 = 46 * z;
    const y1 = y0 + this.treeHeight + (32 - 8) * z;
    const x1 = typeof work === "number" ? x0 + work - 8 * z - (panel && !panel.hidden ? (panel.size?.px ?? 368) * z : 0) : null;
    if (pos.x < x0 || pos.y < y0 || pos.y > y1 || (x1 !== null && pos.x > x1)) return null;
    if (x1 === null) return { side: "right", rect: null };
    const w = x1 - x0, h = y1 - y0, u = (pos.x - x0) / w, v = (pos.y - y0) / h;
    const side = [["left", u], ["right", 1 - u], ["top", v], ["bottom", 1 - v]].reduce((a, b) => b[1] < a[1] ? b : a)[0];
    const rect = side === "left" ? [x0, y0, w / 2, h] : side === "right" ? [x0 + w / 2, y0, w / 2, h]
      : side === "top" ? [x0, y0, w, h / 2] : [x0, y0 + h / 2, w, h / 2];
    return { side, rect };
  }

  showDrop(zone) {
    if (this.dropOverlay) closeOverlay(this.dropOverlay);
    this.dropOverlay = null;
    if (!zone?.rect) return;
    const z = settings()?.zoom || 1, [x, y, w, h] = zone.rect;
    this.dropOverlay = openOverlay({ mod: "side-tree", kind: "window", frame: "none", props: { drop: true },
      at: { x, y }, width: Math.max(2, Math.round(w / z)), height: Math.max(2, Math.round(h / z)) });
  }

  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") { this.dragStop(cx); return; }
    if (!d.active) {
      if (Math.hypot(e.position.x - d.x, e.position.y - d.y) < 8) return;
      d.active = true;
      cx.notify();
    }
    const zone = d.terminal ? this.dropZone(e.position) : null;
    if ((zone?.side ?? null) === (d.zone?.side ?? null)) return;
    d.zone = zone;
    this.showDrop(zone);
    cx.notify();
  }

  dragStop(cx) {
    const d = this.drag;
    this.drag = null;
    this.showDrop(null);
    if (d?.active) cx.notify();
    return d;
  }

  dropRow(d, side, cx) {
    const f = focused();
    const target = f?.pane ? panes().find(p => p.pane === f.pane) : null;
    const fail = body => notify({ title: "Can't split with that", body, level: "warning", timeout: 5000 });
    if (!target) return fail("Click a pane in the main panel first.");
    if (d.tab === target.tab) return fail("It is already in this tab. Drag the grip at the top of its pane to move it.");
    const machine = address => address?.includes("/") ? address.split("/")[0] : null;
    if (machine(d.terminal) !== (spaces().find(s => s.active)?.machine ?? null)) return fail("It runs on another machine than the shown space.");
    const paneOf = () => panes().find(p => p.terminal === d.terminal);
    // Its tab goes with the move: a name the person gave that tab stays on the pane.
    const from = spaces().flatMap(s => s.tabs).find(tab => tab.id === d.tab);
    const name = from?.named && !/^\d+$/.test(from.name) && from.panes === 1 ? from.name : null;
    cx.spawn(async cx => {
      // Where the pane header's move-out button sends it back to (the core's ids carry no machine prefix).
      const m = machine(d.terminal);
      const home = m && d.space?.startsWith(`${m}/`) ? d.space.slice(m.length + 1) : d.space;
      try { if (home) await hc(["label", d.terminal, `sidetree.home=${home}`]); } catch {}
      // Park takes its pane away (the terminal keeps running); keep gives it one beside the focused pane.
      run("terminal.park", { terminal: d.terminal });
      for (let i = 0; i < 60 && paneOf(); i++) await cx.sleep(50);
      if (paneOf()) { fail("Herdr did not release it from its tab."); return; }
      run("terminal.keep", { terminal: d.terminal, place: side === "left" || side === "right" ? "right" : "down" });
      let pane;
      for (let i = 0; i < 60 && !(pane = paneOf()); i++) await cx.sleep(50);
      if (!pane) {
        // Never leave it without a pane: back to a tab of its own.
        run("terminal.keep", { terminal: d.terminal });
        fail("The split did not open, so it went to a tab of its own.");
        return;
      }
      if (name && !pane.name) run("pane.rename", { pane: pane.pane, name });
      if (side === "left" || side === "top") run("pane.swap", { pane: pane.pane, direction: side === "left" ? "left" : "up" });
    });
  }

  // The spinner for a terminal that reports no status (a shell) while a command runs in it.
  runningMark(t) {
    return h_flex().w(14).flex_none().items_center().justify_center().tooltip("Running a command")
      .child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  }

  // A tab with no agent in it, listed under its expanded space.
  tabRow(t, space, tab, ps, extra) {
    const mine = ps.filter(p => p.tab === tab.id);
    const running = mine.some(p => this.busy?.has(p.terminal));
    const lead = mine.find(p => p.focused) ?? mine[0];
    const on = space.active && tab.active;
    const numbered = !tab.named || /^\d+$/.test(tab.name);
    const label = numbered ? lead?.name || lead?.mod || lead?.program?.name || `Tab ${tab.name}` : tab.name;
    const folder = lead?.cwd?.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    return h_flex().id(`tree-tab-${tab.id}`).h(28).pl(8 + extra).pr(8).gap(7).rounded(7).flex_none().items_center()
      .when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_hover((over, cx) => {
        if (over) this.hoveredTab = tab.id;
        else if (this.hoveredTab === tab.id) this.hoveredTab = null;
        cx.notify();
      })
      .on_click(() => {
        if (lead) run("pane.focus", { pane: lead.pane });
        else { run("space.select", { id: space.id }); run("tab.select", { id: tab.id }); }
      })
      .on_mouse_down("left", e => {
        if (e.click_count === 2) run("tab.rename", { id: tab.id });
        // Only a tab that is one terminal can be dropped on the main panel.
        else this.pressRow({ terminal: mine.length === 1 ? lead.terminal ?? null : null, tab: tab.id, space: space.id, label }, e);
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: space.id } } });
      })
      .child(appIcon(lead?.program, 15, t) ?? div().w(15).flex_none())
      .child(div().flex_initial().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(label))
      .when(numbered && Boolean(folder) && folder !== space.name, el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${folder}`)))
      .child(div().flex_1())
      .when(running, el => el.child(this.runningMark(t)))
      .when(numbered && this.hoveredTab !== tab.id, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(tab.name)))
      .when(this.hoveredTab === tab.id, el => el.child(div().id(`tree-tab-close-${tab.id}`).p(2).rounded(4).flex_none()
        .text_color(t.dim).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Close tab")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: tab.id }); })
        .child(svg("mods/pane/close.svg").size(12))));
  }

  // The row for a tab that holds several panes; its panes are listed under it.
  splitRow(t, space, tab, inTab, extra) {
    const named = tab.named && !/^\d+$/.test(tab.name);
    const lead = inTab.find(p => p.focused) ?? inTab[0];
    const key = `split:${tab.id}`;
    return h_flex().id(`tree-split-${tab.id}`).h(26).pl(8 + extra).pr(8).gap(7).rounded(7).flex_none().items_center()
      .text_size(12).text_color(space.active && tab.active ? t.foreground : t.muted).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_hover((over, cx) => {
        if (over) this.hoveredTab = key;
        else if (this.hoveredTab === key) this.hoveredTab = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: lead.pane }))
      .on_mouse_down("left", e => {
        if (e.click_count === 2) run("tab.rename", { id: tab.id });
        else this.pressRow({ terminal: null, tab: tab.id, space: space.id, label: named ? tab.name : "Split" }, e);
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: space.id } } });
      })
      .child(svg("mods/pane/split-right.svg").size(14).flex_none().text_color(t.dim))
      .child(div().flex_initial().min_w(0).truncate().font_medium().child(named ? tab.name : "Split"))
      .child(div().flex_1())
      .when(this.hoveredTab !== key, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${inTab.length} panes`)))
      .when(this.hoveredTab === key, el => el.child(div().id(`tree-split-close-${tab.id}`).p(2).rounded(4).flex_none()
        .text_color(t.dim).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(`Close tab and its ${inTab.length} panes`)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: tab.id }); })
        .child(svg("mods/pane/close.svg").size(12))));
  }

  // A pane of a split that is not an agent (a shell, a program, a mod).
  paneRow(t, space, tab, p, extra, on) {
    const label = p.name || p.mod || p.program?.name || "Pane";
    const folder = p.cwd?.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    const key = `pane:${p.pane}`;
    return h_flex().id(`tree-pane-${p.pane}`).h(28).pl(8 + extra).pr(8).gap(7).rounded(7).flex_none().items_center()
      .when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_hover((over, cx) => {
        if (over) this.hoveredTab = key;
        else if (this.hoveredTab === key) this.hoveredTab = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .on_mouse_down("left", e => {
        if (e.click_count === 2) run("pane.rename", { pane: p.pane });
        else if (p.terminal) this.pressRow({ terminal: p.terminal, tab: tab.id, space: space.id, label, inSplit: true }, e);
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "pane", target: { pane: p.pane, terminal: p.terminal } } });
      })
      .child(appIcon(p.program, 15, t) ?? div().w(15).flex_none())
      .child(div().flex_initial().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(label))
      .when(!p.name && Boolean(folder) && folder !== space.name, el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${folder}`)))
      .child(div().flex_1())
      .when(Boolean(this.busy?.has(p.terminal)), el => el.child(this.runningMark(t)))
      .when(this.hoveredTab === key, el => el.child(div().id(`tree-pane-close-${p.pane}`).p(2).rounded(4).flex_none()
        .text_color(t.dim).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Close pane")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.close", { pane: p.pane }); })
        .child(svg("mods/pane/close.svg").size(12))));
  }

  // Below the tree, above the footer: every agent by last activity. Folded, only its heading shows.
  activity(t) {
    const open = this.activityOpen;
    const rows = open ? this.agents.activityRows(t, ACTIVITY_LIMIT) : [];
    const height = this.activityFit(this.activityHeight, rows.length);
    return v_flex().relative().flex_none().border_t(1).border_color(this.activityDrag ? t.accent : t.border)
      .child(h_flex().id("sheet-activity-toggle").h(28).mx(8).my(2).px(8).gap(6).flex_none().items_center().rounded(7)
        .text_size(11.5).font_medium().text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .tooltip(open ? "Hide agent activity" : "Show all agents by last activity")
        .on_click((_e, cx) => {
          this.activityOpen = !open;
          localStorage.setItem("activity.open", String(this.activityOpen));
          cx.notify();
        })
        .child(icon("clock", 13)).child("Agent activity").child(div().flex_1())
        .child(icon(`chevron-${open ? "down" : "right"}`, 13)))
      .when(open && rows.length === 0, el => el.child(div().px(16).pb(8).text_size(12).text_color(t.dim).child("No agents yet.")))
      .when(rows.length > 0, el => el.child(v_flex().id("sheet-activity").h(height).mb(6).flex_none()
        .px(8).overflow_y_scrollbar().mode("hover").children(rows))
        // Last, so that it lies over the heading's top edge.
        .child(div().id("sheet-activity-edge").absolute().top(0).left(0).right(0).h(6).cursor_row_resize()
          .hover(s => s.bg(t.accent + "66"))
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            this.activityDrag = { y: e.position.y, height, rows: rows.length };
            cx.notify();
          })));
  }

  // At least one row, at most all of them, and always some of the tree left above
  // (treeHeight is in window px, zoom included).
  activityFit(px, rows) {
    const room = this.treeHeight ? this.treeHeight / (settings()?.zoom || 1) - 160 : Infinity;
    return Math.max(ACTIVITY_ROW, Math.min(px, rows * ACTIVITY_ROW, room));
  }

  resizeActivity(e, cx) {
    const d = this.activityDrag;
    if (!d) return;
    if (e.pressed_button !== "left") { this.endActivityResize(cx); return; }
    const height = this.activityFit(d.height + (d.y - e.position.y) / (settings()?.zoom || 1), d.rows);
    if (height === this.activityHeight) return;
    this.activityHeight = height;
    d.moved = true;
    cx.notify();
  }

  endActivityResize(cx) {
    if (!this.activityDrag) return;
    if (this.activityDrag.moved) localStorage.setItem("activity.height", String(this.activityHeight));
    this.activityDrag = null;
    cx.notify();
  }

  // One list: each space, then its agents and tabs. A collapsed space still lists the agents
  // that are working, need you, or finished unseen ("done" until looked at), pinned ones, and
  // shells with a command running,
  // and the active space always lists the tab you are on: no tab bar says where you are.
  tree(t, narrow, mac, width) {
    // A terminal was moved out of a split into this space (top-bar/unsplit.js): show its row.
    const unfold = shared("side-tree.unfold");
    if (unfold?.space && unfold.at !== this.unfolded) {
      this.unfolded = unfold.at;
      // The value is persisted: an older one is from before a restart or a reload.
      if (Date.now() - unfold.at < 10000 && !this.spaces.open.has(unfold.space)) this.spaces.toggleOpen(unfold.space);
    }
    const searchRow = mac && !narrow && !window()?.fullscreen;
    const allSpaces = spaces();
    const order = [];
    if (narrow) this.spaces.under = null;
    else {
      const bySpace = this.agents.bySpace(t);
      const ps = panes();
      const shownPane = focused()?.pane;
      // Terminals with no status of their own whose foreground program is not their own shell.
      const busy = this.busy = new Set(terminals()
        .filter(x => x.state === "live" && !x.status && x.foreground && x.foreground.pid !== x.pid).map(x => x.address));
      this.spaces.under = ({ w, tree }) => {
        const open = this.spaces.open.has(w.id);
        // Rows sit flush left under their space's label (a worktree's label is itself indented).
        const extra = tree ? 14 : 2;
        const mine = bySpace.get(w.id) ?? [];
        const tabs = new Set(w.tabs.map(tab => tab.id));
        const out = [];
        let selected = false;
        let block = out; // where rows go: the tab being listed
        const add = (item, current = false, at = extra) => {
          if (!open && !current && !item.agent.pinned && !["working", "blocked", "done"].includes(item.state)) return;
          if (item.agent.focused) selected = true;
          block.push(...item.rows(at));
          order.push(item.agent.address);
        };
        const list = tab => {
          const here = mine.filter(item => item.agent.tab === tab.id);
          const current = w.active && tab.active;
          const inTab = ps.filter(p => p.tab === tab.id);
          if (inTab.length > 1) {
            // A split: a row for the tab, then every pane under it, agents and others alike.
            // It is listed whole even when its space is collapsed.
            const inner = extra + 16;
            block.push(this.splitRow(t, w, tab, inTab, extra));
            for (const p of inTab) {
              const item = here.find(item => item.agent.pane === p.pane);
              if (item) { add(item, true, inner); continue; }
              if (p.pane === shownPane) selected = true;
              block.push(this.paneRow(t, w, tab, p, inner, p.pane === shownPane));
            }
            here.filter(item => !inTab.some(p => p.pane === item.agent.pane)).forEach(item => add(item, true, inner));
            return;
          }
          here.forEach(item => add(item, current));
          if (!here.length && (open || current || inTab.some(p => busy.has(p.terminal)))) {
            if (current) selected = true;
            block.push(this.tabRow(t, w, tab, ps, extra));
          }
        };
        for (const tab of w.tabs) {
          block = [];
          list(tab);
          if (block.length) out.push(this.tabBlock(t, w, tab, block, extra));
        }
        block = out;
        mine.filter(item => !tabs.has(item.agent.tab)).forEach(item => add(item));
        return { rows: out, selected };
      };
    }
    const spaceRows = this.spaces.rows(t, narrow, allSpaces);
    if (!narrow) setAgentOrder(order);
    const active = allSpaces.find(s => s.active)?.id;
    if (active !== this.revealed || this.narrow !== narrow) {
      this.revealed = active;
      this.narrow = narrow;
      this.revealSpace();
    }
    const needs = agents().filter(a => a.status === "blocked").length;
    const title = h_flex().gap(6).items_center().child("Spaces")
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
    const dragging = this.drag?.active ? this.drag : null;
    const sides = { left: "split left", right: "split right", top: "split above", bottom: "split below" };
    return v_flex().id("sheet-tree-root").size_full().min_h(0).text_size(13)
      .on_size_change((size, cx) => { this.treeHeight = size.height; cx.notify(); })
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") this.cancelSpaceDrag(cx);
        this.dragMove(e, cx);
        this.resizeActivity(e, cx);
      })
      .on_window_mouse_up("left", (_e, cx) => {
        this.endActivityResize(cx);
        const d = this.dragStop(cx);
        if (!d?.active) return;
        if (d.zone) this.dropRow(d, d.zone.side, cx);
        else if (d.over) this.moveTab(d);
      })
      .when(searchRow, el => el.child(h_flex().flex_none().px(8).child(this.search(t, mac, width))))
      .when(Boolean(dragging), el => el.child(h_flex().h(30).mt(1).mx(8).px(8).gap(6).flex_none().items_center().rounded(7)
        .bg(t.accent + "26").text_size(11.5).text_color(t.foreground)
        .child(div().flex_none().font_medium().child(dragging.zone ? `Drop: ${sides[dragging.zone.side]}` : dragging.over ? "Drop: move here"
          : dragging.inSplit ? "Drag onto the main panel" : dragging.terminal ? "Drag to reorder or split" : "Drag to reorder"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(dragging.label ?? ""))))
      // Its place is taken by the drag hint, at the same height: the rows must not shift under the pointer.
      .when(!dragging, el => el.child(this.heading(t, narrow ? "" : title).mt(1).mx(narrow ? 0 : 8)
        .when(narrow, el => el.justify_center().px(0))
        .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new")))))
      .child(v_flex().id("sheet-tree").flex_1().min_h(0).px(narrow ? 0 : 8).pb(narrow ? 0 : 8)
        .on_window_mouse_move((e, cx) => this.leaveList(e, cx))
        .overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        .on_mouse_up("left", (_e, cx) => this.spaces.drop(cx))
        .children(spaceRows)
        .when(narrow, el => el.child(div().h(1).my(6).mx(8).flex_none().bg(t.border)).children(this.agents.rows(t, true))))
      .when(!narrow, el => el.child(this.activity(t)))
      .when(narrow, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("sheet-agents-expand").text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
  }

  render() {
    const t = theme();
    if (this.menu) return this.menu.render(t);
    if (this.drop) return div().size_full().rounded(9).bg(t.accent + "30").border(2).border_color(t.accent);
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    if (this.part === "top") rememberWidth(root, node);
    switch (this.part) {
      case "top": return this.top(t, narrow, window()?.platform === "macos", width);
      case "foot": return this.footer(t, narrow);
      case "agents": return this.agents ? this.agentList(t, narrow) : div().size_full();
      case "tree": return this.spaces && this.agents ? this.tree(t, narrow, window()?.platform === "macos", width) : div().size_full();
      default: return this.spaces ? this.spaceList(t, narrow, window()?.platform === "macos", width) : div().size_full();
    }
  }
}
