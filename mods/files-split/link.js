// Ctrl+click on a file link in a terminal previews the file in the Files panel.
import { exec, layout, run, setShared } from "herdr";

export async function handleLink({ link }) {
  // No resolved local path (a remote terminal, a URL), or a layout without this panel: Herdr's usual opener.
  if (link.kind !== "file" || !link.path || !JSON.stringify(layout()).includes('"mod":"files-split"')) return "pass";
  // A folder or a missing file has no preview.
  if ((await exec("test", ["-f", link.path])).code !== 0) return "pass";
  // shortcut: these ids are the main layout's side panel; a layout that docks the mod elsewhere needs its own here.
  run("layout.select", { stack: "panel-body", child: "files" });
  run("layout.show", { id: "panel" });
  setShared("files-split.open", { path: link.path, at: Date.now() });
  return "handled";
}
