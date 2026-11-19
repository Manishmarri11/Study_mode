# Permission justifications (Chrome Web Store)

Focus Window requests four permissions at install. Everything else is optional and requested
only when the user turns on the feature that needs it. It has no content scripts, makes no
network requests, and runs no remote code.

## Required

**storage**
Saves the user's settings (`chrome.storage.sync`), the state of the running study session,
and the local session history (`chrome.storage.local`). Manifest V3 service workers stop
when idle, so session state must live in storage for the timer and blocking to survive.

**alarms**
Wakes the service worker when a focus or break phase ends, for the optional "almost done"
warning, to refresh the toolbar countdown once a minute, and when a temporary "continue
anyway" unlock expires.

**declarativeNetRequest**
Blocks the sites the user chose while a study session runs. Rules are session rules limited
with `tabIds` to the tabs of the dedicated focus window only. The rest of the browser is never
affected. All rules are removed when the session ends.

**offscreen**
Plays the alarm sound when a phase ends. Manifest V3 service workers cannot play audio. The
offscreen document (reason `AUDIO_PLAYBACK`) is created on demand and closed as soon as the
sound finishes.

## Optional (requested at the moment of need)

**notifications**
Requested only when the user turns on "Desktop notification when time is up". Used for
"focus block done", "break is over", the optional warning before the end, and a gentle
"timer paused" notice when the user leaves the focus window.

**Host permissions for specific sites** (`*://*.<site>/*`)
Requested when the user adds a site to their block list, or clicks "Allow site access" on the
session page. Without them, blocking still works but shows Chrome's plain "blocked" error
page. With them, the extension can:

1. redirect a blocked site to its own friendly block page, showing the user's task and time
   left, and
2. catch a blocked site opened in a new tab (via `target=_blank` or `window.open`) before its
   blocking rule applies, using the URL reported by `tabs.onUpdated`.

The extension never reads page content.

**`<all_urls>`**
Requested only if the user switches to "Allow only the sites on my list" mode. In that mode
every site except the allowed ones is blocked inside the focus window, so the same friendly
redirect needs access to all sites. Never requested at install.

## Web-accessible resource

`blocked.html` is web-accessible because declarativeNetRequest can only redirect a web
navigation to an extension page listed in `web_accessible_resources`. The page refuses to
render inside frames, and only ever navigates to `http(s)` URLs.

## Single purpose

Help students focus by running timed study sessions in a dedicated browser window where
distracting sites are blocked.

## Data usage disclosures

- Collects no personally identifiable information, health, financial, authentication,
  personal communications, location, web history, user activity or website content data.
- Sells no data to third parties, and does not use or transfer data for purposes unrelated
  to the single purpose, or to determine creditworthiness.
