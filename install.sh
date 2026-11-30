#!/bin/sh
# Linux counterpart of install.ps1: builds the extension with vsce and installs it. No root needed.
# Needs Node.js on PATH. For Remote-SSH, run it in the VSCode integrated terminal so "code"
# targets the remote host (or set CODE=/path/to/code).
#   sh install.sh               # build + install
#   sh install.sh --no-install  # build only (dist/*.vsix)
set -eu
cd "$(dirname "$0")"

command -v npm >/dev/null || { echo "Node.js (npm) not found on PATH" >&2; exit 1; }
[ -d node_modules/@vscode/vsce ] || npm ci --no-audit --no-fund
npm run package

field() { sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p" package.json | head -n 1; }
name=$(field name); version=$(field version); publisher=$(field publisher)
vsix="$PWD/dist/$name-linux-x64-$version.vsix"
[ -f "$vsix" ] || { echo "expected package not found: $vsix" >&2; exit 1; }
echo "built   $vsix"
[ "${1:-}" = "--no-install" ] && exit 0

CODE="${CODE:-$(command -v code || true)}"
[ -n "$CODE" ] || { echo "VSCode 'code' command not found; run this in the VSCode terminal or set CODE=" >&2; exit 1; }
"$CODE" --install-extension "$vsix" --force

# Earlier builds were installed under other IDs; remove those so there is only one status-bar button.
current=$(printf '%s.%s' "$publisher" "$name" | tr '[:upper:]' '[:lower:]')
"$CODE" --list-extensions | while read -r id; do
    case "$id" in
        *."$name" | *.claude-account-switch)
            [ "$(printf '%s' "$id" | tr '[:upper:]' '[:lower:]')" = "$current" ] || "$CODE" --uninstall-extension "$id" ;;
    esac
done
echo "done. Reload VSCode to load the new version."
