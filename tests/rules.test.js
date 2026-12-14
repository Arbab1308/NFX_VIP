const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function createGasContext(options = {}) {
  const tables = {};
  const cache = new Map();
  const sentEmails = [];
  let uuidCounter = 0;
  let nowMs = options.nowMs || Date.parse('2026-12-13T10:00:00Z'); // 15:30 IST

  const props = new Map(Object.entries({
    SHEET_ID: 'mock-sheet',
    OTP_PEPPER: 'test-pepper-123',
    ADMIN_EMAILS: 'admin@nitishfx.com',
    SUPPORT_CONTACT: 'https://t.me/NitishFxEliteXBot'
  }));

  function makeSheet(name) {
    if (!tables[name]) tables[name] = [];
    const rows = tables[name];
    return {
      getLastRow: () => rows.length,
      getRange: (r, c, nr, nc) => ({
        setNumberFormat: () => {},
        getValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
        setValues: (vals) => {
          for (let i = 0; i < vals.length; i++) rows[r - 1 + i] = vals[i].slice();
        }
      }),
      clearContents: () => { rows.length = 0; },
      setFrozenRows: () => {}
    };
  }

  const ctx = {
    console,
    Date: class extends Date {
      constructor(...a) { super(a.length ? a[0] : nowMs); }
      static now() { return nowMs; }
    },
    setNowMs: (ms) => { nowMs = ms; },
    tables,
    sentEmails,
    props,
    Utilities: {
      getUuid: () => 'uuid-' + (++uuidCounter) + '-' + crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, text) => Array.from(crypto.createHash('sha256').update(String(text)).digest()),
      formatDate: (d, tz, fmt) => {
        const ms = (d instanceof Date ? d.getTime() : nowMs) + (tz === 'Asia/Kolkata' ? 19800000 : 0);
        const dt = new Date(ms);
        const pad = (n) => (n < 10 ? '0' + n : String(n));
        const y = dt.getUTCFullYear(), m = pad(dt.getUTCMonth() + 1), day = pad(dt.getUTCDate());
        const hh = pad(dt.getUTCHours()), mm = pad(dt.getUTCMinutes()), ss = pad(dt.getUTCSeconds());
        if (fmt === 'yyyy-MM-dd') return `${y}-${m}-${day}`;
        if (fmt === 'yyyy-MM') return `${y}-${m}`;
        if (fmt === 'MMMM yyyy') return dt.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        return `${y}-${m}-${day}T${hh}:${mm}:${ss}+05:30`;
      }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props.get(k) ?? null,
        setProperty: (k, v) => props.set(k, String(v))
      })
    },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (n) => makeSheet(n),
        insertSheet: (n) => makeSheet(n),
        getSheets: () => Object.keys(tables).map(makeSheet),
        deleteSheet: () => {}
      })
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          const item = cache.get(k);
          if (!item) return null;
          if (nowMs >= item.exp) { cache.delete(k); return null; }
          return item.val;
        },
        put: (k, v, ttl = 21600) => cache.set(k, { val: String(v), exp: nowMs + ttl * 1000 }),
        remove: (k) => cache.delete(k)
      })
    },
    MailApp: {
      getRemainingDailyQuota: () => options.quota ?? 100,
      sendEmail: (to, subject, body) => sentEmails.push({ to, subject, body })
    },
    GmailApp: {
      sendEmail: (to, subject, body) => sentEmails.push({ to, subject, body })
    },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200 }) },
    Session: {
      getActiveUser: () => ({ getEmail: () => options.activeEmail ?? 'admin@nitishfx.com' }),
      getEffectiveUser: () => ({ getEmail: () => 'admin@nitishfx.com' })
    },
    DriveApp: { createFolder: () => ({ getId: () => 'folder-1' }) }
  };

  vm.createContext(ctx);
  for (const file of ['Db.js', 'Notify.js', 'Setup.js', 'Auth.js', 'Points.js', 'Member.js', 'Admin.js', 'Import.js']) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
    vm.runInContext(code, ctx, { filename: file });
  }
  ctx.setupProject();
  return ctx;
}

test('formula escaping neutralizes =, +, -, @ on write and restores on read', () => {
  const ctx = createGasContext();
  assert.equal(ctx.escapeFormula_('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(ctx.escapeFormula_('+123'), "'+123");
  assert.equal(ctx.escapeFormula_('-123'), "'-123");
  assert.equal(ctx.escapeFormula_('@user'), "'@user");
  assert.equal(ctx.unescapeFormula_("'=SUM(A1)"), '=SUM(A1)');
});

test('IST month edge at 23:59 and 00:00 + Mon/Sun week edge', () => {
  const ctx = createGasContext();
  // 2026-12-31 23:59 IST = 2026-12-31T18:29:00Z
  assert.equal(ctx.istDate_(new Date('2026-12-31T18:29:00Z')), '2026-12-31');
  assert.equal(ctx.istMonth_(new Date('2026-12-31T18:29:00Z')), '2026-12');
  // 2027-01-01 00:00 IST = 2026-12-31T18:30:00Z
  assert.equal(ctx.istDate_(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
  assert.equal(ctx.istMonth_(new Date('2026-12-31T18:30:00Z')), '2027-01');
  // Sunday 2026-12-13 belongs to week starting Monday 2026-12-07
  assert.equal(ctx.istWeekKey_(new Date('2026-12-13T10:00:00Z')), '2026-12-07');
  // Monday 2026-12-14 starts new week 2026-12-14
  assert.equal(ctx.istWeekKey_(new Date('2026-12-14T10:00:00Z')), '2026-12-14');
});

test('OTP expiry, 6th wrong try, pending isolation, and admin-only purpose', () => {
  const ctx = createGasContext();
  // Member OTP with wrong MT5 stays pending and cannot call getHome
  ctx.requestOtp('admin@nitishfx.com', '1111111');
  const code = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const v = ctx.verifyOtp('admin@nitishfx.com', code);
  assert.equal(v.ok, true);
  assert.equal(v.data.role, 'pending');
  const homeRes = ctx.getHome(v.data.token);
  assert.equal(homeRes.ok, false);
  assert.equal(homeRes.code, 'FORBIDDEN');

  // 5 wrong tries locks out OTP
  ctx.setNowMs(Date.parse('2026-12-13T10:05:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const realCode = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const bad = realCode === '000000' ? '000001' : '000000';
  for (let i = 0; i < 4; i++) assert.equal(ctx.verifyOtp('admin@nitishfx.com', bad).code, 'WRONG_CODE');
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', bad).code, 'TOO_MANY_TRIES');
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', realCode).code, 'OTP_EXPIRED');
});

test('duplicate journal blocked and removed MT5 ID loses access immediately', () => {
  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const tok = ctx.verifyOtp('admin@nitishfx.com', code).data.token;

  const entry = {
    traded: false,
    setupOrReason: 'No valid setup appeared during London or New York session.',
    followedPlan: true,
    learned: 'Patience saved capital on a choppy range day.'
  };
  const r1 = ctx.submitJournal(tok, entry);
  assert.equal(r1.ok, true);
  // Journals never add lots: rewards come only from lots traded
  assert.equal(ctx.getHome(tok).data.monthPoints, 0);

  const r2 = ctx.submitJournal(tok, entry);
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'DUPLICATE');

  // Claim below threshold fails
  const c1 = ctx.claimReward(tok, '2026-12', 'm-100');
  assert.equal(c1.ok, false);
  assert.equal(c1.code, 'NOT_ENOUGH_POINTS');

  // Claim after 7th of next month fails (2026-11 claimed on 2026-12-08+)
  const c2 = ctx.claimReward(tok, '2026-11', 'm-100');
  assert.equal(c2.ok, false);
  assert.equal(c2.code, 'CLAIM_CLOSED');

  // Unverify member -> next API call returns LOCKED
  const members = ctx.readTab_('Members');
  members[0].verified = false;
  ctx.writeTab_('Members', members);
  const locked = ctx.getHome(tok);
  assert.equal(locked.ok, false);
  assert.equal(locked.code, 'LOCKED');
});

test('security: anonymous setupProject refused, member calling admin refused, admin-only via requestAdminOtp', () => {
  const anonCtx = createGasContext({ activeEmail: '' });
  const res = anonCtx.setupProject();
  assert.equal(res.ok, false);
  assert.equal(res.code, 'FORBIDDEN');

  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const mTok = ctx.verifyOtp('admin@nitishfx.com', code).data.token;
  const admRes = ctx.adminOverview(mTok);
  assert.equal(admRes.ok, false);
  assert.equal(admRes.code, 'FORBIDDEN');
});

test('import & daily verification: no duplicates, empty rejected, >30% removal requires second confirm', () => {
  const ctx = createGasContext();
  ctx.setNowMs(Date.parse('2026-12-13T10:02:00Z'));
  ctx.requestAdminOtp('admin@nitishfx.com');
  const code = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const admTok = ctx.verifyOtp('admin@nitishfx.com', code).data.token;

  const csv = 'email,mt5_id,name,telegram_username,status\n' +
    'a@example.com,100001,Trader A,ta,active\n' +
    'b@example.com,100002,Trader B,tb,active\n';

  const p1 = ctx.adminPreviewImport(admTok, csv);
  assert.equal(p1.ok, true);
  assert.equal(p1.data.added.length, 2);
  assert.equal(ctx.adminApplyImport(admTok, p1.data.previewId).ok, true);

  // Importing same CSV twice creates zero duplicates
  const p2 = ctx.adminPreviewImport(admTok, csv);
  assert.equal(p2.data.added.length, 0);
  assert.equal(p2.data.changed.length, 0);

  // Empty verification file rejected
  const emptyVer = ctx.adminPreviewVerification(admTok, 'mt5_id\n', 'mt5_id');
  assert.equal(emptyVer.ok, false);
  assert.equal(emptyVer.code, 'EMPTY_FILE');

  // Verify all 3 members first, then upload file with only 1 -> >30% removal requires 2nd confirm
  const verAll = ctx.adminPreviewVerification(admTok, 'mt5_id\n9990001\n100001\n100002\n', 'mt5_id');
  assert.equal(ctx.adminApplyVerification(admTok, verAll.data.previewId, false).ok, true);

  const verOne = ctx.adminPreviewVerification(admTok, 'mt5_id\n9990001\n', 'mt5_id');
  assert.equal(verOne.data.requiresSecondConfirm, true);
  assert.equal(verOne.data.willLoseAccess.length, 2);
  const blocked = ctx.adminApplyVerification(admTok, verOne.data.previewId, false);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'CONFIRM_REQUIRED');
  const applied = ctx.adminApplyVerification(admTok, verOne.data.previewId, true);
  assert.equal(applied.ok, true);
  assert.equal(applied.data.removed, 2);
});

test('every login requires OTP, rate limits (60s/5hr) enforced, anonymized leaderboard, and claim approve/decline', () => {
  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const v = ctx.verifyOtp('admin@nitishfx.com', code);
  assert.equal(v.ok, true);

  // Immediate re-request hits 60s cooldown (and NEVER returns directLogin)
  const cool = ctx.requestOtp('admin@nitishfx.com', '9990001');
  assert.equal(cool.ok, false);
  assert.equal(cool.code, 'RATE_LIMIT');

  // After 61s, requestOtp still requires a real OTP (no directLogin bypass)
  ctx.setNowMs(Date.parse('2026-12-13T10:01:05Z'));
  const prevEmails = ctx.sentEmails.length;
  const req2 = ctx.requestOtp('admin@nitishfx.com', '9990001');
  assert.equal(req2.ok, true);
  assert.notEqual(req2.data.directLogin, true);
  assert.equal(ctx.sentEmails.length, prevEmails + 1);
  const code2 = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const v2 = ctx.verifyOtp('admin@nitishfx.com', code2);
  assert.equal(v2.ok, true);
  const tok = v2.data.token;

  // Leaderboard anonymizes name and masks MT5 ID to last 2 digits
  ctx.updateProfile(tok, 'Secret Real Name', true);
  const lb = ctx.getLeaderboard(tok);
  assert.equal(lb.ok, true);
  assert.equal(lb.data.rows[0].displayName, 'NFX VIP Member 1');
  assert.equal(lb.data.rows[0].mt5Masked, '••••••01');

  // Admin approve requires no reason; decline requires reason
  ctx.setNowMs(Date.parse('2026-12-13T10:03:00Z'));
  ctx.requestAdminOtp('admin@nitishfx.com');
  const aCode = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const aTok = ctx.verifyOtp('admin@nitishfx.com', aCode).data.token;
  ctx.adminAddPoints(aTok, ctx.readTab_('Members')[0].member_id, 120, 'Test lots');
  const cl = ctx.claimReward(tok, '2026-12', 'm-100');
  assert.equal(cl.ok, true);
  const badDec = ctx.adminUpdateClaim(aTok, cl.data.claim.id, 'rejected', '');
  assert.equal(badDec.ok, false);
  assert.equal(badDec.code, 'NOTE_REQUIRED');
  const goodApp = ctx.adminUpdateClaim(aTok, cl.data.claim.id, 'approved', '');
  assert.equal(goodApp.ok, true);

  // 5 sends per hour limit enforced
  for (let i = 0; i < 3; i++) {
    ctx.setNowMs(Date.parse('2026-12-13T10:05:00Z') + i * 65000);
    assert.equal(ctx.requestOtp('rate@example.com', '123456').ok, true);
  }
  for (let i = 3; i < 5; i++) {
    ctx.setNowMs(Date.parse('2026-12-13T10:05:00Z') + i * 65000);
    assert.equal(ctx.requestOtp('rate@example.com', '123456').ok, true);
  }
  ctx.setNowMs(Date.parse('2026-12-13T10:05:00Z') + 5 * 65000);
  const hrLimit = ctx.requestOtp('rate@example.com', '123456');
  assert.equal(hrLimit.ok, false);
  assert.equal(hrLimit.code, 'RATE_LIMIT');
});

test('first-time profile onboarding (phone + broker) and admin-published bonus display', () => {
  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const mTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6}/)[0]).data.token;

  const h1 = ctx.getHome(mTok);
  assert.equal(h1.ok, true);
  assert.equal(h1.data.member.needsProfileSetup, true);
  assert.equal(h1.data.activeBonuses.length, 0);

  const up = ctx.updateProfile(mTok, 'Trader One', true, '+91 9876543210', 'Exness');
  assert.equal(up.ok, true);

  ctx.setNowMs(Date.parse('2026-12-13T10:02:00Z'));
  ctx.requestAdminOtp('admin@nitishfx.com');
  const aTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6}/)[0]).data.token;
  const saved = ctx.adminSaveContent(aTok, {
    kind: 'bonus', title: 'December Giveaway', body: 'Win 1-on-1 mentorship',
    link: 'https://t.me/NitishFxEliteXBot', published: true, pinned: true
  });
  assert.equal(saved.ok, true);

  const h2 = ctx.getHome(mTok);
  assert.equal(h2.data.member.needsProfileSetup, false);
  assert.equal(h2.data.member.phone, '+91 9876543210');
  assert.equal(h2.data.member.broker, 'Exness');
  assert.equal(h2.data.activeBonuses.length, 1);
  assert.equal(h2.data.activeBonuses[0].title, 'December Giveaway');

  // Block and unblock member updates status and invalidates sessions on block
  const memId = ctx.readTab_('Members')[0].member_id;
  assert.equal(ctx.adminSetStatus(aTok, memId, 'blocked').ok, true);
  assert.equal(ctx.adminListMembers(aTok, '', 'all', 1).data.items[0].status, 'blocked');
  assert.equal(ctx.getHome(mTok).ok, false);
  assert.equal(ctx.adminSetStatus(aTok, memId, 'active').ok, true);
  assert.equal(ctx.adminListMembers(aTok, '', 'all', 1).data.items[0].status, 'active');

  // Email send failure is logged to AuditLog and counted in adminOverview
  const errCtx = createGasContext({ quota: 0 });
  errCtx.requestOtp('outside@example.com', '550011');
  errCtx.requestAdminOtp('admin@nitishfx.com');
  errCtx.writeTab_('Sessions', [{
    token_hash: errCtx.sha256_('adm-err-tok-123456789012345test-pepper-123'),
    member_id: '', role: 'admin', email: 'admin@nitishfx.com', mt5_id: '',
    expires_at: '2026-12-20T00:00:00+05:30', created_at: '2026-12-13T00:00:00+05:30'
  }]);
  const ov = errCtx.adminOverview('adm-err-tok-123456789012345');
  assert.equal(ov.ok, true);
  // The stranger is refused before sending (quota reserve), so only the admin send fails
  assert.equal(ov.data.emailSendFailures, 1);
});

test('48h device login: token resumes without OTP, new device needs OTP, expired sessions pruned', () => {
  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  const tok = ctx.verifyOtp('admin@nitishfx.com', code).data.token;

  // Same browser (stored token) within 48h: no OTP needed
  ctx.setNowMs(Date.parse('2026-12-15T09:00:00Z'));
  const resumed = ctx.getAccessStatus(tok);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.data.status, 'verified');

  // Another browser knows email + MT5 ID only: must still get an OTP, never a session
  const before = ctx.sentEmails.length;
  const other = ctx.requestOtp('admin@nitishfx.com', '9990001');
  assert.equal(other.ok, true);
  assert.equal(other.data.token, undefined);
  assert.equal(ctx.sentEmails.length, before + 1);

  // After 48h the stored token is refused
  ctx.setNowMs(Date.parse('2026-12-15T10:00:01Z'));
  assert.equal(ctx.getAccessStatus(tok).code, 'UNAUTHORIZED');

  // Next login prunes the expired session row
  const code2 = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  ctx.setNowMs(Date.parse('2026-12-15T09:04:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  ctx.setNowMs(Date.parse('2026-12-15T10:02:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code3 = ctx.sentEmails.pop().body.match(/\d{6}/)[0];
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', code3).ok, true);
  assert.equal(ctx.readTab_('Sessions').length, 1);
  assert.ok(code2);
});

test('unknown-email OTP cap lasts the whole IST day and keeps quota for members', () => {
  const ctx = createGasContext();
  let sent = 0;
  for (let i = 0; i < 105; i++) {
    ctx.setNowMs(Date.parse('2026-12-13T00:00:00Z') + i * 7 * 60000); // spread over ~12h, past the 6h cache limit
    const before = ctx.sentEmails.length;
    const r = ctx.requestOtp('stranger' + i + '@example.com', '1234567');
    assert.equal(r.ok, true);
    sent += ctx.sentEmails.length - before;
  }
  assert.equal(sent, 100);

  // Next IST day resets
  ctx.setNowMs(Date.parse('2026-12-13T19:00:00Z')); // 00:30 IST on 14 Dec
  const n = ctx.sentEmails.length;
  ctx.requestOtp('fresh@example.com', '1234567');
  assert.equal(ctx.sentEmails.length, n + 1);

  // Low quota: strangers get no email, known members still do
  const low = createGasContext({ quota: 10 });
  low.requestOtp('nobody@example.com', '1234567');
  assert.equal(low.sentEmails.length, 0);
  low.requestOtp('admin@nitishfx.com', '9990001');
  assert.equal(low.sentEmails.length, 1);
});

test('lots drive rewards: CSV upload, re-upload replaces, claim, leaderboard, manual adjust, CRM webhook', () => {
  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const mTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6}/)[0]).data.token;
  ctx.setNowMs(Date.parse('2026-12-13T10:02:00Z'));
  ctx.requestAdminOtp('admin@nitishfx.com');
  const aTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6}/)[0]).data.token;

  // Missing columns and bad rows are reported
  assert.equal(ctx.adminPreviewLots(aTok, 'foo,bar\n1,2').code, 'MISSING_COLUMNS');

  // Two rows for the same account and day are added up; DD/MM/YYYY is accepted; unknown IDs are kept
  const csv = 'MT5 Login,Trade Date,Volume (lots)\n9990001,2026-12-10,40.5\n9990001,10/12/2026,9.5\n9990001,2026-12-11,30\n7777777,2026-12-11,5\nabc,2026-12-11,1\n';
  const pv = ctx.adminPreviewLots(aTok, csv);
  assert.equal(pv.ok, true);
  assert.equal(pv.data.rowCount, 3);
  assert.equal(pv.data.totalLots, 85);
  assert.equal(pv.data.unknownCount, 1);
  assert.equal(pv.data.errorCount, 1);
  assert.equal(ctx.adminApplyLots(aTok, pv.data.previewId).data.added, 3);

  let home = ctx.getHome(mTok).data;
  assert.equal(home.monthPoints, 80);
  assert.equal(home.milestones[0].remaining, 20);
  assert.equal(ctx.claimReward(mTok, '2026-12', 'm-100').code, 'NOT_ENOUGH_POINTS');

  // Re-uploading the same day replaces it instead of doubling
  const pv2 = ctx.adminPreviewLots(aTok, 'mt5_id,date,lots\n9990001,2026-12-11,50.25\n');
  const ap2 = ctx.adminApplyLots(aTok, pv2.data.previewId).data;
  assert.equal(ap2.updated, 1);
  assert.equal(ap2.added, 0);
  home = ctx.getHome(mTok).data;
  assert.equal(home.monthPoints, 100.25);
  assert.equal(ctx.claimReward(mTok, '2026-12', 'm-100').ok, true);

  // Leaderboard ranks by lots
  ctx.updateProfile(mTok, 'Trader', true, '+91 9876543210', 'XM');
  assert.equal(ctx.getLeaderboard(mTok).data.rows[0].lots, 100.25);

  // Manual adjustment counts, and stops counting once revoked
  const memId = ctx.readTab_('Members')[0].member_id;
  ctx.adminAddPoints(aTok, memId, -0.25, 'Correction');
  assert.equal(ctx.getHome(mTok).data.monthPoints, 100);
  const adj = ctx.adminListActivity(aTok).data.items[0];
  ctx.adminRevokeActivity(aTok, adj.id, 'Undo');
  assert.equal(ctx.getHome(mTok).data.monthPoints, 100.25);

  // Lesson completion gives no lots
  const les = ctx.adminSaveContent(aTok, { kind: 'lesson', title: 'Risk 101', body: 'b', link: 'https://example.com', published: true });
  assert.equal(les.ok, true);
  const lessonId = ctx.readTab_('Content').find(c => c.kind === 'lesson').id;
  assert.equal(ctx.completeLesson(mTok, lessonId, 'Never risk more than one percent on a single trade.').ok, true);
  assert.equal(ctx.getHome(mTok).data.monthPoints, 100.25);

  // CRM webhook: wrong secret refused, valid rows upserted
  ctx.ContentService = { createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8'), ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  assert.equal(post({ secret: 'nope', rows: [] }).code, 'UNAUTHORIZED');
  const secret = ctx.props.get('WEBHOOK_SECRET');
  assert.equal(post({ secret, rows: [{ mt5_id: '9990001', date: '2026-12-12', lots: 'x' }] }).code, 'INVALID_ROWS');
  const ok = post({ secret, rows: [{ mt5_id: '9990001', date: '2026-12-12', lots: 4.75 }] });
  assert.equal(ok.ok, true);
  assert.equal(ctx.getHome(mTok).data.monthPoints, 105);
});

test('test accounts log in without OTP to the member portal only', () => {
  const ctx = createGasContext();
  const members = ctx.readTab_('Members');
  const base = members[0];
  members.push(Object.assign({}, base, { member_id: 'm-t1', email: 'test1.nfx@gmail.com', mt5_id: '550011', verified: true }));
  members.push(Object.assign({}, base, { member_id: 'm-x', email: 'other@example.com', mt5_id: '550011', verified: true }));
  ctx.writeTab_('Members', members);

  // Listed pair: direct member session, no email sent
  const sent = ctx.sentEmails.length;
  const r = ctx.requestOtp('Test1.NFX@gmail.com', '550011');
  assert.equal(r.data.directLogin, true);
  assert.equal(r.data.role, 'member');
  assert.equal(ctx.sentEmails.length, sent);
  assert.equal(ctx.getHome(r.data.token).ok, true);
  assert.equal(ctx.adminOverview(r.data.token).code, 'FORBIDDEN');

  // Works again later (no expiry)
  ctx.setNowMs(Date.parse('2027-06-01T10:00:00Z'));
  assert.equal(ctx.requestOtp('test1.nfx@gmail.com', '550011').data.directLogin, true);

  // Wrong MT5, or another email with the same MT5: normal OTP
  ctx.setNowMs(Date.parse('2027-06-01T11:00:00Z'));
  assert.equal(ctx.requestOtp('test1.nfx@gmail.com', '550022').data.directLogin, undefined);
  ctx.setNowMs(Date.parse('2027-06-01T12:00:00Z'));
  assert.equal(ctx.requestOtp('other@example.com', '550011').data.directLogin, undefined);

  // Daily verification never removes the test account
  ctx.setNowMs(Date.parse('2027-06-01T13:00:00Z'));
  ctx.requestAdminOtp('admin@nitishfx.com');
  const aTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6}/)[0]).data.token;
  const pv = ctx.adminPreviewVerification(aTok, 'mt5_id\n9990001\n');
  ctx.adminApplyVerification(aTok, pv.data.previewId, true);
  assert.equal(ctx.toBool_(ctx.readTab_('Members').find(m => m.email === 'test1.nfx@gmail.com').verified), true);

  // Blocked test account gets no bypass
  const all = ctx.readTab_('Members');
  all.find(m => m.email === 'test1.nfx@gmail.com').status = 'blocked';
  ctx.writeTab_('Members', all);
  ctx.setNowMs(Date.parse('2027-06-01T14:00:00Z'));
  assert.equal(ctx.requestOtp('test1.nfx@gmail.com', '550011').data.directLogin, undefined);
});
