# boherdr

**Run lots of agents in [Herdr](https://herdr.dev) without losing track of them.**

One sidebar shows every agent and shell, and which ones need you. Your files stay open beside them.

![Two agents split one above the other, the side tree on the left and the Files panel on the right](images/preview.png)

## See who needs you

Agents, shells and splits sit in one tree, grouped by space. Each agent shows whether it is working, blocked or done, and a spinner marks shells that are still running a command.

## Drag to split

Drop any terminal onto a side of the main panel to see it next to the others. One click in its header moves it back out, still running.

![The dev server row is dragged onto the right half of the main panel, and runs there in a split](images/split.gif)

## Check the work without leaving

Press `Ctrl+P` to find a file, or `Ctrl`+ click a path that an agent printed. Read rendered Markdown, look at images and sort CSV tables. Make a quick edit and save it with `Ctrl+S`.

![Ctrl+P with "water" typed, and five matching files](images/find-file.png)

## Install

Requires Herdr, `python3` and `git`. Tested with **Herdr 0.1.21 on Linux**; [`rg`](https://github.com/BurntSushi/ripgrep) is optional for faster search.

```sh
git clone https://github.com/botenn/boherdr.git
cd boherdr
./install.sh
herdr-app do layout.switch '{"name":"boherdr"}'
```

Installs into `~/.config/herdr-app` and adds shortcuts only if their keys are free.

**Update:** save your open files, then run `git pull && ./install.sh --update`. Reloading drops unsaved edits; previous installed files are backed up to `~/.config/herdr-app-backup-<time>`.

**Remove:** switch layouts (`Ctrl+Shift+L`), then remove `layouts/boherdr.json`, the `side-tree`, `top-bar`, `pane-head`, `files-panel` and `find-file` mod folders, and their shortcuts from `~/.config/herdr-app`.

## Good to know

- `Ctrl+P` overrides the terminal shortcut. Change it in `~/.config/herdr-app/keys.json` if needed. Customizing this file stops Herdr from adding new default keys.
- Herdr updates don't update these mods. Use `scripts/rebase.sh <old-version> <new-version>` to merge upstream changes, resolve any conflicts, then reinstall.
- Remote files are read-only. macOS and Windows are untested.
- Rendered Markdown can load images from the web.

## What's inside

One layout and five mods, installed together:

| Mod | What it does |
|---|---|
| `side-tree` | The sidebar: spaces, agents, shells and splits, and drag to split |
| `files-panel` | The file tree, file tabs, editor and previews |
| `find-file` | The `Ctrl+P` file search |
| `top-bar` | New terminal, Files and Changes buttons. No tab strip, because the sidebar lists the tabs |
| `pane-head` | The header of each terminal: close it, or move it out of a split |

See [RECIPE.md](RECIPE.md) for detailed behavior and implementation, and [CHANGELOG.md](CHANGELOG.md) for updates.

## License

[Apache 2.0](LICENSE). Based on [Herdr's mods and layout](https://github.com/herdrdev/herdr-app), also Apache 2.0. Not affiliated with or endorsed by Herdr.
