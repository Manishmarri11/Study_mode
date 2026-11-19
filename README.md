# Focus Window

A Chrome extension (Manifest V3) for focused study sessions. Each session opens in a
dedicated window with a timer pinned as the first tab, and distracting sites are blocked
inside that window only. The rest of the browser is never touched. There is no backend, no
account and no analytics.

![Focus session](store/screenshots/1-focus-session.png)

## Features

- One-click start from the toolbar popup, with optional task name and length
- Timer modes: Pomodoro or Deep work cycle, custom length, or "until I finish"; short and
  long breaks, pause, skip, extend, auto-start
- Site blocking scoped to the session window: blocklist or allowlist, soft or hard
- Alarm sound (offscreen audio), optional notifications, warning before the end, badge
  countdown
- Optional pause when you leave the focus window, with time away counted
- Session summary and local history (today, last 7 days, streak)
- Themes (Calm, Forest, Dusk, Paper) in light and dark, text size, minimal timer
- Settings with Basic and Advanced views, presets, export, import and reset
- Recovers from service worker restarts and browser restarts

## Development

```sh
npm install
npm run dev        # Chrome with the extension loaded; reloads on save
npm run build      # production build -> .output/chrome-mv3
npm run zip        # store zip -> .output/*.zip
```

To load a build by hand: open `chrome://extensions`, turn on Developer mode, click **Load
unpacked**, and choose `.output/chrome-mv3`.

### Checks

```sh
npm run lint       # ESLint + Prettier
npm run typecheck
npm test           # Vitest unit tests
npm run test:e2e   # Playwright: builds a test-only variant, then runs the browser tests
```

- `npm run test:e2e` builds a **test-only** variant into `.output-e2e`, with site access
  pre-granted, because Playwright can't click Chrome's permission prompt. Store builds never
  include it.
- A local web server serves fake sites such as `blocked.example`.
- `HEADLESS=1` runs headless. Window-focus tests skip themselves there, because headless
  Chromium fires no focus events. CI runs headed under xvfb.
- Store screenshots: `SCREENSHOTS=1 npx playwright test screenshots`.
- Icons: `node scripts/make-icons.mjs`.

## Architecture

```
entrypoints/
  background.ts   service worker: registers listeners, delegates to lib/controller
  popup/          start form, per-session overrides, running view
  session/        pinned timer tab, end-of-phase choice, summary
  blocked/        block page (soft / hard)
  options/        settings (Basic / Advanced), data, history
  offscreen/      audio playback (alarm and ambient)
lib/
  schema.ts       types, defaults, validation, migration          (pure)
  session.ts      session engine: phase transitions, recovery     (pure)
  timer-math.ts   end-time based timer math                       (pure)
  blocking.ts     declarativeNetRequest rule building (pure) and applying
  focus.ts        debounced focus-loss tracking                   (pure)
  stats.ts        history statistics                              (pure)
  controller.ts   the only code that mutates session state, rules and alarms
  storage.ts      typed chrome.storage access
  messaging.ts    typed message protocol, with validation
  windows.ts, audio.ts, notifications.ts, sounds.ts
  providers/      task provider interface + local provider (recent tasks)
themes/           CSS variables per theme (light-dark())
```

Key rules:

- **UI pages never write session state.** They send typed messages, and the background
  validates them and applies pure transitions through one serial queue.
- **All state lives in `chrome.storage`.** The timer stores `endsAt`, and the UI computes the
  remaining time every second. Nothing counts ticks.

## Permissions

- **Required:** `storage`, `alarms`, `declarativeNetRequest`, `offscreen`.
- **Optional:** `notifications`, per-site host access, and `<all_urls>` (allow-only mode).
  Each is requested only when its feature is turned on.

See [store/permissions.md](store/permissions.md) and [PRIVACY.md](PRIVACY.md).

## Known limits

- Blocking adds friction; it is not enforcement. Any extension can be disabled.
- A blocked site opened in a **new tab** can reach the network before that tab's rule
  applies, because Chrome reports the tab only after its first navigation starts.
  - With site access, the tab is redirected to the block page right away.
  - Without it, the tab is reloaded once its rule exists.
- New windows opened from the focus window are not part of the session.
- Chrome only.
