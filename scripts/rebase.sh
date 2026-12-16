#!/bin/sh
# Brings the changes Herdr made to its own mods between two versions into the changed copies here.
#   scripts/rebase.sh v0.1.21 v0.1.22
# Works on this repo only. Conflicts are left in the files as <<<<<<< markers. Commit first.
set -eu
[ $# = 2 ] || { echo "usage: scripts/rebase.sh <version the mods are on> <new version>" >&2; exit 2; }
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
for tag in "$1" "$2"; do git clone -q --depth 1 -b "$tag" https://github.com/herdrdev/herdr-app "$tmp/$tag" 2>/dev/null || { echo "cannot get Herdr $tag" >&2; exit 1; }; done

for pair in files:files-panel sheet-side:side-tree sheet-tabs:top-bar sheet-pane:pane-head; do
  from=${pair%:*} to=${pair#*:}
  old=$tmp/$1/defaults/mods/$from new=$tmp/$2/defaults/mods/$from
  # Herdr's own names become the names used here, as its "Duplicate mod" does.
  sed -i.bak -e "s#mods/$from/#mods/$to/#g" -e "s#mod: \"$from\"#mod: \"$to\"#g" "$old"/*.js "$new"/*.js; rm -f "$old"/*.bak "$new"/*.bak
  for file in $(cd "$tmp" && { ls "$old"; ls "$new"; } | sort -u); do
    [ "$file" != mod.json ] || continue
    if [ ! -e "$new/$file" ]; then echo "removed by Herdr:  mods/$to/$file"
    elif [ ! -e "$old/$file" ]; then cp "$new/$file" "mods/$to/"; echo "added by Herdr:    mods/$to/$file"
    elif ! cmp -s "$old/$file" "$new/$file"; then
      if git merge-file "mods/$to/$file" "$old/$file" "$new/$file"; then echo "merged:            mods/$to/$file"
      else echo "CONFLICT, fix it:  mods/$to/$file"; fi
    fi
  done
done
if cmp -s "$tmp/$1/defaults/layouts/main.json" "$tmp/$2/defaults/layouts/main.json"; then echo "main.json: no change"
else echo "main.json changed. Make the same change in layouts/boherdr.json by hand:"; diff -u "$tmp/$1/defaults/layouts/main.json" "$tmp/$2/defaults/layouts/main.json" || true; fi
echo "Then change the version in README.md, install.sh and the first line of each changed mod file."
