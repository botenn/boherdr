# boherdr

One window for many agents: a side tree on the left that holds every space, agent, shell and split, the
terminal in the middle, and a Files panel on the right that finds, previews and edits files.

![boherdr](images/preview.png)

## What you see

- **Sidebar, 268 px** (44 to 480): a 46 px top strip with search, the tree, a 32 px footer with the
  machine and settings. The tree's heading reads "Spaces", plus "N need you" in red when agents are
  blocked. Each space is a bordered card: an 11 px upper-case name with a chevron, branch and tab count,
  then its rows. Only the selected row is filled. Between the tree and the footer is Agent activity, folded at first to
  one heading: every agent of every space, blocked first, then working, then by last status change, newest first. It
  lists at most 50 and is five rows high, then scrolls; drag its top edge to resize it. The rail does not have it.
- **Top bar, 46 px:** new-tab `+`, the Files and Changes buttons, window buttons. No tabs. The Changes
  button shows the number of changed files, and no number when there are none.
- **Main panel:** the shown tab. Each pane has a 32 px header.
- **Right panel, 368 px** (280 to 1600), hidden at first: Files or Changes. Files is a header with a
  search icon, a 22 px folder line (empty while the root row is in view), a tree with 28 px rows that starts with
  the root folder, a divider that drags (15%
  to 85%), a 30 px tab strip and the preview.
- **File search:** a popup centered at the top of the Files panel, as wide as fits in it up to 640 px (at the
  top of the window when the panel is hidden), with an input, up to 12 visible rows of 30 px (icon, name,
  dim folder, matched letters in the accent color) and a count.

## How it behaves

- **Working:** spinner. **Blocked:** red "Needs you". **Done:** a dot until looked at. **Idle:** a ring.
  A plain shell shows the working spinner while a command runs in it.
- **Space name:** click folds, drag reorders (a line in the gap between two cards shows where it lands), right-click opens the menu, hover `+` adds a tab. New spaces
  start folded. A folded space lists working, blocked, done and pinned agents, busy shells, whole splits
  and the shown tab.
- **Row:** click shows it, double-click renames, right-click opens the menu, hover shows pin and `×`. Pinned
  rows cannot be closed. Dragged up or down within its space, it is reordered, and a line shows where it lands. A
  split moves whole, by its own row. Dragged onto the main panel, it splits the shown tab on the side where it is
  dropped, with that half highlighted.
- **Pane header:** `×` closes the pane and ends its program. In a split, the button before it (an arrow out of
  a box) moves the terminal to a row of its own in the tree, running, in the space it came from, and unfolds
  that space.
- **File tabs** belong to the space they were opened in. Switching spaces shows that space's tabs and the file
  it last showed. The pin on a tab puts it first in every space; a pinned file that is in view when the space
  changes stays in view. Unpinned from any space, it stays only in the one it was pinned from, or in the shown
  one if that is closed. Closing a space closes its tabs, but one with unsaved edits moves to the shown space.
- **Files:** a click opens a tab. A dot marks unsaved edits, `Ctrl+S` or Save writes, closing an edited tab
  takes a second click. `.md` is rendered unless `MD` is off. `.csv` and `.tsv` are tables unless `Table`
  is off: header click sorts up, down, then file order; header edges resize; right-click copies a cell;
  the header and row numbers stay in view. Right-click in the tree opens a menu: New File,
  New Directory (both in that folder, or beside that file), Copy Path, and Delete File or Delete Directory (not on
  the root row). `Delete` deletes the file last clicked in the
  tree, while it is marked there and the tree has the keyboard; a click on a file gives it that, `Esc` gives it back
  to the terminal. The empty space below the tree has the root row's menu. On another machine there is only Copy Path. Delete moves to the trash (`gio`) and closes the tabs of
  what is gone, except those with unsaved edits. It asks first for a directory with anything in it, and before
  deleting for good when the trash cannot be used. The first two show
  a name box in the tree: `Enter` creates it, and opens a new file's source, `Esc` cancels, a taken name is refused. Picture files show
  centered, shrunk to fit and never enlarged, with their size in the bar; `.svg` has an `SVG` toggle for the
  source. Rendered Markdown shows local pictures, and a click on one opens it in a tab.
- **`Ctrl+P`:** opens the search, and closes it again. With nothing typed it lists recent files and starts on
  the second. Letters match in order with gaps over the path, words in any order, names before folders.

## Built from

- `layouts/boherdr.json`: the shipped `main` tree with `side-tree` in `sidebar-top`, `spaces` and
  `sidebar-footer` (`props.part` is `top`, `tree` or `foot`), `top-bar` in `tabs`, `pane-head` as the pane
  header, `files-panel` in `files`, `link_handlers: ["files-panel"]` and `panel` `max` 1600. The shipped
  `agents` block is gone.
- `side-tree`, `top-bar`, `pane-head` and `files-panel` are changed copies of the shipped `sheet-side`,
  `sheet-tabs`, `sheet-pane` and `files`. `find-file` is new, a popup opened with `mod.open`.
- Shipped mods it uses: `changes`, `menu`, `new-menu`, `machine-add`, `worktree`, `agents` (sort menu), and
  icons from `workspace-chrome` and `tabs`.
- `terminals()` tells a busy shell: live, no status, and `foreground.pid !== pid`.
- A drop runs `terminal.park`, `terminal.keep` with `place`, then `pane.swap` for left and above. The label
  `sidetree.home` remembers the space.
- The move-out button only sets shared `pane-head.unsplit` (`{terminal, at}`). `top-bar` does the move
  (`terminal.park`, then `hc label`) and sets `side-tree.unfold` (`{space, at}`).
- `find-file` hands a file over in shared `files-panel.open` (`{path, on, at}`) and reads
  `files-panel.recent`.
- Programs: `gio` (for the trash), `git`, `sh`, `rg` (else `git ls-files`, else `find`), `head`, `wc`, `stat`,
  `cksum`, `ln`, `hc label`, `hc exec`.
- Keys: `ctrl-p` (global), `ctrl-s` and `ctrl-f` (`mod:files-panel`).

## Watch out

- The app stops a render that takes too long and reports nothing; the last frame just stays. Parse, sort
  and search in `cx.spawn` in 6 ms slices with `cx.sleep(1)` between them.
- Row numbers and cells of a table are two lists on one scroll handle. Draw the numbers after the cells, or
  they go blank on a sideways scroll.
- `image()` reads only inside the app's folder but follows links, so pictures are linked into
  `data/files-panel-images`. `TextView.markdown` draws only `http(s)` pictures, so the text is cut at local ones.
- `cx.spawn` runs inside the render up to its first `await`. Sleep first, then do the work.
- A pane's header and its tasks go away with the pane: work that removes the pane must run in another mod.
- Scrolling does not re-render, so the folder line checks the position every 150 ms.
- Any saved mod file reloads the mod and drops unsaved edits.
- The drop zones assume the sizes above (46 px bar, 32 px footer, 8 px margins).
- Limits: 500 entries per folder and 5,000 in the tree, 8 MiB of a CSV, 400,000 characters in the editor,
  16 MiB for a picture,
  about 7 MB of paths in the search. In the home folder the search skips dotfiles.
- Files on another machine are read-only. macOS and Windows are untested.

## Done when

- A blocked agent in a folded space is still listed, and the heading counts it.
- Agent activity lists agents of folded spaces and splits too, and a click on one shows its pane. Open or folded, it stays
  that way after a restart.
- Agent activity opens five rows high. Its top edge drags up and down, and the height stays after a restart.
- `sleep 20` in a shell shows a spinner on its row, which goes away at the prompt.
- A row dragged over another in its space shows a line, and lands there. Over another space or off the list there is no
  line, and nothing moves. A space dragged onto any part of another space's card does the same between the cards.
- A row dropped on the right half of the main panel becomes a split there, and its move-out button puts it back.
- A pane's `×` ends its terminal: `hc ls` no longer lists it.
- A file edited in a tab and saved with `Ctrl+S` has changed on disk.
- `touch x` in a terminal puts `x` in the tree within a second, and `rm x` takes it out.
- `echo more >> file` on the shown file shows `more` in the preview within a second. With unsaved edits in the
  tab, the edits stay and a bar says that the file changed on disk. Reload shows the file's text without them.
- `Ctrl+X` on a line with nothing selected cuts the line, and `Ctrl+Z` brings it back.
- In a rendered `.md`, a click on `[x](#some-heading)` puts that heading at the top of the preview, a click on a
  link to another file opens it in a tab, and a web link opens in the browser.
- Right-click on the root row, New File, a name, `Enter`: the empty file is in the root folder and open for typing. The
  same name again is refused and the file is left alone. New Directory does the same with a folder.
- Delete Directory on a folder with a file in it asks first, and Cancel leaves it. On an empty one it does not ask.
- A CSV opens as a table, sorts numbers as numbers and leaves the file alone.
- `Ctrl+F` in a preview, a word, `Enter` a few times: the count goes up and the highlighted hit is in view each time,
  in a `.md` rendered and as source, in a CSV table and in a code file. `Esc` brings the editor back at the last hit.
- Files open in one space are gone from the tab strip in another, and back on return. A pinned one is in both,
  and unpinned from the other space it is left only in the first.
- A PNG opens as a picture, and a `.md` with `![x](that.png)` shows it.
- `Ctrl+P`, part of a name, `Enter` opens that file from inside a terminal, with the Files panel hidden.
