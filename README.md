# boherdr

**Run lots of agents in [Herdr](https://herdr.dev) without losing track of them.**

A layout and five mods for the Herdr desktop app. See which coding agents need you, arrange their terminals, and check their files in the same window.

![Herdr with the sidebar on the left, two stacked terminals in the middle, and files on the right](images/preview.png)

## See who needs you

The sidebar groups agents and shells by space. Agents that need you stay visible even when you fold their space. Open **Agent activity** to find them across spaces and jump to one.

## Drag to reorder or split

Drag to reorder spaces or the terminals within a space. Drop a terminal onto one side of the main panel to split the view. Move it back out from its header without stopping it.

![A dev server dragged to the bottom of its space, then a Pi agent dragged into a split beside Claude Code](images/split.gif)

## Check the work without leaving

Press `Ctrl+P` to find a file, or hold `Ctrl` and click a path in the terminal. The Files panel lets you create, edit and delete files, read Markdown, view images, and sort CSV tables beside the terminal. `Ctrl+F` finds text in the open file. The tree and the open file follow changes on disk, so you see what an agent writes as it writes it.

![Ctrl+P search opens water.js, a line is added and saved, then the harvest.csv tab shows a table](images/find-file.gif)

## Install

Tested with **Herdr 0.1.21 on Linux**. Start Herdr once before installing. You'll need `git` and `python3`.

```sh
git clone https://github.com/botenn/boherdr.git
cd boherdr
./install.sh
herdr-app do layout.switch '{"name":"boherdr"}'
```

The installer uses `~/.config/herdr-app` unless `HERDR_APP_HOME` is set. It leaves existing shortcuts alone.

**Update:** Save your edits in the Files panel first: reloading discards unsaved changes. From the cloned repository, run `git pull && ./install.sh --update`. The installer prints the backup location.

**Remove:** Switch to another layout (`Ctrl+Shift+L`). In the Herdr app folder, delete `layouts/boherdr.json` and the five folders listed below from `mods/`. Remove only boherdr's entries from `keys.json`.

## What's inside

| Mod | What it adds |
|---|---|
| `side-tree` | Sidebar and Agent activity |
| `files-panel` | File browser, previews, and editor |
| `find-file` | `Ctrl+P` file search |
| `top-bar` | New terminal, Files, and Changes buttons |
| `pane-head` | Buttons to close a terminal or move it out of a split |

See [RECIPE.md](RECIPE.md) for detailed behavior and [CHANGELOG.md](CHANGELOG.md) for changes.

## License

[Apache 2.0](LICENSE). Based on [Herdr's mods and layout](https://github.com/herdrdev/herdr-app), also Apache 2.0. Not affiliated with or endorsed by Herdr.
