// Moves a terminal out of a split, to a tab of its own in the side tree, still running. The button is in
// the pane's header (pane-head), but the app drops that header and its tasks together with the pane, so
// the header only asks, in shared `pane-head.unsplit` ({ terminal, at }), and the top bar does the work.
import { hc, notify, panes, run, setShared, shared, spaces, terminals } from "herdr";

const fail = body => notify({ title: "Couldn't move it out of the split", body, level: "warning", timeout: 5000 });

// Called on each render of the bar. `view.unsplitAt` is the last request that was taken.
export function takeUnsplit(view, cx) {
  const ask = shared("pane-head.unsplit");
  if (!ask?.terminal || ask.at === view.unsplitAt) return;
  view.unsplitAt = ask.at;
  // The value is persisted: an older one is a click from before a restart or a reload.
  if (Date.now() - ask.at < 10000) unsplit(ask.terminal, cx);
}

// Park takes the pane away, then the core's tab labels give the terminal a new tab without showing it.
// It goes to the space it was dragged from (label `sidetree.home`) when that still exists, else it stays
// in the split's space.
function unsplit(address, cx) {
  const p = panes().find(o => o.terminal === address);
  if (!p || panes().filter(o => o.tab === p.tab).length < 2) return;
  const machine = address.includes("/") ? address.split("/")[0] : null;
  // The core's ids carry no machine prefix.
  const local = id => machine && id.startsWith(`${machine}/`) ? id.slice(machine.length + 1) : id;
  const all = spaces();
  const wanted = terminals().find(k => k.address === address)?.labels?.["sidetree.home"];
  const target = all.find(s => (s.machine ?? null) === machine && local(s.id) === wanted)
    ?? all.find(s => s.tabs.some(tab => tab.id === p.tab));
  if (!target) return;
  const name = p.name;
  cx.spawn(async cx => {
    const parked = () => !panes().some(o => o.terminal === address);
    // A task runs inside the render up to its first await.
    await cx.sleep(1);
    run("terminal.park", { terminal: address });
    for (let i = 0; i < 60 && !parked(); i++) await cx.sleep(50);
    if (!parked()) { fail("Herdr did not release it from its tab."); return; }
    const tab = "tb" + Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    let moved = false;
    try { moved = (await hc(["label", address, `herdr.space=${local(target.id)}`, `herdr.tab=${tab}`])).code === 0; } catch {}
    if (!moved) {
      // Never leave it without a pane.
      run("terminal.keep", { terminal: address });
      fail("It went to a new tab here instead.");
      return;
    }
    // A folded space hides idle shells and agents, so side-tree unfolds it: the row must not seem lost.
    setShared("side-tree.unfold", { space: target.id, at: Date.now() });
    // A name given to the pane follows it to its tab.
    if (!name) return;
    const id = machine ? `${machine}/${tab}` : tab;
    for (let i = 0; i < 60 && !spaces().some(s => s.tabs.some(k => k.id === id)); i++) await cx.sleep(50);
    run("tab.rename", { id, name });
  });
}
