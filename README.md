# Account Switch Button for Claude Code

Switch the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code)
extension in VS Code between several Claude accounts, for example a personal and a work account,
from a button in the status bar.

> **Unofficial.** This extension is not made, endorsed or supported by Anthropic.

## Requirements

- Windows (x64) or Linux (x64). In a Remote-SSH window the extension runs on the remote Linux host.
- VS Code 1.94 or later with the Claude Code extension (`anthropic.claude-code`) installed.
  Tested with Claude Code 2.1.332.
- Claude Code running in its chat panel (side bar or editor tab), not in terminal mode
  (`claudeCode.useTerminal` set to `false`).

## How to use

The button at the right end of the status bar shows the Claude icon and the account in use, for
example **personal**.

**Hover over it** to see every account with its claude.ai usage, and buttons for everything:

- for each account: usage bars for the 5-hour session limit and the weekly limits, with their reset
  times, a **Switch** button (or **Log in** if it is not logged in yet) and a pencil to rename it;
- **Restart chats**, **Auto-switch: on/off**, **Add account**, **Delete account** and **Log in again**.

The usage numbers are the ones Claude Code itself last saved for that account, so they are only as
current as that account's last use (the hover shows how old they are). A window that has reset since
then shows 0%.

**Click it** to open the same options as a menu:

| Item | What it does |
|---|---|
| **personal**, **work**, ... | Switch to that account. New Claude Code chats use it. |
| **Restart Claude chats on this account...** | Make the chats that are already open use the selected account (see below). |
| **Auto-switch when out of usage** | Turn automatic switching on or off (see below). Off by default. |
| **Add a new account...** | Create an account and log in to it. |
| **Rename an account...** | Change the name shown for an account. |
| **Delete an account...** | Sign an account out and delete its folder. Not offered for the default account. |

The first account is the default one, which uses Claude Code's own `.claude` folder; it is called
`personal` until you rename it. The button is orange while any other account is selected.

### Adding an account

1. Click the button, then **Add a new account...**.
2. Enter a name, for example `Work`. Any name of up to 40 characters works.
3. A terminal opens with a Claude login for that account. Sign in with that account in the browser.

### Renaming an account

Click the pencil next to the account in the hover, or **Rename an account...** in the menu. Every
account can be renamed, the default one too. Only the shown name changes: the account keeps its
folder, its login and its chats. Leave the name empty to go back to the original one.

> Log in only through this terminal login. Signing in from the Claude Code chat's own sign-in
> screen always saves the login to the `personal` account, whichever account is selected.

### Switching an open chat

A chat that is already open keeps running on the account it started with. After you switch,
a notification offers:

- **Restart Claude chat**: ends only the Claude chat processes in this window. Your chat stays open
  on the same conversation; send your next message and it continues on the new account. Editors,
  terminals and other extensions are not touched.
- **New conversation**: starts a new chat on the new account.

Restarting stops any reply that is in progress. Run `/status` in the chat to check which account it uses.

### Switching automatically when an account runs out of usage

Turn on **Auto-switch when out of usage** in the menu (or the setting
`claudeAccountSwitch.autoSwitchOnLimit`). While it is on, the button shows a sync icon after the account name.

When a chat stops with a claude.ai usage limit message ("You've hit your ... limit"), the extension:

1. remembers that the account is out of usage until its reset time (shown in the menu and the button's tooltip);
2. switches to the next account that is logged in and has usage left;
3. restarts only that chat on the new account. Other chats keep running;
4. on Windows, brings that chat forward, types `continue` into its input box and presses Enter, so
   the conversation carries on by itself on the new account.

Claude Code has no way for another extension to send a message into a chat, so step 4 types real
keystrokes. To keep them from landing anywhere else, it only types while this VS Code window is the
active window, and checks that again before pressing Enter. It skips typing when text is selected in
an editor (Claude Code would add the selection to the message), in remote windows (Remote-SSH: the
extension runs on the remote machine) and on Linux. When it skips, the notification says why; send
`continue` yourself.

Because the keys are real, typing in VS Code at the very moment a limit is hit may mix your keys
with `continue`.

If no other account has usage left, nothing is switched and a notification says when the first one resets.
Short "temporarily overloaded" errors are not counted as running out of usage. Picking an account by
hand clears its out-of-usage mark.

> Check that your accounts' terms allow this, for example whether your employer lets you use a work
> account for other work.

## Commands

| Command | |
|---|---|
| `Claude: Switch Account` | Opens the button's menu. |
| `Claude: Add Account` | Same as **Add a new account...**. |
| `Claude: Rename Account` | Same as **Rename an account...**. |
| `Claude: Delete Account` | Same as **Delete an account...**. |
| `Claude: Restart Chats on Current Account` | Restarts the open chats on the selected account. |
| `Claude: Log In Again to Current Account` | Opens the terminal login for the selected account, for example when its login has expired. |
| `Claude: Toggle Auto-Switch When Out of Usage` | Turns automatic switching on or off. |

## How it works

- Each account has its own Claude config folder in your home folder (`%USERPROFILE%` on Windows):
  the default account is `.claude`, any other account is `.claude-<id>`, where `<id>` is made
  from the ASCII letters and digits of the name it was created with (`.claude-account` if none).
  The names you see are stored in the user setting `claudeAccountSwitch.accountNames`.
- Switching sets or removes `CLAUDE_CONFIG_DIR` in your user setting `claudeCode.environmentVariables`
  (stored in the remote machine's settings in a Remote-SSH window).
  Claude Code passes it to every new Claude process it starts. Other entries in that setting are kept.
- A new account folder links `ide`, `projects`, `skills` and `plugins` to the `personal` folder,
  so all accounts share conversation history, IDE integration, skills and plugins. `settings.json`
  is copied, so later changes to it are not shared.
- Deleting an account removes those links first and never deletes anything in the `personal` folder.
- Restarting a chat asks its Claude process to exit cleanly (Ctrl+Break on Windows, `SIGINT` on
  Linux); if it is still running after 5 seconds it is ended forcibly, and the chat may then show
  that the process exited or was terminated (click **Restart** in the chat).
- The hover's usage bars come from the usage Claude Code caches in each account's `.claude.json`
  (`.claude.json` in your home folder for `personal`). The extension reads only that entry.
- Auto-switch watches the chat transcripts in `.claude/projects` (shared by all accounts)
  for the usage-limit message Claude Code writes there. It reads nothing else and never reads login files.

The extension makes no network requests of its own and stores nothing outside the folders and the
settings described above, apart from its own small state files (out-of-usage times, last switch) in
VS Code's storage for this extension.

## Limitations

- The selected account applies to the whole of VS Code, not per workspace: Claude Code only reads
  `claudeCode.environmentVariables` from user settings.
- In a remote window the accounts live on the remote machine, so log in to them there.
- WSL and Dev Containers have not been tested.
- macOS is not supported.

## Uninstalling

Switch to `personal` first (or delete the `CLAUDE_CONFIG_DIR` entry from `claudeCode.environmentVariables`
in your user `settings.json`), then uninstall the extension. Account folders `.claude-<name>`
are left in place; delete them from the menu before uninstalling if you no longer need them.

## License

[MIT](LICENSE)
