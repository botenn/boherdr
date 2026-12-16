# Changelog

## 2026-12-16

- File tabs belong to the space they were opened in: switching spaces switches the tabs, and going back brings them back.
- A pin on a file tab shows that file in every space. Unpinned, it stays only in the space it was pinned from.
- Renamed the `files-split` mod to `files-panel`, to match what the README calls it. After `./install.sh --update`, remove
  `mods/files-split` and the `mod:files-split` section of `keys.json` from `~/.config/herdr-app` by hand.
- Rewrote the README around what you can do with the layout. The mods are now one table near the end.

## 2026-12-15

- Shortened the README to an at-a-glance overview with a brief section for each mod, keeping all three images and essential setup notes.
- The `Ctrl+P` search opens at the top of the Files panel instead of the middle of the window.
- A pane's `×` in a split closes it for real. A new button next to it moves the terminal out of the split, back to
  the tree. Before, `×` was meant to do that, but left the terminal running with no row in the tree.
- README: splits and the `Ctrl+P` search with pictures, file tabs, copying a path, and a new main picture. The pictures are in `images/`.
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
