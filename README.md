# NFX | VIP 2.0 Member Portal

Private member and admin portal for the NFX | VIP 2.0 trading discipline group, built on Google Apps Script, Google Sheets, Google Drive, and `MailApp`.

## Structure
- `src/` — Apps Script backend (`.js`) and `HtmlService` frontend (`.html`), pushed via `clasp`.
- `preview/` — Local preview builder and mock data (never pushed to Apps Script).
- `tests/` — Unit tests (`node --test`) and Playwright responsive checks.
- `assets/logo.png` — Embedded portal logo.

See `SETUP.md` (added in Phase 4) for deployment, Script Properties, and backup instructions.
