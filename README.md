# NFX | VIP 2.0 Member Portal

Private member and admin portal for the NFX | VIP 2.0 trading discipline group, built on Google Apps Script, Google Sheets, Google Drive, and `GmailApp`.

## Structure
- `src/` — Apps Script backend (`.js`) and `HtmlService` frontend (`.html`), pushed via `clasp`. Keep it flat: file names are the Apps Script file names.
- `docs/PROJECT_MEMORY.md` — architecture, database schema, and design decisions.
- `docs/SETUP.md` — owner guide: deployment, Script Properties, backup (Hinglish).
- `DESIGN/` — design references for the UI.
- `preview/` — local preview builder and mock data (never pushed to Apps Script).
- `tests/` — unit and stress tests (`node --test`) and Playwright responsive checks.
- `assets/logo.png` — source logo.

## Commands
```powershell
node --test tests/rules.test.js tests/stress.test.js
python preview/build.py     # then open preview/out/index.html (?role=admin, ?stress=1)
python tests/ui_check.py    # needs Playwright and a built preview
```
