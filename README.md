# boherdr: a layout and mods for the Herdr app

Spaces, agents and tabs in one side tree, and a Files panel that can find, preview and edit files.
One layout and five mods for the [Herdr app](https://herdr.dev).

![Two agents split side by side, the side tree on the left and the Files panel on the right](preview.png)

## Install

You need the Herdr app (made for and tested with **0.1.21** on Linux), `python3` and `git`.
[`rg`](https://github.com/BurntSushi/ripgrep) is optional and makes the file search faster.

```sh
git clone <this repo's address> boherdr
cd boherdr
./install.sh
herdr-app do layout.switch '{"name":"boherdr"}'
```

The installer copies one layout and five mods into `~/.config/herdr-app` and adds two keys. It stops
without changing anything if one of them is already there, and leaves keys that you already use alone.

Or ask an agent: *"Read ~/.config/herdr-app/AGENTS.md, then add the layout in this folder."*

**Update:** `git pull`, then `./install.sh --update`. Save your open files first: the Files panel
reloads and drops unsaved edits. The old files are saved in `~/.config/herdr-app-backup-<time>`.

**Remove:** switch to another layout (`Ctrl+Shift+L`), delete `layouts/boherdr.json` and the five
mod folders from `~/.config/herdr-app`, and take the two keys out of `keys.json`.

## What you get

**Side tree** (`side-tree`)

- Spaces and agents are one list. Each space is a card with its agents, shells and splits inside.
- Click a space's name to fold it. A folded space still shows agents that work, need you, have
  finished or are pinned, shells that run a command, and splits.
- A shell shows a spinner while a command runs in it.
- Double-click renames, right-click opens the menu, `×` closes.

**Splits, in the tree and the main panel** (`side-tree`)

Drag an agent or a terminal from the tree onto the main panel. The half where it will land lights up:
left, right, top or bottom.

![Dragging the dev server row onto the right half of the main panel](images/split-drag.png)

Drop it, and both run side by side. The tree shows the split as one row with its panes under it.

![The split in the main panel, and its two panes listed in the tree](images/split-done.png)

- Click a pane's row in the tree to go to that pane. Each row can also be renamed, closed or dragged into
  another tab.
- To take a pane out of the split, point at its header and click the arrow button next to `×`. It goes back to
  the space it came from, still running, with its own row in the tree.

  ![The buttons in a pane's header: split right, split down, zoom, move out of the split, close](images/split-out.png)

- The split stays listed with all its panes when you fold the space.
- A row can't be dropped into the tab it is already in, or into a space on another machine.

**Files panel** (`files-panel`)

- The tree stays on top; files open in tabs below it. Drag the line between them.
- Open as many files as you like, each in its own tab. The tabs stay when you go to another space, and
  come back when you restart the app. Middle-click or `×` closes one.
- A dot on a tab means unsaved edits. Closing that tab takes a second click, so you don't lose them by accident.
- Right-click a file or folder in the tree to copy its full path.
- Files can be edited. `Ctrl+S` saves, and refuses when the file changed on disk in the meantime.
- Markdown is rendered (`MD` button for the source). CSV and TSV are tables that sort, resize and copy
  (`Table` button for the source).
- Pictures (PNG, JPEG, GIF, WebP, BMP, ICO, TIFF, SVG) show up to 16 MiB, shrunk to fit. The `SVG` button
  switches to the source. Markdown shows its pictures too; click one to open it in a tab. A picture in a
  list, table or quote is shown right below it.
- A line above the tree shows which folder you have scrolled into.
- `Ctrl`+click on a file path in a terminal opens it here.

**File search** (`find-file`)

Press `Ctrl+P` anywhere, also inside a terminal, and type part of a name. `↑` and `↓` choose, `Enter` opens
the file in a tab of the Files panel, and `Esc` closes the search.

![Ctrl+P with "water" typed, and five matching files](images/find-file.png)

- The search opens at the top of the Files panel, or at the top of the window when that panel is hidden.
- It searches the folder that the Files panel shows, and matches names and paths: `hpread` finds
  `herdr-patches/README.md`. With several words, the order doesn't matter.
- Before you type, it lists the files you opened last. `Ctrl+P`, `Enter` goes back to the file before this one.
- Files that Git ignores are left out. In your home folder, so are dotfiles.
- The search icon at the top of the Files panel opens it too.

**Top bar and panes** (`top-bar`, `pane-head`)

- The top bar has no tabs, because the tree lists them.
- A pane's buttons show when you point at its header. `×` closes the pane and ends what runs in it.

## Good to know

- **`Ctrl+P` no longer reaches the programs in your terminals.** Many use it for "previous", which the
  Up arrow also does. To keep it, change the key in `~/.config/herdr-app/keys.json`.
- Once `keys.json` has been edited, Herdr stops adding its own new default keys to it.
- Herdr updates do not update these mods. See [Newer Herdr](#newer-herdr).
- The mods use no network, except that rendered Markdown loads the web pictures it names. They run `git`,
  `sh`, `rg`, `find`, `head` and `hc` to list files and arrange terminals. They write only the files that you
  save, Herdr's own settings, and links to viewed pictures in `data/files-panel-images` (dropped after a week).
- macOS and Windows are untested. `Ctrl+P` and large CSV files need a Unix shell.
- Files on another machine open read-only.

## Newer Herdr

`scripts/rebase.sh v0.1.21 v0.1.22` brings what Herdr changed between two versions into the mods here,
and lists any conflicts to fix by hand. Then run `./install.sh --update`.

## What is in here

| Path | What it is |
|---|---|
| `layouts/boherdr.json` | The layout: which mod goes where, and the sizes |
| `mods/side-tree/` | The side tree, with its top strip and footer |
| `mods/top-bar/` | The bar above the terminals |
| `mods/pane-head/` | The header of each pane |
| `mods/files-panel/` | The Files panel: tree, tabs, editor, Markdown and tables |
| `mods/find-file/` | The `Ctrl+P` file search |
| `images/` | The pictures in this README |
| `keys.json` | The two keys that the installer adds |

[RECIPE.md](RECIPE.md) describes the layout for an agent that builds it from scratch, and
[CHANGELOG.md](CHANGELOG.md) lists the changes by date.

## License

Apache 2.0, see [LICENSE](LICENSE). Based on the mods and layout of the
[Herdr app](https://github.com/herdrdev/herdr-app), also Apache 2.0. Not made or endorsed by the Herdr
project.
