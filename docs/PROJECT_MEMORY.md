# NFX | VIP 2.0 — Project Brain & Memory

Complete handoff and architecture reference for the **NFX | VIP 2.0** member & admin portal. Any developer or AI agent reading this file has full context to maintain, deploy, or harden the project.

---

## 1. Product & Scope
Private member portal for the **NFX | VIP 2.0** trading group. Members log in with email + MT5 ID, build trading discipline (daily journal, plan adherence, lessons, live session attendance, weekly reviews), view their progress in **Lots**, and claim monthly milestone rewards with optional closed-positions / dashboard proof screenshots for admin approval.

- **Roles**:
  - `member`: log in, view dashboard/chart/consistency grid, journal, weekly review, lessons, live session attendance, claim rewards (with proof upload), anonymized leaderboard, announcements, profile.
  - `admin`: overview, member CRUD/block, CSV member import, lots CSV upload, daily MT5 verification CSV upload, content (announcements/bonuses/lessons/sessions + Drive images), rules/milestones, claim approve/decline/fulfill, activity revoke/manual add, audit log.
  - `pending`: unverified or blocked visitors see only the locked screen (`https://t.me/NitishFxEliteXBot`, **Check again**, **Change details**, **Log out**).
- **Out of scope**: broker promotions, affiliate/referral links, trade signals, profit/return claims, MT5 passwords, payments.

---

## 2. Live Infrastructure (Google Workspace Only)
- **Apps Script Project**: `https://script.google.com/d/<SCRIPT_ID>/edit`
- **Web App Deployment ID**: `<DEPLOYMENT_ID>` (latest verified: `@19`)
- **Live `/exec` URL**: `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`
- **Manifest (`src/appsscript.json`)**: `timeZone: "Asia/Kolkata"`, `runtimeVersion: "V8"`, `executeAs: "USER_DEPLOYING"`, `access: "ANYONE_ANONYMOUS"`.
- **Deploy / Update Commands** (requires `@google/clasp` logged in as the Workspace owner):
  ```powershell
  clasp push --force
  clasp deploy -i <DEPLOYMENT_ID> -d "Release description"
  ```
- **Script Properties** (stored in Apps Script Project Settings, never in code):
  - `SHEET_ID`, `DRIVE_FOLDER_ID` (created by `setupProject`)
  - `ADMIN_EMAILS` (comma-separated admin emails)
  - `SUPPORT_CONTACT` (`https://t.me/NitishFxEliteXBot`)
  - `OTP_PEPPER`, `WEBHOOK_SECRET` (auto-generated UUID pairs)
  - `BREVO_API_KEY`, `MAIL_FROM` (optional; Gmail sends login codes and claim emails; when both are set, Brevo is the backup if Gmail refuses)
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (optional claim alerts)

---

## 3. Repository Structure
```text
d:\NITISH FX SIR\REWARD\
├── AGENTS.md                 # Which skills to load + Ponytail rules
├── .claude/skills/nfx-portal # Working guide for AI agents on this repo
├── README.md                 # Repo overview
├── DESIGN/                   # Design references for the UI
├── docs/
│   ├── PROJECT_MEMORY.md     # This file (full project context)
│   └── SETUP.md              # Owner operations guide (Hinglish)
├── assets/logo.png           # Source NFX | VIP 2.0 logo
├── src/                      # Pushed to Apps Script via clasp
│   ├── appsscript.json
│   ├── Code.js               # doGet, include_, doPost (CRM lots webhook)
│   ├── Setup.js              # setupProject (owner-only initializer)
│   ├── Db.js                 # 12-tab Sheet wrapper, LockService, formula escaping, IST helpers
│   ├── Auth.js               # OTP, 48h member / 12h admin sessions, role & status guards
│   ├── Notify.js             # OTP/claim emails (Gmail, with Brevo as backup if set), failure logging, optional Telegram Bot alerts
│   ├── Points.js             # Lots totals, month math, milestones, levels
│   ├── Member.js             # Member API + 84-day consistency grid + Drive proof upload
│   ├── Admin.js              # Admin API + AuditLog + Drive image upload
│   ├── Import.js             # CSV parser, 30k-character chunked CacheService preview/apply for members, lots, verification
│   ├── Index.html            # Shell, login, locked, native confirm & claim dialogs
│   ├── Styles.html           # Burgundy Ivory light theme (see DESIGN/DESIGN.md)
│   ├── Core.html             # google.script.run wrapper, localStorage + window.name session, auth UI
│   ├── Chart.html            # Month chart (deadline, pace line, reward levels) + 12-week consistency calendar
│   ├── MemberViews.html      # 7 member screens (Lots terminology, anonymized leaderboard)
│   ├── AdminViews.html       # 10 admin screens (sticky tables, Approve/Decline claim flow)
│   └── Logo.html             # Embedded light logo (base64 PNG)
├── preview/
│   ├── build.py              # Compiles src/*.html + mock.js into preview/out/index.html
│   └── mock.js               # Fake google.script.run + ?stress=1 (500 members) + ?role=admin
└── tests/
    ├── rules.test.js         # 27 unit tests (node --test with VM + GAS mocks)
    ├── stress.test.js        # 5,000-row CSV import & verification vs 100KB CacheService limit
    └── ui_check.py           # Playwright script (360/768/1440px)
```

---

## 4. Google Sheets Database Schema (`Db.js`)
All timestamps are IST ISO 8601 (`Asia/Kolkata`). Text cells are formatted as `@` and prefixed with `'` if starting with `=`, `+`, `-`, `@` to prevent formula injection.

- **Members**: `member_id, email, mt5_id, name, telegram_username, status, leaderboard_opt_in, verified, verified_at, created_at, updated_at, phone, broker`
- **Sessions**: `token_hash, member_id, role, email, mt5_id, expires_at, created_at`
- **Journal**: `id, member_id, local_date, traded, setup_or_reason, risk_percent, followed_plan, learned, created_at`
- **Reviews**: `id, member_id, week_key, went_well, to_improve, created_at`
- **Activity**: `id, member_id, type, ref_id, points, local_date, month_key, created_at, revoked_at, revoked_by, revoke_reason`
- **Content**: `id, kind, title, body, link, image_id, starts_at, ends_at, code_hash, published, pinned, created_at, updated_at`
- **Milestones**: `id, points_required, title, description, active, sort`
- **Levels**: `name, lifetime_points`
- **Claims**: `id, member_id, month_key, milestone_id, title_snapshot, status, admin_note, created_at, updated_at, proof_image_id`
- **Lots**: `id, mt5_id, trade_date, month_key, lots, source, updated_at` (one row per MT5 ID per day; re-upload replaces it)
- **VerificationUploads**: `id, uploaded_at, actor_email, row_count, newly_verified, removed`
- **AuditLog**: `at, actor_email, action, target_id, details_json`

---

## 5. Key Design & Feature Decisions
- **Theme**: Burgundy Ivory light theme, Cormorant Garamond + Inter, raised buttons, pressed inputs. Rules in `DESIGN/DESIGN.md`.
- **Customer Dashboard**:
  - **Two-panel SVG Month Chart**: cumulative `lots` line + milestone levels above, daily bars below, crosshair + tap/hover tooltip, **Show as table** toggle.
  - **12-Week Consistency Grid**: GitHub-contributions-style Mon–Sun square grid (`Traded`, `No trade`, `No entry`) with streak & monthly % stats.
  - **Leaderboard**: Anonymized as `NFX VIP Member <rank>`, MT5 ID masked to last 2 digits (`••••••11`), ranked by `Lots`.
  - **Rewards run on lots**: monthly totals come from the `Lots` tab (CSV upload or CRM webhook) plus non-revoked `manual` rows in `Activity`. Journals, lessons and sessions add no lots.
  - **Reward Claims**: Claim modal supports optional proof image upload (`JPG/PNG/WebP <= 2 MB` saved to Drive, private; admins open it through `adminGetClaimProof`). A declined claim can be sent again. Admin **Approve** uses a confirmation dialog (no reason required); **Decline** requires a decline reason.
- **Security Rules**:
  - All private GAS helpers end in `_`.
  - Every public API except `requestOtp`, `verifyOtp` validates session token first.
  - Every member call re-verifies `status === 'active'` and `verified === true`.
  - An `ADMIN_EMAILS` address with a blank MT5 ID starts an admin login (8-digit code, 12h session, logged in AuditLog); there is no admin button. Admin sessions re-check `ADMIN_EMAILS` on every call.
  - `setupProject` is owner-only. Frontend uses `textContent` only (zero `innerHTML`).
  - Large CSV previews (>100 KB) use 30,000-character `CacheService` chunks (`Import.js`).

---

## 6. Pre-Launch Checklist
1. **Compare with live first**: `clasp pull` into a scratch folder (not into `src/`) and diff before any `clasp push`.
2. **Remove test data** from `NFX | VIP 2.0 Database`: temporary rows in `Members`, `Sessions`, `Journal`, `Reviews`, and `Activity`.
3. **Reward names**: replace the `Reward A/B/C` placeholders in Admin **Rules**.
4. **Domain DNS (`nitishfx.com`)**: Ensure SPF, DKIM, and DMARC are configured in Google Workspace Admin so external OTP emails land in Primary.

---

## 7. Local Development & Tests
- **Run all unit + 5,000-row stress tests**:
  ```powershell
  node --test tests/rules.test.js tests/stress.test.js
  ```
- **Build local preview** (`preview/out/index.html`, supports `?stress=1` and `?role=admin`):
  ```powershell
  python preview/build.py
  ```
