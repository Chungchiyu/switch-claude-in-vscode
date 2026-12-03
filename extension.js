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

// Display names. An account's id is fixed by its folder (personal = .claude, <id> = .claude-<id>);
// the name shown everywhere can be changed and lives in the user setting
// claudeAccountSwitch.accountNames ({ <id>: "<name>" }). Folders are never renamed: .claude is
// Claude Code's default, and a folder in use by a running chat cannot be moved on Windows.
const NAMES_KEY = 'accountNames';
const MAX_NAME = 40;
function customNames() {
  const v = vscode.workspace.getConfiguration('claudeAccountSwitch').get(NAMES_KEY);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
const displayName = (acc) => {
  const n = customNames()[acc];
  return typeof n === 'string' && n.trim() ? n.trim() : acc;
};
async function saveName(acc, name) {
  const all = { ...customNames() };
  const next = !name || name === acc ? undefined : name;
  if (all[acc] === next) return;
  if (next === undefined) delete all[acc]; else all[acc] = next;
  await vscode.workspace.getConfiguration('claudeAccountSwitch')
    .update(NAMES_KEY, Object.keys(all).length ? all : undefined, vscode.ConfigurationTarget.Global);
}
// Error text, or undefined when `name` can be used for account `except` (undefined = a new account).
function nameProblem(name, except) {
  if (!name) return 'Enter a name.';
  if (name.length > MAX_NAME) return `Use at most ${MAX_NAME} characters.`;
  if (/[\u0000-\u001f]/.test(name)) return 'The name cannot contain line breaks or control characters.';
  const clash = listAccounts().find((a) => a !== except && displayName(a).toLowerCase() === name.toLowerCase());
  return clash ? `Another account is already called "${displayName(clash)}".` : undefined;
}
// Folder id for a new account named `name`: ASCII letters and digits of the name, else "account".
function idFor(name) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '') || 'account';
  const taken = new Set(['personal', 'other', ...listAccounts()]);
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`;
    if (!taken.has(id) && !fs.existsSync(dirFor(id))) return id;
  }
}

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
    name: `Claude login (${displayName(acc)})`,
    shellPath: exe,
    shellArgs: ['auth', 'login'],
    env: { CLAUDE_CONFIG_DIR: acc === 'personal' ? null : dirFor(acc) },
  });
  t.show();
  vscode.window.showInformationMessage(`Sign in with your "${displayName(acc)}" account in the browser that opens.`);
}

// Delete ~/.claude-<name>. The shared dirs inside are links into .claude,
// so they are unlinked one by one first (never recursed into); the folder is only removed
// recursively once no link is left in it.
async function deleteAccount(refresh) {
  const others = listAccounts().filter((a) => a !== 'personal');
  const main = displayName('personal');
  if (others.length === 0) return vscode.window.showInformationMessage(`Claude: there are no accounts to delete besides "${main}".`);
  const pick = await vscode.window.showQuickPick(
    others.map((a) => ({ label: displayName(a), description: label(a), acc: a })),
    { placeHolder: `Delete which Claude account? ("${main}", the default account, cannot be deleted)` }
  );
  if (!pick) return;
  const acc = pick.acc;
  const name = displayName(acc);
  const d = dirFor(acc);
  if (acc === 'personal' || !NAME_RE.test(acc) || norm(path.dirname(d)) !== norm(HOME)) return; // paranoia
  const ok = await vscode.window.showWarningMessage(
    `Delete the Claude account "${name}"?`,
    { modal: true, detail: `This signs it out and deletes ${d}.\nShared history, skills and plugins in .claude are kept.` },
    'Delete'
  );
  if (ok !== 'Delete') return;

  if (currentAccount() === acc) { await setAccountTracked('personal'); refresh(); }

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
  try { await saveName(acc, null); } catch { /* the name entry is harmless */ }
  refresh();
  vscode.window.showInformationMessage(`Claude: deleted account "${name}".`);
}

// An open chat keeps the claude process it started with, so it stays on its old account.
// Restart = end only the chat processes: the claude children of this extension host
// (Claude Code runs in the same host) started with "--input-format stream-json". The chat
// then relaunches with its same session id (on the next message, or via the chat's own
// Restart button), and the new process reads the newly selected account.
const cp = require('child_process');
const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

const resumeId = (cmdline) => (/--resume[= ]([0-9a-f-]{36})/i.exec(cmdline) || [])[1];

// Linux: same filter as below, read straight from /proc.
function linuxChatProcesses() {
  let bootMs = 0;
  try { bootMs = Number(/^btime\s+(\d+)/m.exec(fs.readFileSync('/proc/stat', 'utf8'))[1]) * 1000; } catch { /* ignore */ }
  const out = [];
  for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      if (Number(/^PPid:\s*(\d+)/m.exec(status)?.[1]) !== process.pid) continue;
      const argv = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (path.basename(argv[0]) !== 'claude' ||
        !argv.some((a, i) => a === '--input-format' && argv[i + 1] === 'stream-json')) continue;
      // field 22 of /proc/<pid>/stat = start time in clock ticks (100 per second) after boot
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
      out.push({ pid: Number(pid), created: bootMs && ticks ? bootMs + ticks * 10 : Date.now(), sessionId: resumeId(argv.join(' ')) });
    } catch { /* exited while we were looking */ }
  }
  return out;
}

// Chat processes of this window: [{ pid, created (ms), sessionId (from --resume, or undefined for a new chat) }].
function chatProcesses() {
  if (process.platform === 'linux') return linuxChatProcesses();
  if (!IS_WIN) throw new Error(`restarting chats is not supported on ${process.platform}`);
  const ps = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} and Name='claude.exe'" | ` +
    `Where-Object { $_.CommandLine -like '*--input-format stream-json*' } | ForEach-Object { ` +
    `'{0}|{1}|{2}' -f $_.ProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds(), $_.CommandLine }`;
  const r = cp.spawnSync(path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
  if (r.error) throw r.error;
  return (r.stdout || '').split(/\r?\n/).map((l) => /^(\d+)\|(\d+)\|(.*)$/.exec(l)).filter(Boolean).map((m) => ({
    pid: Number(m[1]), created: Number(m[2]), sessionId: resumeId(m[3]),
  }));
}
const chatProcessIds = () => chatProcesses().map((p) => p.pid);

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
    vscode.window.showInformationMessage(`Claude: no Claude chat is running. Your next message starts on "${displayName(acc)}".`);
    return;
  }
  const { forced } = await stopProcesses(pids);
  vscode.window.showInformationMessage(
    `Claude: restarted ${pids.length} chat${pids.length > 1 ? 's' : ''} on "${displayName(acc)}". Send your next message to continue the same conversation.` +
    (forced ? ' (If the chat shows that the process exited or was terminated, click Restart in the chat.)' : ''));
}

const RESTART = 'Restart Claude chat';
const NEW_CHAT = 'New conversation';
async function offerRestart(acc, justSwitched) {
  const msg = justSwitched
    ? `Claude: switched to "${displayName(acc)}". Chats that are already open still use their old account. Restart them? (stops any reply in progress)`
    : `Claude: restart open Claude chats so they use "${displayName(acc)}"? (stops any reply in progress)`;
  const b = await vscode.window.showInformationMessage(msg, RESTART, NEW_CHAT);
  if (b === RESTART) await restartChats(acc);
  else if (b === NEW_CHAT) await vscode.commands.executeCommand('claude-vscode.newConversation');
}

// ---- Auto-switch when an account is out of usage (setting claudeAccountSwitch.autoSwitchOnLimit) ----
// Every account's config dir junctions "projects" to .claude\projects, so all chat transcripts
// land there. When a claude.ai usage limit stops a reply, claude.exe appends a synthetic
// assistant line: {"type":"assistant","isApiErrorMessage":true,"error":"rate_limit",
// "apiError":"usage_limit_reached","apiErrorParams":{"rate_limit_info":{"status":"rejected",
// "resetsAt":<unix s>,"rateLimitType":"five_hour"}},"sessionId":...}. Short "capacity" 429s
// carry apiErrorIsTransient and are ignored.
const PROJECTS = path.join(PERSONAL_DIR, 'projects');
const AUTO_KEY = 'autoSwitchOnLimit';
const DEFAULT_LIMIT_MS = 5 * 60 * 60 * 1000; // when the reset time is unknown
let stateDir; // context.globalStorageUri, shared by all VS Code windows

const autoSwitchOn = () => vscode.workspace.getConfiguration('claudeAccountSwitch').get(AUTO_KEY) === true;

// Returns { sessionId, uuid, timestamp, resetsAt, kind } for a usage-limit line, else null. Exported for tests.
function limitInfo(line) {
  let o;
  try { o = JSON.parse(line); } catch { return null; }
  if (!o || o.type !== 'assistant' || o.isApiErrorMessage !== true || o.apiErrorIsTransient === true) return null;
  const info = (o.apiErrorParams && o.apiErrorParams.rate_limit_info) || {};
  const text = ((o.message && Array.isArray(o.message.content)) ? o.message.content : [])
    .map((c) => (c && c.type === 'text' ? c.text : '')).join(' ');
  const usage = ['usage_limit_reached', 'model_requires_usage_credits'].includes(o.apiError) ||
    (o.error === 'rate_limit' && (info.status === 'rejected' || /hit your .*limit|usage limit/i.test(text)));
  if (!usage) return null;
  let resetsAt = Number(info.resetsAt) || undefined;
  if (resetsAt && resetsAt < 1e12) resetsAt *= 1000;
  return { sessionId: o.sessionId, uuid: o.uuid, timestamp: Date.parse(o.timestamp) || Date.now(), resetsAt, kind: info.rateLimitType };
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
// { <account>: resetsAt ms } for accounts known to be out of usage; expired entries dropped.
function limits() {
  const all = readJson(path.join(stateDir, 'limits.json'), {});
  const now = Date.now();
  return Object.fromEntries(Object.entries(all).filter(([, t]) => typeof t === 'number' && t > now));
}
function markLimited(acc, until) {
  writeJson(path.join(stateDir, 'limits.json'), { ...limits(), [acc]: until });
}
function clearLimited(acc) {
  const l = limits(); delete l[acc]; writeJson(path.join(stateDir, 'limits.json'), l);
}
const fmtTime = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });

// Several VS Code windows see the same transcript line; the first to create the claim file acts.
function claim(uuid) {
  if (!uuid || !/^[0-9a-zA-Z-]{8,64}$/.test(uuid)) return true;
  const dir = path.join(stateDir, 'claims');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, uuid), String(process.pid), { flag: 'wx' });
    return true;
  } catch { return false; }
}
function pruneClaims() {
  const dir = path.join(stateDir, 'claims');
  try {
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      if (Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.unlinkSync(p);
    }
  } catch { /* ignore */ }
}

// Calls onLimit(info) for each usage-limit line appended to a transcript after start.
function watchTranscripts(onLimit) {
  const startedAt = Date.now();
  const offsets = new Map(), rest = new Map(), timers = new Map();
  const scan = (file) => {
    let st;
    try { st = fs.statSync(file); } catch { offsets.delete(file); rest.delete(file); return; }
    let off = offsets.get(file);
    // First sight of a file: read only its tail; the timestamp filter below drops old lines.
    if (off === undefined || st.size < off) { off = Math.max(0, st.size - 256 * 1024); rest.set(file, ''); }
    if (st.size === off) { offsets.set(file, off); return; }
    const len = Math.min(st.size - off, 8 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, len, off); } finally { fs.closeSync(fd); }
    offsets.set(file, off + len);
    const lines = ((rest.get(file) || '') + buf.toString('utf8')).split('\n');
    rest.set(file, lines.pop()); // incomplete last line, finished by a later write
    for (const l of lines) {
      if (!l.includes('isApiErrorMessage')) continue;
      const info = limitInfo(l);
      if (info && info.timestamp >= startedAt - 5000) onLimit(info);
    }
  };
  let w;
  try {
    fs.mkdirSync(PROJECTS, { recursive: true });
    w = fs.watch(PROJECTS, { recursive: true }, (_ev, name) => {
      if (!name || !String(name).endsWith('.jsonl')) return;
      const file = path.join(PROJECTS, String(name));
      clearTimeout(timers.get(file));
      timers.set(file, setTimeout(() => { timers.delete(file); try { scan(file); } catch { /* ignore */ } }, 300));
    });
  } catch (err) {
    console.error(`Account Switch Button for Claude Code: cannot watch ${PROJECTS}: ${err.message}`);
    return { dispose() {} };
  }
  return { dispose() { w.close(); for (const t of timers.values()) clearTimeout(t); } };
}

// The account whose limit was hit: the one selected when that chat process started.
function accountAt(time) {
  const s = readJson(path.join(stateDir, 'last-switch.json'), null);
  return s && typeof s.at === 'number' && time < s.at ? s.from : currentAccount();
}
async function setAccountTracked(acc) {
  const from = currentAccount();
  await setAccount(acc);
  if (stateDir && from !== acc) writeJson(path.join(stateDir, 'last-switch.json'), { from, to: acc, at: Date.now() });
}

let handling = Promise.resolve();
function onLimitHit(info, refresh) {
  handling = handling.then(() => handleLimit(info, refresh)).catch((err) =>
    vscode.window.showErrorMessage(`Account Switch Button for Claude Code: auto-switch failed: ${err.message}`));
}

async function handleLimit(info, refresh) {
  if (!autoSwitchOn()) return;
  // Act only in the window that runs this chat: its process has --resume=<session>, or,
  // for a chat started fresh, no --resume at all.
  const procs = chatProcesses();
  let mine = procs.filter((p) => p.sessionId && p.sessionId === info.sessionId);
  if (!mine.length) mine = procs.filter((p) => !p.sessionId);
  if (!mine.length || !claim(info.uuid)) return;

  const from = accountAt(Math.min(...mine.map((p) => p.created)));
  const until = info.resetsAt || Date.now() + DEFAULT_LIMIT_MS;
  if (from !== 'other') markLimited(from, until);
  refresh();

  const cur = currentAccount();
  const l = limits();
  let to = cur;
  if (cur === from || l[cur]) {
    const accs = listAccounts();
    const i = accs.indexOf(from);
    const order = [...accs.slice(i + 1), ...accs.slice(0, Math.max(i, 0))];
    to = order.find((a) => a !== from && loggedIn(a) && !l[a]);
  }
  if (!to) {
    const soonest = Math.min(...Object.values(limits()));
    vscode.window.showWarningMessage(
      `Claude: "${displayName(from)}" is out of usage and no other logged-in account has usage left.` +
      (Number.isFinite(soonest) ? ` The first one resets ${fmtTime(soonest)}.` : ''));
    return;
  }
  if (to !== cur) { await setAccountTracked(to); refresh(); }
  const { forced } = await stopProcesses(mine.map((p) => p.pid));
  const typed = forced ? 'not tried' : await typeContinue(info.sessionId);
  const head = `Claude: "${displayName(from)}" is out of usage (resets ${fmtTime(until)}). Switched to "${displayName(to)}" and restarted the chat. `;
  const b = await vscode.window.showInformationMessage(
    head + (typed === true
      ? 'Sent "continue" in the chat.'
      : `Send "continue" in the chat to carry on (not typed automatically: ${typed === 'not tried'
        ? 'the chat had to be ended forcibly; if it shows that the process exited, click Restart in the chat'
        : typed}).`),
    'Turn off auto-switch');
  if (b) await setAutoSwitch(false);
}

// ---- Typing "continue" into the chat ----
// Claude Code offers no command that sends a message into an open chat, so this brings the
// chat forward, focuses its input box and types the keys with SendInput (Windows only; in a
// remote window the extension runs on the remote host and cannot reach the keyboard).
// Unicode key events are used so an IME (e.g. Chinese input) cannot compose the letters.
// Before typing and again before Enter, the foreground window must belong to this VS Code
// (the main Code.exe = parent of this extension host) and this window must have focus.
const TYPE_PS = [
  'param([int]$Main, [string]$Text)',
  'Add-Type -TypeDefinition @"',
  'using System; using System.Runtime.InteropServices; using System.Collections.Generic;',
  'public static class AsbKeys {',
  '  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }',
  '  [StructLayout(LayoutKind.Explicit, Size = 40)] public struct IN { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KI ki; }',
  '  [DllImport("user32.dll")] static extern uint SendInput(uint n, IN[] i, int cb);',
  '  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();',
  '  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);',
  '  public static uint FgPid() { uint p; GetWindowThreadProcessId(GetForegroundWindow(), out p); return p; }',
  '  static IN Key(ushort vk, ushort scan, uint flags) { IN x = new IN(); x.type = 1; x.ki.vk = vk; x.ki.scan = scan; x.ki.flags = flags; return x; }',
  '  static uint Send(List<IN> l) { return SendInput((uint)l.Count, l.ToArray(), Marshal.SizeOf(typeof(IN))); }',
  '  public static uint Text(string s) { List<IN> l = new List<IN>(); foreach (char c in s) { l.Add(Key(0, c, 4)); l.Add(Key(0, c, 6)); } return Send(l); }',
  '  public static uint Enter() { return Send(new List<IN> { Key(0x0D, 0, 0), Key(0x0D, 0, 2) }); }',
  '}',
  '"@',
  'if ([AsbKeys]::FgPid() -ne $Main) { exit 5 }',
  'if ([AsbKeys]::Text($Text) -eq 0) { exit 7 }',
  'Start-Sleep -Milliseconds 200',
  'if ([AsbKeys]::FgPid() -ne $Main) { exit 6 }',
  'if ([AsbKeys]::Enter() -eq 0) { exit 7 }',
  'exit 0',
].join('\n');

function typeKeys(mainPid, text) {
  const r = cp.spawnSync(path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `& { ${TYPE_PS} } ${mainPid} '${text}'`],
    { windowsHide: true, timeout: 30000, encoding: 'utf8' });
  return r.error ? -1 : r.status;
}

// Returns true when typed, else the reason it was not.
async function typeContinue(sessionId) {
  if (!IS_WIN) return 'only supported on Windows';
  if (vscode.env.remoteName) return 'remote window';
  if (sessionId) {
    try { await vscode.commands.executeCommand('claude-vscode.primaryEditor.open', sessionId); } catch { /* still try focus */ }
  }
  await sleep(600);
  // Claude Code's focus command adds a selected editor range to the chat as an @-mention; avoid that.
  const ed = vscode.window.activeTextEditor;
  if (ed && !ed.selection.isEmpty) return 'text is selected in the editor';
  await vscode.commands.executeCommand('claude-vscode.focus');
  await sleep(800);
  if (!vscode.window.state.focused) return 'VS Code was not the active window';
  const s = typeKeys(process.ppid, 'continue');
  if (s === 0) return true;
  return s === 5 || s === 6 ? 'another window had focus' : `typing failed (code ${s})`;
}

async function setAutoSwitch(on) {
  await vscode.workspace.getConfiguration('claudeAccountSwitch').update(AUTO_KEY, on, vscode.ConfigurationTarget.Global);
  vscode.window.showInformationMessage(on
    ? 'Claude: auto-switch is on. When an account runs out of usage, the chat switches to the next logged-in account and continues.'
    : 'Claude: auto-switch is off.');
}

async function addAccount(refresh) {
  const input = await vscode.window.showInputBox({
    title: 'Add Claude account',
    prompt: 'Name for the account. You can rename it later.',
    placeHolder: 'e.g. Work',
    validateInput: (v) => nameProblem(v.trim()),
  });
  if (!input || nameProblem(input.trim())) return;
  const name = input.trim();
  const acc = idFor(name);
  try {
    createAccountDir(acc);
  } catch (err) {
    vscode.window.showErrorMessage(`Account Switch Button for Claude Code: could not create ${dirFor(acc)}: ${err.message}`);
    return;
  }
  await saveName(acc, name);
  await setAccountTracked(acc);
  refresh();
  login(acc);
}

// Rename = change the display name only; the folder stays where it is.
async function renameAccount(acc, refresh) {
  const accounts = listAccounts();
  if (!acc) {
    const pick = await vscode.window.showQuickPick(
      accounts.map((a) => ({ label: displayName(a), description: label(a), acc: a })),
      { placeHolder: 'Rename which Claude account?' });
    if (!pick) return;
    acc = pick.acc;
  }
  if (!accounts.includes(acc)) return;
  const input = await vscode.window.showInputBox({
    title: `Rename Claude account "${displayName(acc)}"`,
    prompt: `New name. Its folder stays ${label(acc)}. Leave empty to go back to "${acc}".`,
    value: displayName(acc),
    validateInput: (v) => nameProblem(v.trim() || acc, acc),
  });
  if (input === undefined) return;
  const name = input.trim() || acc;
  if (nameProblem(name, acc)) return;
  await saveName(acc, name);
  refresh();
}

// ---- Usage per account ----
// Claude Code caches each account's claude.ai usage (the numbers its own usage view shows) in
// that account's .claude.json as "cachedUsageUtilization": { fetchedAtMs, utilization: {
// limits: [{ kind, percent, resets_at, scope }], five_hour, seven_day } }. It is refreshed by
// Claude Code while that account is in use; nothing here talks to the network or reads logins.
// personal (no CLAUDE_CONFIG_DIR) keeps .claude.json in the home folder itself.
const configFileFor = (acc) => (acc === 'personal' ? path.join(HOME, '.claude.json') : path.join(dirFor(acc), '.claude.json'));
const usageCache = new Map(); // file -> { mtimeMs, value }

// Returns { fetchedAt, rows: [{ label, percent, resetsAt }] } or null. Exported for tests.
function readUsage(acc) {
  const file = configFileFor(acc);
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const hit = usageCache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.value;
  let value = null;
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8')).cachedUsageUtilization;
    const u = c && c.utilization;
    if (u) {
      const rows = [];
      const names = { session: 'Session (5 h)', weekly_all: 'Weekly' };
      if (Array.isArray(u.limits) && u.limits.length) {
        for (const l of u.limits) {
          if (!l || typeof l.percent !== 'number') continue;
          const model = l.scope && l.scope.model && l.scope.model.display_name;
          rows.push({ label: names[l.kind] || (model ? `Weekly · ${model}` : String(l.kind || 'Limit').replace(/_/g, ' ')), percent: l.percent, resetsAt: Date.parse(l.resets_at) || undefined });
        }
      } else {
        for (const [k, n] of [['five_hour', 'Session (5 h)'], ['seven_day', 'Weekly']]) {
          if (u[k] && typeof u[k].utilization === 'number') rows.push({ label: n, percent: u[k].utilization, resetsAt: Date.parse(u[k].resets_at) || undefined });
        }
      }
      if (rows.length) value = { fetchedAt: Number(c.fetchedAtMs) || st.mtimeMs, rows };
    }
  } catch { /* unreadable or being written: show no usage */ }
  usageCache.set(file, { mtimeMs: st.mtimeMs, value });
  return value;
}

const HOVER_COMMANDS = ['claudeAccountSwitch.switchTo', 'claudeAccountSwitch.loginTo', 'claudeAccountSwitch.rename', 'claudeAccountSwitch.restartChat',
  'claudeAccountSwitch.toggleAutoSwitch', 'claudeAccountSwitch.add', 'claudeAccountSwitch.delete', 'claudeAccountSwitch.login',
  'workbench.action.openSettings'];
const BAR = 12;
function bar(percent) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const n = Math.round((p / 100) * BAR);
  return '█'.repeat(n) + '░'.repeat(BAR - n);
}
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
const cmdLink = (text, command, args) =>
  `[${text}](command:${command}${args ? '?' + encodeURIComponent(JSON.stringify(args)) : ''} "${text.replace(/\$\([^)]*\)\s*/g, '')}")`;
const esc = (s) => String(s).replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');

function buildHover() {
  const cur = currentAccount();
  const lim = limits();
  const auto = autoSwitchOn();
  const accounts = listAccounts();
  const md = new vscode.MarkdownString('', true);
  md.isTrusted = { enabledCommands: HOVER_COMMANDS };
  md.supportHtml = true;
  const out = [];
  out.push(`**Claude accounts** &nbsp; ${cmdLink('$(gear)', 'workbench.action.openSettings', ['claudeAccountSwitch'])}`);
  out.push('');
  if (cur === 'other') out.push('$(warning) CLAUDE_CONFIG_DIR points to a folder this extension does not manage.\n');
  for (const a of accounts) {
    const isCur = a === cur;
    const state = !loggedIn(a) ? ' · $(circle-slash) not logged in' : lim[a] ? ` · $(error) out of usage until ${esc(fmtTime(lim[a]))}` : '';
    const action = isCur ? '$(check) in use' : cmdLink('$(arrow-swap) Switch', 'claudeAccountSwitch.switchTo', [a]);
    const rename = cmdLink('$(edit)', 'claudeAccountSwitch.rename', [a]).replace(/"\)$/, 'Rename")');
    out.push('---');
    out.push(`${isCur ? '$(account)' : '$(person)'} **${esc(displayName(a))}** ${rename}${state} &nbsp;&nbsp; ${action}`);
    out.push('');
    const u = loggedIn(a) ? readUsage(a) : null;
    if (u) {
      out.push('| | | | |', '|:--|:--|--:|:--|');
      for (const r of u.rows) {
        const reset = r.resetsAt && r.resetsAt <= Date.now();
        const p = reset ? 0 : r.percent;
        out.push(`| ${esc(r.label)} | \`${bar(p)}\` | ${Math.round(p)}% | ${r.resetsAt ? (reset ? 'reset since update' : 'resets ' + esc(fmtTime(r.resetsAt))) : ''} |`);
      }
      out.push('');
      out.push(`<sub>Updated ${ago(u.fetchedAt)}${isCur ? '' : ', when this account was last used'}</sub>`);
    } else if (loggedIn(a)) {
      out.push('<sub>No usage data yet: it appears after this account is used in a Claude chat.</sub>');
    } else {
      out.push(cmdLink('$(sign-in) Log in', 'claudeAccountSwitch.loginTo', [a]));
    }
    out.push('');
  }
  out.push('---');
  const actions = [
    cmdLink('$(debug-restart) Restart chats', 'claudeAccountSwitch.restartChat'),
    cmdLink(auto ? '$(pass-filled) Auto-switch: on' : '$(circle-large-outline) Auto-switch: off', 'claudeAccountSwitch.toggleAutoSwitch'),
    cmdLink('$(add) Add account', 'claudeAccountSwitch.add'),
  ];
  if (accounts.length > 1) actions.push(cmdLink('$(trash) Delete account', 'claudeAccountSwitch.delete'));
  if (cur !== 'other') actions.push(cmdLink('$(sign-in) Log in again', 'claudeAccountSwitch.login'));
  out.push(actions.join(' &nbsp;·&nbsp; '));
  md.appendMarkdown(out.join('\n'));
  return md;
}

// The built-in codicon $(claude) exists in VS Code 1.144 and later.
function claudeIcon() {
  const [maj, min] = vscode.version.split('.').map(Number);
  return maj > 1 || (maj === 1 && min >= 144) ? '$(claude)' : '$(account)';
}

async function switchTo(acc, refresh) {
  if (acc === currentAccount() || !listAccounts().includes(acc)) return;
  if (limits()[acc]) clearLimited(acc); // chosen by hand: try it again
  await setAccountTracked(acc);
  refresh();
  if (!loggedIn(acc)) {
    const b = await vscode.window.showWarningMessage(`Claude: switched to "${displayName(acc)}", which is not logged in yet.`, 'Log in now');
    if (b) login(acc);
    return;
  }
  await offerRestart(acc, true);
}

function activate(context) {
  stateDir = context.globalStorageUri.fsPath;
  pruneClaims();
  const item = vscode.window.createStatusBarItem('claudeAccountSwitch.button', vscode.StatusBarAlignment.Right, 100);
  item.name = 'Claude Account Switch';
  item.command = 'claudeAccountSwitch.pick';

  const refresh = () => {
    const acc = currentAccount();
    const warn = acc !== 'other' && !loggedIn(acc);
    item.text = `${claudeIcon()} ${displayName(acc)}${warn ? ' (not logged in)' : ''}${autoSwitchOn() ? ' $(sync)' : ''}`;
    item.tooltip = buildHover();
    item.backgroundColor = acc === 'personal' ? undefined : new vscode.ThemeColor('statusBarItem.warningBackground');
    item.show();
  };
  // Usage numbers change while chats run; keep the hover current.
  const timer = setInterval(refresh, 60000);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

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
    // Used by the hover's buttons.
    vscode.commands.registerCommand('claudeAccountSwitch.switchTo', (acc) => switchTo(String(acc), refresh)),
    vscode.commands.registerCommand('claudeAccountSwitch.rename', (acc) => renameAccount(typeof acc === 'string' ? acc : undefined, refresh)),
    vscode.commands.registerCommand('claudeAccountSwitch.loginTo', (acc) => { if (listAccounts().includes(String(acc))) login(String(acc)); }),
    vscode.commands.registerCommand('claudeAccountSwitch.restartChat', () => offerRestart(currentAccount(), false)),
    vscode.commands.registerCommand('claudeAccountSwitch.toggleAutoSwitch', () => setAutoSwitch(!autoSwitchOn())),
    vscode.commands.registerCommand('claudeAccountSwitch.pick', async () => {
      const cur = currentAccount();
      const accounts = listAccounts();
      const lim = limits();
      const picks = [{ label: 'Switch to', kind: vscode.QuickPickItemKind.Separator }];
      for (const a of accounts) {
        picks.push({
          label: (a === cur ? '$(check) ' : '$(blank) ') + displayName(a),
          description: label(a) + (loggedIn(a) ? '' : '  (not logged in)') +
            (lim[a] ? `  (out of usage until ${fmtTime(lim[a])})` : ''),
          value: { op: 'switch', acc: a },
        });
      }
      picks.push({ label: 'Accounts', kind: vscode.QuickPickItemKind.Separator });
      picks.push({ label: '$(debug-restart) Restart Claude chats on this account...', description: 'ends only the chat processes', value: { op: 'restart' } });
      picks.push({
        label: (autoSwitchOn() ? '$(pass-filled) ' : '$(circle-large-outline) ') + 'Auto-switch when out of usage',
        description: autoSwitchOn() ? 'on, click to turn off' : 'off, click to turn on',
        value: { op: 'auto' },
      });
      picks.push({ label: '$(add) Add a new account...', value: { op: 'add' } });
      picks.push({ label: '$(edit) Rename an account...', value: { op: 'rename' } });
      if (accounts.length > 1) picks.push({ label: '$(trash) Delete an account...', value: { op: 'delete' } });
      const choice = await vscode.window.showQuickPick(picks, { placeHolder: `Claude account for new sessions (now: ${displayName(cur)})` });
      if (!choice || !choice.value) return;
      const { op, acc } = choice.value;
      if (op === 'add') return addAccount(refresh);
      if (op === 'delete') return deleteAccount(refresh);
      if (op === 'rename') return renameAccount(undefined, refresh);
      if (op === 'restart') return offerRestart(cur, false);
      if (op === 'auto') return setAutoSwitch(!autoSwitchOn());
      return switchTo(acc, refresh);
    }),
    watchTranscripts((info) => onLimitHit(info, refresh)),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(`${SECTION}.${KEY}`) || e.affectsConfiguration('claudeAccountSwitch')) refresh();
    }),
    vscode.window.onDidCloseTerminal(() => refresh()),
    vscode.window.onDidChangeWindowState((s) => { if (s.focused) refresh(); })
  );
  refresh();
}

function deactivate() {}
module.exports = { activate, deactivate, _test: { stopProcesses, ctrlCStatus, limitInfo, handleLimit, watchTranscripts, typeKeys, readUsage, buildHover, idFor, nameProblem, displayName } };
