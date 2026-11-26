# Installs the Claude Account Switch button. No admin needed. Does not edit VSCode settings.
$ErrorActionPreference = 'Stop'
$src  = $PSScriptRoot
$home_ = $env:USERPROFILE
$personal = Join-Path $home_ '.claude'
$work = Join-Path $home_ '.claude-work'

# 1. Work config dir: shared ide/projects/skills/plugins (junctions), copied settings.json.
if (-not (Test-Path $work)) { New-Item -ItemType Directory $work | Out-Null; "created $work" }
foreach ($d in 'ide', 'projects', 'skills', 'plugins') {
    $link = Join-Path $work $d; $target = Join-Path $personal $d
    if (Test-Path $link) { "exists  $link"; continue }
    if (-not (Test-Path $target)) { New-Item -ItemType Directory $target | Out-Null }
    New-Item -ItemType Junction -Path $link -Target $target | Out-Null
    "junction $link -> $target"
}
$ws = Join-Path $work 'settings.json'; $ps = Join-Path $personal 'settings.json'
if (-not (Test-Path $ws) -and (Test-Path $ps)) { Copy-Item $ps $ws; "copied  $ps -> $ws (a copy, not shared)" }

# 2. Pack the vsix (zip entries must use forward slashes).
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$pkg = Get-Content (Join-Path $src 'package.json') -Raw | ConvertFrom-Json
$vsix = Join-Path $src ("{0}-{1}.vsix" -f $pkg.name, $pkg.version)
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($pkg.name)" Version="$($pkg.version)" Publisher="$($pkg.publisher)" />
    <DisplayName>$($pkg.displayName)</DisplayName>
    <Description xml:space="preserve">$($pkg.description)</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($pkg.engines.vscode)" /></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" /></Assets>
</PackageManifest>
"@
$types = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json" /><Default Extension=".js" ContentType="application/javascript" /><Default Extension=".vsixmanifest" ContentType="text/xml" /></Types>'
if (Test-Path $vsix) { Remove-Item $vsix }
$zip = [IO.Compression.ZipFile]::Open($vsix, 'Create')
try {
    $utf8 = New-Object Text.UTF8Encoding $false
    foreach ($e in @(@('[Content_Types].xml', $types), @('extension.vsixmanifest', $manifest))) {
        $w = New-Object IO.StreamWriter ($zip.CreateEntry($e[0]).Open()), $utf8; $w.Write($e[1]); $w.Dispose()
    }
    foreach ($f in 'package.json', 'extension.js') {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $src $f), "extension/$f") | Out-Null
    }
} finally { $zip.Dispose() }
"built   $vsix"

# 3. Install into VSCode.
$code = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin\code.cmd'
& $code --install-extension $vsix --force
if ($LASTEXITCODE -ne 0) { throw "code --install-extension failed with exit code $LASTEXITCODE" }
"done. Reload VSCode; the status bar shows 'Claude: personal'."
