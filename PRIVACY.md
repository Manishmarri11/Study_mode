# Focus Window privacy policy

_Draft, last updated November 2026._

**Short version: Focus Window collects nothing. Everything it stores stays in your browser.**

## What the extension stores, and where

| Data                                                                                                 | Where it is stored                           | Why                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your settings (timer lengths, sounds, blocked and allowed sites, theme)                              | `chrome.storage.sync` in your Chrome profile | So your preferences apply when you start a session. If you use Chrome Sync, Chrome syncs these between your own devices, under Google's Chrome Sync terms. |
| The current session (task name, timer state, which tabs are in the focus window)                     | `chrome.storage.local` on this device        | So a session survives Chrome restarting the extension in the background. Removed when the session ends.                                                    |
| Session history (date, task name, minutes focused, times you left the window, how the session ended) | `chrome.storage.local` on this device        | To show your history and summary. You can delete it at any time with **Settings > History > Clear history**.                                               |

## What the extension does not do

- It has no server, no account, and no backend of any kind.
- It sends no analytics, telemetry, crash reports or advertising data.
- It makes no network requests of its own.
- It does not read, record or transmit the content of the pages you visit.
- It does not track your browsing history. It only checks where a tab in the focus window is navigating, to decide whether to block it, and keeps no record of it.
- It does not load or run remote code.
- It does not sell or share data, because it has none to share.

## Permissions

The extension asks for the smallest set of permissions it needs. Some are optional and are only requested when you turn on the feature that needs them. Each one is explained in [store/permissions.md](store/permissions.md).

## Deleting your data

- **History:** Settings > History > Clear history.
- **Settings:** Settings > Your data > Reset to defaults.
- **Everything:** remove the extension. Chrome deletes all of its stored data.

## Contact

Questions about this policy can be raised as an issue on the project's GitHub repository.
