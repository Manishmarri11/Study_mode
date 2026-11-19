# Chrome Web Store listing (draft)

## Name

Focus Window

## Summary (max 132 characters)

Study in a dedicated window with a Pomodoro timer and site blocking. The rest of your browser stays untouched. Nothing leaves it.

## Category

Productivity / Education

## Description

Focus Window gives every study session its own browser window.

Click Start and a new window opens with your timer pinned as the first tab. Inside that
window, distracting sites are blocked and a calm theme keeps the page quiet. Your other
windows are left exactly as they were, so nothing is blocked when you're not studying.

**One click to start.** No account and no setup. Pick a length (Pomodoro, a custom number of
minutes, or "until I finish"), optionally type what you're working on, and press Start.

**A timer that respects you.**

- Pomodoro (25/5) or Deep work (50/10), with long breaks every few rounds
- Pause, skip, or add five minutes
- When time is up, choose: take a break, keep going, or finish
- A "Task finished" button that ends the session at any moment
- Optional sound, desktop notification and warning before the end

**Blocking that stays in its lane.**

- Block a list of sites, or allow only a list of sites
- Blocking applies only to the focus window, never to the rest of Chrome
- Soft mode: "continue anyway" after a short pause, for when you really need that page
- Hard mode: no way through until the session ends
- Honest about it: this adds friction, it is not an unbreakable lock

**Notice when you drift.** Leaving the focus window can pause the timer, and your summary
shows how often you stepped away.

**See your progress.** A summary at the end of each session, and a simple history with
today's time, your week and your streak.

**Private by design.** No servers, no accounts, no analytics, no ads. Settings and history
stay in your browser. You can export, import or delete them at any time.

## Screenshots (1280×800)

1. `screenshots/1-focus-session.png`: the focus window with timer and task
2. `screenshots/2-block-page.png`: a blocked site, soft mode
3. `screenshots/3-break-dark.png`: a break, with the Forest theme in dark mode
4. `screenshots/4-settings.png`: settings
5. `screenshots/5-history.png`: session history

Regenerate with `SCREENSHOTS=1 npx playwright test screenshots`.

## Privacy

- Privacy policy: `PRIVACY.md` (host it at a public URL before submitting)
- Permission justifications: `store/permissions.md`

## Before submitting

- [ ] Host `PRIVACY.md` at a public URL and add it to the listing
- [ ] Replace the placeholder name and icon if desired
- [ ] Add a 440×280 promo tile (optional)
- [ ] Run `npm run zip` and upload `.output/focus-window-<version>-chrome.zip`
