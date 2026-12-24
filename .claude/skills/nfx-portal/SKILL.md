---
name: nfx-portal
description: Working guide for the NFX | VIP 2.0 member and admin portal in this repo (Google Apps Script, Sheets, Drive). Use for any change, bug, test, design, review or deploy involving login codes, lots, rewards, claims, approvals, journal, consistency graph, leaderboard, imports, the admin panel, or files in src/, preview/ and tests/.
---

# NFX | VIP 2.0 portal

Load `nfx-engineering` too if it is installed. Read only the part you need: `docs/PROJECT_MEMORY.md` for structure and the Sheet schema, `DESIGN/DESIGN.md` before UI work, `docs/SETUP.md` for operations.

## Where things live
- `Auth.js` login and sessions, `Points.js` lots maths and reward states, `Member.js` member API, `Admin.js` admin API, `Import.js` CSV files, `Notify.js` emails and Telegram, `Db.js` Sheet access and locks.
- `Styles.html` tokens, `Core.html` shared UI helpers, `Chart.html` graphs, `MemberViews.html`, `AdminViews.html`.
- Keep `src/` flat. Every file shares one global scope, so check a new top-level name is unused.

## Rules that must hold
- Rewards are lots in one calendar month, IST. Lots restart at 0 on the 1st. A reward reached last month can be claimed until the 7th.
- Server functions the browser must not call end in `_`. Every public one checks the session first, except the login calls.
- Admin rights come only from an admin login and are checked again on every call.
- Writes go through `withLock_`. Use `textContent`, never `innerHTML`.
- Apps Script drops null values on the way to the browser, so a field may be undefined.
- Claim proofs stay private and open only through the admin API.
- Look: Burgundy Ivory light theme, the light NFX VIP 2.0 logo, raised buttons, readable chart text (at least 4.5:1).

## Check a change
```powershell
node --test tests/rules.test.js tests/stress.test.js
python preview/build.py
```
Open `preview/out/index.html` (`?role=admin`, `?role=pending`, `?setup=1`, `?empty=1`, `?stress=1`) at 360px and desktop. When an API changes, change `preview/mock.js` with it.

The preview uses a fake server, so it proves the screens, not the backend. For a claim change, test the backend too: claim, approve, member sees Approved, mark given, member sees Received; then decline with a note and claim again.

## Going live
Only when the owner says so.
1. `clasp pull` into a scratch folder, never into `src/`, and compare it with the repo.
2. `clasp push`, then `clasp deploy -i <DEPLOYMENT_ID>` with the same ID so the member link stays the same.
3. Log in as a member and as an admin, and confirm the code email arrives. Each test email uses the daily quota.

The GitHub repo is public. Never commit `.clasp.json`, script, sheet or deployment IDs, tokens, real emails or member data.
