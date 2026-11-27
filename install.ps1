# Builds the extension with vsce and installs it into the local VS Code. No admin needed.
# Needs Node.js: on PATH, or a portable copy in %USERPROFILE%\.local\node.
#   powershell -ExecutionPolicy Bypass -File install.ps1            # build + install
#   powershell -ExecutionPolicy Bypass -File install.ps1 -NoInstall # build only (dist\*.vsix)
param([switch]$NoInstall)
$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    $portable = Join-Path $env:USERPROFILE '.local\node'
    if (-not (Test-Path (Join-Path $portable 'npm.cmd'))) { throw "Node.js not found on PATH or in $portable" }
    $env:Path = "$portable;$env:Path"
}

Push-Location $src
try {
    if (-not (Test-Path 'node_modules\@vscode\vsce')) {
        npm ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE" }
    }
    npm run package
    if ($LASTEXITCODE -ne 0) { throw "vsce package failed with exit code $LASTEXITCODE" }
} finally { Pop-Location }

$pkg = Get-Content (Join-Path $src 'package.json') -Raw | ConvertFrom-Json
$vsix = Join-Path $src ("dist\{0}-win32-x64-{1}.vsix" -f $pkg.name, $pkg.version)
if (-not (Test-Path $vsix)) { throw "expected package not found: $vsix" }
"built   $vsix"
if ($NoInstall) { return }

$code = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin\code.cmd'
& $code --install-extension $vsix --force
if ($LASTEXITCODE -ne 0) { throw "code --install-extension failed with exit code $LASTEXITCODE" }

# Earlier builds were installed under other IDs (local.claude-account-switch,
# Nickchung.claude-account-switch, ...); remove those copies so there is only one
# status-bar button.
$current = "$($pkg.publisher).$($pkg.name)"
$names = @($pkg.name, 'claude-account-switch')
foreach ($id in (& $code --list-extensions)) {
    $isOurs = $names | Where-Object { $id -like "*.$_" }
    if ($isOurs -and $id -ne $current) { & $code --uninstall-extension $id }
}
"done. Reload VS Code to load the new version."
