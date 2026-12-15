#!/bin/sh
# Copies the boherdr layout and its mods into the Herdr app's folder and adds its two keys.
#   ./install.sh            stops if any of them is already there
#   ./install.sh --update   replaces them, after saving the old ones in a backup folder
set -eu
H=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
D=$(cd "$(dirname "$0")" && pwd)
TESTED=0.1.21
MODS="files-split side-tree top-bar pane-head find-file"

case "${1:-}" in "" | --update) ;; *) echo "usage: ./install.sh [--update]" >&2; exit 2 ;; esac
command -v python3 >/dev/null || { echo "python3 is needed to add the keys" >&2; exit 1; }
[ -f "$H/keys.json" ] || { echo "No Herdr app folder at $H. Start the Herdr app once first." >&2; exit 1; }
python3 -m json.tool "$H/keys.json" >/dev/null || { echo "$H/keys.json is not valid JSON. Nothing was changed." >&2; exit 1; }

found=
for path in layouts/boherdr.json $(for mod in $MODS; do echo "mods/$mod"; done); do
  [ ! -e "$H/$path" ] || found="$found $path"
done
if [ -n "$found" ] && [ "${1:-}" != --update ]; then
  echo "Already there, nothing was changed:$found" >&2
  echo "Run ./install.sh --update to replace them (the old ones are saved)." >&2
  exit 1
fi

# The backup is outside the app's folder, because the app loads whatever is in mods/.
backup=$H-backup-$(date +%Y%m%d-%H%M%S)
mkdir -p "$backup/layouts" "$backup/mods"
cp "$H/keys.json" "$backup/"
for path in $found; do cp -R "$H/$path" "$backup/$path"; done

# The layout goes last, so that it never names a mod that is not there yet.
for mod in $MODS; do mkdir -p "$H/mods/$mod"; cp "$D/mods/$mod"/* "$H/mods/$mod/"; done
cp "$D/layouts/boherdr.json" "$H/layouts/"

python3 - "$D/keys.json" "$H/keys.json" <<'PY'
import json, sys
ours, path = json.load(open(sys.argv[1], encoding="utf-8")), sys.argv[2]
keys, changed = json.load(open(path, encoding="utf-8")), False
for section, wanted in ours.items():
    for key, action in wanted.items():
        have = keys.setdefault(section, {}).get(key)
        if have is None:
            keys[section][key] = action
            changed = True
        elif have != action:
            print(f'{key} is already used for {have} and was left alone. To use it here, set "{key}": "{action}" under "{section}" in {path}')
if changed:
    with open(path, "w", encoding="utf-8") as out:
        json.dump(keys, out, indent=2, ensure_ascii=False)
        out.write("\n")
PY

if command -v herdr-app >/dev/null; then
  version=$(herdr-app --version | awk '{print $NF}')
  [ "$version" = "$TESTED" ] || echo "Tested with Herdr app $TESTED. This is $version, so check that everything still works."
  for mod in $MODS; do herdr-app check "$H/mods/$mod" 2>/dev/null || { echo "check failed: $mod" >&2; exit 1; }; done
fi
echo "Installed. The old keys.json and any replaced files are in $backup"
echo "Show the layout: herdr-app do layout.switch '{\"name\":\"boherdr\"}'"
