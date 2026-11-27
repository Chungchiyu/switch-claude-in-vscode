#!/bin/sh
# Linux counterpart of install.ps1. No root needed. Does not edit VSCode settings.
# For Remote-SSH, run it in the VSCode integrated terminal so "code" targets the remote host.
# Set CODE=/path/to/code to pick the VSCode CLI yourself.
set -eu
src=$(cd "$(dirname "$0")" && pwd)
personal="$HOME/.claude"
work="$HOME/.claude-work"

CODE="${CODE:-$(command -v code || true)}"
[ -n "$CODE" ] || { echo "VSCode 'code' command not found; run this in the VSCode terminal or set CODE=" >&2; exit 1; }
command -v zip >/dev/null || { echo "'zip' is required to build the .vsix" >&2; exit 1; }

# 1. Work config dir: shared ide/projects/skills/plugins (symlinks), copied settings.json.
[ -d "$work" ] || { mkdir -m 700 "$work"; echo "created $work"; }
for d in ide projects skills plugins; do
    link="$work/$d"; target="$personal/$d"
    if [ -e "$link" ] || [ -L "$link" ]; then echo "exists  $link"; continue; fi
    mkdir -p "$target"
    ln -s "$target" "$link"
    echo "symlink $link -> $target"
done
if [ ! -e "$work/settings.json" ] && [ -f "$personal/settings.json" ]; then
    cp "$personal/settings.json" "$work/settings.json"
    echo "copied  $personal/settings.json -> $work/settings.json (a copy, not shared)"
fi

# 2. Pack the vsix.
field() { sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p" "$src/package.json" | head -n 1; }
name=$(field name); version=$(field version); publisher=$(field publisher)
display=$(field displayName); description=$(field description); engine=$(field vscode)
vsix="$src/$name-$version.vsix"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/extension"
cp "$src/package.json" "$src/extension.js" "$stage/extension/"
cat > "$stage/extension.vsixmanifest" <<XML
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$name" Version="$version" Publisher="$publisher" />
    <DisplayName>$display</DisplayName>
    <Description xml:space="preserve">$description</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="$engine" /></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" /></Assets>
</PackageManifest>
XML
printf '%s' '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json" /><Default Extension=".js" ContentType="application/javascript" /><Default Extension=".vsixmanifest" ContentType="text/xml" /></Types>' > "$stage/[Content_Types].xml"
rm -f "$vsix"
(cd "$stage" && zip -q -r "$vsix" .)
echo "built   $vsix"

# 3. Install into VSCode.
"$CODE" --install-extension "$vsix" --force
echo "done. Reload VSCode; the status bar shows 'Claude: personal'."
