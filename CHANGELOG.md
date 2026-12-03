# Changelog

## 1.5.0

- Rename any account, including the default `personal` one: the pencil next to it in the hover,
  **Rename an account...** in the menu, or `Claude: Rename Account`. Only the shown name changes;
  the account's folder stays where it is. Names are kept in the setting `claudeAccountSwitch.accountNames`.
- New accounts can have any name (spaces, accents, other scripts). Their folder is named after the
  ASCII letters and digits in the name, or `.claude-account` if there are none.

## 1.4.0

- Hovering the status-bar button shows every account with usage bars (5-hour session and weekly
  limits, with reset times) and buttons: Switch / Log in per account, Restart chats, Auto-switch
  on/off, Add account, Delete account, Log in again.
- The button shows the Claude icon (VS Code 1.144 and later) and the account name.

## 1.3.0

- Auto-switch now continues the chat by itself on Windows: after switching, it types `continue` into
  that chat and presses Enter, only while this VS Code window is the active window.

## 1.2.0

- Optional auto-switch (off by default): when a chat stops because the account reached its claude.ai
  usage limit, switch to the next logged-in account with usage left and restart that chat on it.
  Turn it on or off from the button's menu or with `Claude: Toggle Auto-Switch When Out of Usage`.
- The menu and the button's tooltip show which accounts are out of usage and until when.

## 1.1.0

- Linux (x64) support, including Remote-SSH windows connected to a Linux host.
- Account folders are shown as `~/...` on Linux, and paths are compared case-sensitively there.
- `install.sh` builds and installs the extension on Linux.

## 1.0.0

First Marketplace release.

- Status-bar button `Claude: <account>` to switch the Claude Code extension between accounts.
- Add and delete accounts from the button's menu.
- Restart the open Claude chats on the newly selected account without reloading the window.
- Terminal login that saves to the selected account only.
