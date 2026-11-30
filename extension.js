// Account Switch Button for Claude Code: status-bar button that sets CLAUDE_CONFIG_DIR in the global (user)
// claudeCode.environmentVariables setting. Claude Code 2.1.332 copies an absolute
// CLAUDE_CONFIG_DIR from that setting into the env of the claude process it spawns.
//   personal  = no entry (default ~/.claude, %USERPROFILE%\.claude on Windows)
//   <name>    = ~/.claude-<name>
// Supports Windows and Linux (including Remote-SSH, where it runs on the remote host).
// Only NEW Claude Code sessions pick up a change.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';
const CLAUDE_BIN = IS_WIN ? 'claude.exe' : 'claude';
const HOME = os.homedir();
const PERSONAL_DIR = path.join(HOME, '.claude');
const SHARED = ['ide', 'projects', 'skills', 'plugins']; // linked to .claude (junction / symlink)
const MARKER = '.account-switch';
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const SECTION = 'claudeCode';
const KEY = 'environmentVariables';

const isConfigDir = (name) => String(name).toUpperCase() === 'CLAUDE_CONFIG_DIR';
const norm = (p) => {
  const r = path.resolve(String(p)).replace(/[\\/]+$/, '');
  return IS_WIN ? r.toLowerCase() : r; // only Windows paths are case-insensitive
};
const dirFor = (acc) => (acc === 'personal' ? PERSONAL_DIR : path.join(HOME, `.claude-${acc}`));
const loggedIn = (acc) => fs.existsSync(path.join(dirFor(acc), '.credentials.json'));
// How an account dir is shown to the user.
const label = (acc) => {
  const dir = acc === 'personal' ? '.claude' : `.claude-${acc}`;
  return IS_WIN ? `%USERPROFILE%\\${dir}` : `~/${dir}`;
};

// Accounts = personal + every ~/.claude-<name> dir that looks like a config dir.
function listAccounts() {
  const out = ['personal'];
  let names = [];
  try { names = fs.readdirSync(HOME); } catch { /* ignore */ }
  for (const n of names.sort()) {
    const m = /^\.claude-(.+)$/.exec(n);
    if (!m || !NAME_RE.test(m[1])) continue;
    const d = path.join(HOME, n);
    try { if (!fs.statSync(d).isDirectory()) continue; } catch { continue; }
    if (['.claude.json', '.credentials.json', MARKER].some((f) => fs.existsSync(path.join(d, f)))) out.push(m[1]);
  }
  return out;
}

function readEntries() {
  const v = vscode.workspace.getConfiguration(SECTION).inspect(KEY)?.globalValue;
  return Array.isArray(v) ? v.filter((e) => e && typeof e === 'object') : [];
}

function currentAccount() {
  const e = readEntries().find((x) => isConfigDir(x.name));
  if (!e || !e.value) return 'personal';
  const m = /^\.claude-(.+)$/.exec(path.basename(path.resolve(String(e.value))));
  if (m && norm(e.value) === norm(dirFor(m[1]))) return m[1];
  return norm(e.value) === norm(PERSONAL_DIR) ? 'personal' : 'other';
}

async function setAccount(acc) {
  const rest = readEntries().filter((x) => !isConfigDir(x.name));
  const next = acc === 'personal' ? rest : [...rest, { name: 'CLAUDE_CONFIG_DIR', value: dirFor(acc) }];
  await vscode.workspace.getConfiguration(SECTION).update(KEY, next, vscode.ConfigurationTarget.Global);
}

// Create ~/.claude-<name>: links for shared dirs, copy of settings.json.
function createAccountDir(acc) {
  const d = dirFor(acc);
  fs.mkdirSync(d, { recursive: true });
  for (const s of SHARED) {
    const link = path.join(d, s), target = path.join(PERSONAL_DIR, s);
    if (fs.existsSync(link)) continue;
    fs.mkdirSync(target, { recursive: true });
    fs.symlinkSync(target, link, 'junction'); // Windows: junction, no admin rights; elsewhere: symlink
  }
  const ps = path.join(PERSONAL_DIR, 'settings.json'), ws = path.join(d, 'settings.json');
  if (!fs.existsSync(ws) && fs.existsSync(ps)) fs.copyFileSync(ps, ws);
  fs.writeFileSync(path.join(d, MARKER), 'Created by Account Switch Button for Claude Code.\n');
}

function claudeExe() {
  const ext = vscode.extensions.getExtension('anthropic.claude-code');
  if (!ext) return undefined;
  const p = path.join(ext.extensionPath, 'resources', 'native-binary', CLAUDE_BIN);
  return fs.existsSync(p) ? p : undefined;
}

// Log in through the CLI in a terminal whose CLAUDE_CONFIG_DIR is set explicitly.
// Do NOT use the Claude panel's own sign-in screen: the extension saves that login to
// the default .claude regardless of the selected account.
function login(acc) {
  const exe = claudeExe();
  if (!exe) {
    vscode.window.showErrorMessage('Account Switch Button for Claude Code: could not find the Claude Code extension\'s bundled ' + CLAUDE_BIN + '.');
    return;
  }
  const t = vscode.window.createTerminal({
    name: `Claude login (${acc})`,
    shellPath: exe,
    shellArgs: ['auth', 'login'],
    env: { CLAUDE_CONFIG_DIR: acc === 'personal' ? null : dirFor(acc) },
  });
  t.show();
  vscode.window.showInformationMessage(`Sign in with your "${acc}" account in the browser that opens.`);
}

// Delete ~/.claude-<name>. The shared dirs inside are links into .claude,
// so they are unlinked one by one first (never recursed into); the folder is only removed
// recursively once no link is left in it.
async function deleteAccount(refresh) {
  const others = listAccounts().filter((a) => a !== 'personal');
  if (others.length === 0) return vscode.window.showInformationMessage('Claude: there are no accounts to delete besides personal.');
  const pick = await vscode.window.showQuickPick(
    others.map((a) => ({ label: a, description: label(a) })),
    { placeHolder: 'Delete which Claude account? (personal cannot be deleted)' }
  );
  if (!pick) return;
  const acc = pick.label;
  const d = dirFor(acc);
  if (acc === 'personal' || !NAME_RE.test(acc) || norm(path.dirname(d)) !== norm(HOME)) return; // paranoia
  const ok = await vscode.window.showWarningMessage(
    `Delete the Claude account "${acc}"?`,
    { modal: true, detail: `This signs it out and deletes ${d}.\nShared history, skills and plugins in .claude are kept.` },
    'Delete'
  );
  if (ok !== 'Delete') return;

  if (currentAccount() === acc) { await setAccount('personal'); refresh(); }

  const exe = claudeExe();
  if (exe && loggedIn(acc)) {
    require('child_process').spawnSync(exe, ['auth', 'logout'], {
      env: { ...process.env, CLAUDE_CONFIG_DIR: d }, timeout: 30000, windowsHide: true, stdio: 'ignore',
    });
  }

  try {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p); // removes the link itself, not its target
    }
    const left = fs.readdirSync(d).filter((n) => fs.lstatSync(path.join(d, n)).isSymbolicLink());
    if (left.length) throw new Error(`links still present: ${left.join(', ')}`);
    fs.rmSync(d, { recursive: true, force: true });
  } catch (err) {
    vscode.window.showErrorMessage(`Account Switch Button for Claude Code: could not fully delete ${d}: ${err.message}. Nothing in .claude was touched.`);
    refresh();
    return;
  }
  refresh();
  vscode.window.showInformationMessage(`Claude: deleted account "${acc}".`);
}

// An open chat keeps the claude process it started with, so it stays on its old account.
// Restart = end only the chat processes: the claude children of this extension host
// (Claude Code runs in the same host) started with "--input-format stream-json". The chat
// then relaunches with its same session id (on the next message, or via the chat's own
// Restart button), and the new process reads the newly selected account.
const cp = require('child_process');
const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

// Linux: same filter as below, read straight from /proc.
function linuxChatProcessIds() {
  return fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((pid) => {
    try {
      const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      if (Number(/^PPid:\s*(\d+)/m.exec(status)?.[1]) !== process.pid) return false;
      const argv = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      return path.basename(argv[0]) === 'claude' &&
        argv.some((a, i) => a === '--input-format' && argv[i + 1] === 'stream-json');
    } catch { return false; } // exited while we were looking
  }).map(Number);
}

function chatProcessIds() {
  if (process.platform === 'linux') return linuxChatProcessIds();
  if (!IS_WIN) throw new Error(`restarting chats is not supported on ${process.platform}`);
  const ps = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} and Name='claude.exe'" | ` +
    `Where-Object { $_.CommandLine -like '*--input-format stream-json*' } | ForEach-Object { $_.ProcessId }`;
  const r = cp.spawnSync(path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
  if (r.error) throw r.error;
  return (r.stdout || '').split(/\s+/).filter((s) => /^\d+$/.test(s)).map(Number);
}

// Ctrl+Break makes claude.exe exit with code 0, which the chat does not report as an error
// (a forced kill exits 1 and shows "Claude Code process exited with code 1"). Ctrl+C is
// not used: chats started by the console-less extension host ignore it.
// Ctrl+Break reaches every process on the target's console (the chat and its own child
// processes, and this helper, which it also ends), so the helper refuses (exit 3) if this
// extension host is on that console too; the caller then force-kills instead.
const CTRL_C_PS = [
  'param([int]$T, [int]$H)',
  "Add-Type -Namespace W -Name K -MemberDefinition '" +
    '[DllImport("kernel32.dll")] public static extern bool FreeConsole();' +
    '[DllImport("kernel32.dll")] public static extern bool AttachConsole(uint p);' +
    '[DllImport("kernel32.dll")] public static extern uint GetConsoleProcessList(uint[] l, uint n);' +
    '[DllImport("kernel32.dll")] public static extern bool SetConsoleCtrlHandler(System.IntPtr h, bool a);' +
    '[DllImport("kernel32.dll")] public static extern bool GenerateConsoleCtrlEvent(uint e, uint g);' + "'",
  '[W.K]::FreeConsole() | Out-Null',
  'if (-not [W.K]::AttachConsole([uint32]$T)) { exit 2 }',
  '$l = New-Object uint32[] 256; $n = [W.K]::GetConsoleProcessList($l, 256)',
  'if ($n -eq 0 -or $n -gt 256 -or ($l[0..($n-1)] -contains [uint32]$H)) { [W.K]::FreeConsole() | Out-Null; exit 3 }',
  '$ok = [W.K]::GenerateConsoleCtrlEvent(1, 0); [W.K]::FreeConsole() | Out-Null',
  'if ($ok) { exit 0 } else { exit 4 }',
].join('\n');

const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function ctrlCStatus(pid) {
  const r = cp.spawnSync(path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `& { ${CTRL_C_PS} } ${pid} ${process.pid}`], { windowsHide: true, timeout: 20000, encoding: 'utf8' });
  return { status: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim(), error: r.error && r.error.message };
}
// 2 = could not attach, 3 = refused (extension host on that console): nothing was sent.
// Anything else, including the helper being ended by its own Ctrl+Break, counts as sent;
// whether it worked is judged by the chat process exiting.
const sendCtrlC = (pid) => ![2, 3].includes(ctrlCStatus(pid).status);

// Linux: SIGINT is the signal that makes claude exit with code 0 (SIGTERM gives 143).
function interrupt(pid) {
  if (IS_WIN) return sendCtrlC(pid);
  try { process.kill(pid, 'SIGINT'); return true; } catch { return false; }
}

function forceKill(pid) {
  if (IS_WIN) cp.spawnSync(path.join(SYS32, 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  else try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
}

// Returns { graceful, forced } counts. Exported for tests.
async function stopProcesses(pids) {
  const tried = pids.filter((pid) => interrupt(pid));
  for (let i = 0; i < 25 && tried.some(isAlive); i++) await sleep(200); // up to 5 s
  let forced = 0;
  for (const pid of pids) {
    if (!isAlive(pid)) continue;
    forceKill(pid);
    forced++;
  }
  return { graceful: pids.length - forced, forced };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function restartChats(acc) {
  let pids;
  try { pids = chatProcessIds(); } catch (err) {
    vscode.window.showErrorMessage(`Account Switch Button for Claude Code: could not list Claude processes: ${err.message}`);
    return;
  }
  if (!pids.length) {
    vscode.window.showInformationMessage(`Claude: no Claude chat is running. Your next message starts on "${acc}".`);
    return;
  }
  const { forced } = await stopProcesses(pids);
  vscode.window.showInformationMessage(
    `Claude: restarted ${pids.length} chat${pids.length > 1 ? 's' : ''} on "${acc}". Send your next message to continue the same conversation.` +
    (forced ? ' (If the chat shows that the process exited or was terminated, click Restart in the chat.)' : ''));
}

const RESTART = 'Restart Claude chat';
const NEW_CHAT = 'New conversation';
async function offerRestart(acc, justSwitched) {
  const msg = justSwitched
    ? `Claude: switched to "${acc}". Chats that are already open still use their old account. Restart them? (stops any reply in progress)`
    : `Claude: restart open Claude chats so they use "${acc}"? (stops any reply in progress)`;
  const b = await vscode.window.showInformationMessage(msg, RESTART, NEW_CHAT);
  if (b === RESTART) await restartChats(acc);
  else if (b === NEW_CHAT) await vscode.commands.executeCommand('claude-vscode.newConversation');
}

async function addAccount(refresh) {
  const existing = listAccounts();
  const name = await vscode.window.showInputBox({
    title: 'Add Claude account',
    prompt: 'Account name (lowercase letters, digits, dashes). Its config goes in ' + label('<name>') + '.',
    placeHolder: 'e.g. client-a',
    validateInput: (v) => {
      v = v.trim();
      if (!NAME_RE.test(v)) return 'Use 1-32 lowercase letters, digits or dashes, starting with a letter or digit.';
      if (v === 'personal' || existing.includes(v)) return `"${v}" already exists.`;
      if (fs.existsSync(dirFor(v))) return `${dirFor(v)} already exists but is not a Claude config dir.`;
      return undefined;
    },
  });
  if (!name) return;
  const acc = name.trim();
  try {
    createAccountDir(acc);
  } catch (err) {
    vscode.window.showErrorMessage(`Account Switch Button for Claude Code: could not create ${dirFor(acc)}: ${err.message}`);
    return;
  }
  await setAccount(acc);
  refresh();
  login(acc);
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = 'claudeAccountSwitch.pick';

  const refresh = () => {
    const acc = currentAccount();
    const warn = acc !== 'other' && !loggedIn(acc);
    item.text = `$(account) Claude: ${acc}${warn ? ' (not logged in)' : ''}`;
    item.tooltip = acc === 'other'
      ? 'CLAUDE_CONFIG_DIR in claudeCode.environmentVariables points somewhere else. Click to switch.'
      : `New Claude Code sessions use the "${acc}" account (${dirFor(acc)}). Click to switch.`;
    item.backgroundColor = acc === 'personal' ? undefined : new vscode.ThemeColor('statusBarItem.warningBackground');
    item.show();
  };

  context.subscriptions.push(
    item,
    vscode.commands.registerCommand('claudeAccountSwitch.add', () => addAccount(refresh)),
    vscode.commands.registerCommand('claudeAccountSwitch.delete', () => deleteAccount(refresh)),
    // Repair only (command palette): log in again to the currently selected account.
    vscode.commands.registerCommand('claudeAccountSwitch.login', () => {
      const acc = currentAccount();
      if (acc === 'other') return vscode.window.showErrorMessage('Account Switch Button for Claude Code: CLAUDE_CONFIG_DIR points to a folder this extension does not manage.');
      login(acc);
    }),
    vscode.commands.registerCommand('claudeAccountSwitch.restartChat', () => offerRestart(currentAccount(), false)),
    vscode.commands.registerCommand('claudeAccountSwitch.pick', async () => {
      const cur = currentAccount();
      const accounts = listAccounts();
      const picks = [{ label: 'Switch to', kind: vscode.QuickPickItemKind.Separator }];
      for (const a of accounts) {
        picks.push({
          label: (a === cur ? '$(check) ' : '$(blank) ') + a,
          description: label(a) + (loggedIn(a) ? '' : '  (not logged in)'),
          value: { op: 'switch', acc: a },
        });
      }
      picks.push({ label: 'Accounts', kind: vscode.QuickPickItemKind.Separator });
      picks.push({ label: '$(debug-restart) Restart Claude chats on this account...', description: 'ends only the chat processes', value: { op: 'restart' } });
      picks.push({ label: '$(add) Add a new account...', value: { op: 'add' } });
      if (accounts.length > 1) picks.push({ label: '$(trash) Delete an account...', value: { op: 'delete' } });
      const choice = await vscode.window.showQuickPick(picks, { placeHolder: `Claude account for new sessions (now: ${cur})` });
      if (!choice || !choice.value) return;
      const { op, acc } = choice.value;
      if (op === 'add') return addAccount(refresh);
      if (op === 'delete') return deleteAccount(refresh);
      if (op === 'restart') return offerRestart(cur, false);
      if (acc === cur) return;
      await setAccount(acc);
      refresh();
      if (!loggedIn(acc)) {
        const b = await vscode.window.showWarningMessage(`Claude: switched to "${acc}", which is not logged in yet.`, 'Log in now');
        if (b) login(acc);
        return;
      }
      await offerRestart(acc, true);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration(`${SECTION}.${KEY}`)) refresh(); }),
    vscode.window.onDidCloseTerminal(() => refresh()),
    vscode.window.onDidChangeWindowState((s) => { if (s.focused) refresh(); })
  );
  refresh();
}

function deactivate() {}
module.exports = { activate, deactivate, _test: { stopProcesses, ctrlCStatus } };
