# Changelog

## 2026-12-24

- The file tree lists a new, renamed or deleted file or folder as soon as the change is seen, before the Git marks.
  A folder that cannot be watched (on another machine, or with too many folders) is listed every 3 seconds.
- A file shown in the preview follows its changes on disk: at once in the shown folder, within 2 seconds elsewhere.
  With unsaved edits the text stays, and a bar above it says that the file changed on disk. Its Reload button drops
  the edits and shows the file as it is now.

## 2026-12-21

- `Ctrl+F` in a file preview, or the new search button beside the tabs, opens a find bar under them. `Enter` and
  `Shift+Enter`, or the arrows in the bar, go to the next and the previous hit, and `Esc` closes it. Hits are
  highlighted in rendered Markdown, in CSV tables (whole cells) and in source. Letter case is ignored.
- While the bar has hits in a file's source, the source shows as plain lines, without syntax colors and read-only.
  The editor is back, at the last hit, when the bar closes.
- `Ctrl+X` in the editor with nothing selected cuts the whole line.
- In rendered Markdown, a link to a heading of the same file (`[x](#install)`) scrolls to that heading, and a link
  to another file opens it in a tab. Web links open in the browser as before.

## 2026-12-19

- The Changes button in the top bar shows how many files are changed, in the folder the Changes panel lists. With no
  changes there is no number.

## 2026-12-17

- An Agent activity panel at the bottom of the sidebar lists the agents of all spaces and splits: those that need you, then
  those working, then the rest by last activity. It is folded until you click it, and lists up to 50.
- Agent activity opens five rows high. Drag its top edge up or down to resize it; the height is kept.
- Drag an agent, shell or split up or down in the sidebar to reorder it within its space. A line shows where it will land.
- A dragged space can be dropped anywhere on another space's card, not only on its name, and the line is in the gap
  between the cards.

## 2026-12-16

- The Files tree starts with a row for its root folder, which folds like any other. The header no longer repeats its name.
- Right-click in the Files tree opens a menu: New File and New Directory, which ask for the name in the tree,
  Copy Path, and Delete File or Delete Directory. Before, it copied the path at once.
- Deleted files go to the trash. A directory with anything in it asks first.
- `Delete` deletes the file clicked in the tree. A click on a file now gives the tree the keyboard; `Esc` or a click
  in the terminal gives it back.
- A right-click on the empty space below the tree opens the root folder's menu.
- File tabs belong to the space they were opened in: switching spaces switches the tabs, and going back brings them back.
- A pin on a file tab shows that file in every space. Unpinned, it stays only in the space it was pinned from.
- Renamed the `files-split` mod to `files-panel`. After `./install.sh --update`, remove
  `mods/files-split` and the `mod:files-split` section of `keys.json` from `~/.config/herdr-app` by hand.

## 2026-12-15

- The `Ctrl+P` search opens at the top of the Files panel instead of the middle of the window.
- A pane's `×` in a split closes it for real. A new button next to it moves the terminal out of the split, back to
  the tree. Before, `×` was meant to do that, but left the terminal running with no row in the tree.
- Picture files open as pictures in the Files panel, and rendered Markdown shows local pictures.
- `Ctrl+P` file search: new `find-file` mod, and a search icon in the Files header.
- CSV and TSV files open as a table with sorting, column resizing and cell copy.

## 2026-12-11

- Splits are always listed whole in the side tree, also in a folded space.

## 2026-12-10

- Files open in tabs, can be edited and are saved with `Ctrl+S`.
- A line above the file tree shows the folder that the top row is in.
- Markdown files are rendered, with an `MD` button for the source.
- The right panel can be 1600 px wide; the shipped layout stops at 900.
- Clicking pin no longer hides the row's buttons.

## 2026-12-09

- Drag a row onto the main panel to split.
- A pane's `×` in a split sends it back to the tree: new `pane-head` mod.
- Spaces are cards that fold on a click. Splits have their own row with their panes under it.
- A shell shows a spinner while a command runs in it.

## 2026-12-08

- Moved to Herdr app 0.1.21.

## 2026-12-07

- First version, on Herdr app 0.1.20: one side tree, no tab strip, and a preview under the file tree.
