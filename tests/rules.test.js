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
  const grid = {};
  const files = new Map();
  const lock = { held: 0, taken: 0 };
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
      getLastRow: () => rows.findLastIndex(row => row && row.some(v => v !== '')) + 1,
      getLastColumn: () => Math.max(0, ...rows.slice(0, 1).map(row => row.length)),
      getMaxRows: () => grid[name] || 1000,
      insertRowsAfter: (_after, n) => { grid[name] = (grid[name] || 1000) + n; },
      getRange: (r, c, nr, nc) => {
        if (r + nr - 1 > (grid[name] || 1000)) throw new Error('Range is outside the sheet: ' + name);
        return {
        clearContent: () => { for (let i = 0; i < nr; i++) rows[r - 1 + i] = new Array(nc).fill(''); },
        setNumberFormat: () => {},
        getValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
        setValues: (vals) => {
          for (let i = 0; i < vals.length; i++) rows[r - 1 + i] = vals[i].slice();
        }
        };
      },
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
    files,
    lock,
    props,
    Utilities: {
      base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: (bytes, mime) => ({ getBytes: () => bytes, getContentType: () => mime }),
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
      flush: () => { assert.equal(lock.held, 1, 'flush runs before the lock is released'); },
      openById: () => ({
        getSheetByName: (n) => makeSheet(n),
        insertSheet: (n) => makeSheet(n),
        getSheets: () => Object.keys(tables).map(makeSheet),
        deleteSheet: () => {}
      })
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => { lock.held++; lock.taken++; }, releaseLock: () => { lock.held--; } })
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
      sendEmail: (to, subject, body) => sentEmails.push({ to, subject, body, lockHeld: lock.held })
    },
    UrlFetchApp: { fetch: options.fetch || (() => ({ getResponseCode: () => 200 })) },
    Session: {
      getActiveUser: () => ({ getEmail: () => options.activeEmail ?? 'admin@nitishfx.com' }),
      getEffectiveUser: () => ({ getEmail: () => 'admin@nitishfx.com' })
    },
    DriveApp: {
      createFolder: () => ({ getId: () => 'folder-1' }),
      getFolderById: () => ({
        createFile: (blob) => {
          const id = 'file-' + (files.size + 1);
          files.set(id, { blob, trashed: false, shared: false });
          return { getId: () => id, setSharing: () => { files.get(id).shared = true; } };
        }
      }),
      getFileById: (id) => {
        const f = files.get(id);
        if (!f) throw new Error('No item with the given ID could be found.');
        return { getBlob: () => f.blob, isTrashed: () => f.trashed, setTrashed: (t) => { f.trashed = t; } };
      },
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' }
    }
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
  const code = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
  const v = ctx.verifyOtp('admin@nitishfx.com', code);
  assert.equal(v.ok, true);
  assert.equal(v.data.role, 'pending');
  const homeRes = ctx.getHome(v.data.token);
  assert.equal(homeRes.ok, false);
  assert.equal(homeRes.code, 'FORBIDDEN');

  // 5 wrong tries locks out OTP
  ctx.setNowMs(Date.parse('2026-12-13T10:05:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const realCode = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
  const bad = realCode === '000000' ? '000001' : '000000';
  // The try count is updated under the lock, so parallel guesses cannot share one
  const taken = ctx.lock.taken;
  for (let i = 0; i < 4; i++) assert.equal(ctx.verifyOtp('admin@nitishfx.com', bad).code, 'WRONG_CODE');
  assert.equal(ctx.lock.taken, taken + 4);
  assert.equal(ctx.lock.held, 0);
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', bad).code, 'TOO_MANY_TRIES');
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', realCode).code, 'OTP_EXPIRED');
});

test('duplicate journal blocked and removed MT5 ID loses access immediately', () => {
  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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

test('security: anonymous setupProject refused, member calling admin refused, admin login only for admin emails', () => {
  const anonCtx = createGasContext({ activeEmail: '' });
  const res = anonCtx.setupProject();
  assert.equal(res.ok, false);
  assert.equal(res.code, 'FORBIDDEN');

  const ctx = createGasContext();
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
  const mTok = ctx.verifyOtp('admin@nitishfx.com', code).data.token;
  const admRes = ctx.adminOverview(mTok);
  assert.equal(admRes.ok, false);
  assert.equal(admRes.code, 'FORBIDDEN');
});

test('import & daily verification: no duplicates, empty rejected, >30% removal requires second confirm', () => {
  const ctx = createGasContext();
  ctx.setNowMs(Date.parse('2026-12-13T10:02:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '');
  const code = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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
  const code = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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
  const code2 = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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
  ctx.requestOtp('admin@nitishfx.com', '');
  const aCode = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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
  const mTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6,8}/)[0]).data.token;

  const h1 = ctx.getHome(mTok);
  assert.equal(h1.ok, true);
  assert.equal(h1.data.member.needsProfileSetup, true);
  assert.equal(h1.data.activeBonuses.length, 0);

  const up = ctx.updateProfile(mTok, 'Trader One', true, '+91 9876543210', 'Exness');
  assert.equal(up.ok, true);

  ctx.setNowMs(Date.parse('2026-12-13T10:02:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '');
  const aTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6,8}/)[0]).data.token;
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
  errCtx.requestOtp('admin@nitishfx.com', '');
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
  const code = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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
  const code2 = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
  ctx.setNowMs(Date.parse('2026-12-15T09:04:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  ctx.setNowMs(Date.parse('2026-12-15T10:02:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '9990001');
  const code3 = ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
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
  const mTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6,8}/)[0]).data.token;
  ctx.setNowMs(Date.parse('2026-12-13T10:02:00Z'));
  ctx.requestOtp('admin@nitishfx.com', '');
  const aTok = ctx.verifyOtp('admin@nitishfx.com', ctx.sentEmails.pop().body.match(/\d{6,8}/)[0]).data.token;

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

// Sessions made directly, so tests can move the clock without OTP round trips.
function login(ctx) {
  const m = ctx.readTab_('Members')[0];
  return {
    memberId: m.member_id,
    member: ctx.createSession_(m.member_id, 'member', m.email, m.mt5_id, 24 * 400),
    admin: ctx.createSession_('', 'admin', 'admin@nitishfx.com', '', 24 * 400)
  };
}

const ist = (s) => Date.parse(s + '+05:30');

function addMember(ctx, email, mt5, extra) {
  ctx.appendRow_('Members', Object.assign({
    member_id: 'id-' + email, email, mt5_id: mt5, name: 'Name ' + mt5, telegram_username: 'tg' + mt5,
    status: 'active', verified: true
  }, extra));
}

function addLots(ctx, date, lots) {
  ctx.upsertLots_([{ mt5_id: '9990001', trade_date: date, lots }], 'csv');
}

test('former test accounts get a normal OTP and no token', () => {
  const ctx = createGasContext();
  [['test1.nfx@gmail.com', '550011'], ['test2.nfx@gmail.com', '550022'], ['test3.nfx@gmail.com', '550033']].forEach(([email, mt5]) => {
    addMember(ctx, email, mt5);
    const r = ctx.requestOtp(email, mt5);
    assert.equal(r.ok, true);
    assert.equal(r.data.token, undefined);
    assert.equal(r.data.directLogin, undefined);
    assert.equal(ctx.sentEmails.pop().to, email);
  });
  // Daily verification treats them like anyone else
  const { admin } = login(ctx);
  const pv = ctx.adminPreviewVerification(admin, 'mt5_id\n9990001\n');
  assert.equal(ctx.adminApplyVerification(admin, pv.data.previewId, true).data.removed, 3);
});

test('one-month lots timeline: 499.99 is not 500, count resets on the 1st, claim open until the 7th', () => {
  const ctx = createGasContext({ nowMs: ist('2026-12-30T12:00:00') });
  const { member, admin } = login(ctx);
  ctx.adminSaveRules(admin, [{ id: 'trip', points_required: 500, title: 'Thailand trip', active: true }], []);
  addLots(ctx, '2026-12-05', 300);
  addLots(ctx, '2026-12-30', 199.99);

  let home = ctx.getHome(member).data;
  assert.equal(home.monthPoints, 499.99);
  assert.equal(home.milestones[0].state, 'locked');
  assert.equal(home.nextMilestoneText, '0.01 lots to Thailand trip. 1 day left.');
  assert.equal(ctx.claimReward(member, '2026-12', 'trip').code, 'NOT_ENOUGH_POINTS');

  ctx.setNowMs(ist('2026-12-31T23:59:59'));
  assert.equal(ctx.getHome(member).data.nextMilestoneText, '0.01 lots to Thailand trip. Last day of the month.');

  // New month: starts from 0, and the unfinished December total is not claimable
  ctx.setNowMs(ist('2027-01-01T00:00:00'));
  home = ctx.getHome(member).data;
  assert.equal(home.monthPoints, 0);
  assert.equal(home.milestones[0].state, 'locked');
  assert.equal(home.milestones[0].remaining, 500);
  assert.equal(ctx.claimReward(member, '2026-12', 'trip').code, 'NOT_ENOUGH_POINTS');
  addLots(ctx, '2027-01-01', 0.01);
  assert.equal(ctx.getHome(member).data.monthPoints, 0.01);
  assert.equal(ctx.claimReward(member, '2027-01', 'trip').code, 'NOT_ENOUGH_POINTS');

  // Reached 500 in December: claimable through 7 January 23:59 IST, only for December
  addLots(ctx, '2026-12-31', 0.01);
  ctx.setNowMs(ist('2027-01-08T00:00:00'));
  assert.equal(ctx.getRewards(member).data.claimable.length, 1);
  assert.equal(ctx.claimReward(member, '2026-12', 'trip').code, 'CLAIM_CLOSED');
  ctx.setNowMs(ist('2027-01-07T23:59:59'));
  const rewards = ctx.getRewards(member).data.claimable;
  assert.equal(rewards.map(r => r.monthKey + ' ' + r.state).join(', '), '2027-01 locked, 2026-12 ready');
  assert.equal(ctx.claimReward(member, '2027-01', 'trip').code, 'NOT_ENOUGH_POINTS');
  assert.equal(ctx.claimReward(member, '2026-12', 'trip').ok, true);
});

test('content: edit can publish, session times are validated and stored as IST, images use the thumbnail link', () => {
  const ctx = createGasContext();
  const { admin } = login(ctx);
  const base = { kind: 'session', title: 'Live', startsAt: '2026-12-20T19:00', endsAt: '2026-12-20T14:30:00Z' };
  const id = ctx.adminSaveContent(admin, base).data.id;
  let row = ctx.adminListContent(admin, 'session').data.items[0];
  assert.equal(row.startsAt, '2026-12-20T19:00:00+05:30');
  assert.equal(row.endsAt, '2026-12-20T20:00:00+05:30');
  assert.equal(row.published, false);
  assert.equal(row.imageUrl, '');

  // Stored values are accepted back; published changes only when supplied
  const edit = { id, kind: 'session', title: 'Live', startsAt: row.startsAt, endsAt: row.endsAt, imageId: 'img1' };
  assert.equal(ctx.adminSaveContent(admin, { ...edit, published: true }).ok, true);
  assert.equal(ctx.adminSaveContent(admin, edit).ok, true);
  row = ctx.adminListContent(admin, 'session').data.items[0];
  assert.equal(row.published, true);
  assert.equal(row.imageUrl, 'https://drive.google.com/thumbnail?id=img1&sz=w1600');
  ctx.adminSaveContent(admin, { ...edit, published: false });
  assert.equal(ctx.adminListContent(admin, 'session').data.items[0].published, false);

  [{ startsAt: '' }, { endsAt: '' }, { endsAt: base.startsAt }, { startsAt: '2026-02-31T10:00' }, { startsAt: 'tomorrow' }, { endsAt: '2026-12-20T20:00:00' }]
    .forEach(bad => assert.equal(ctx.adminSaveContent(admin, { ...base, ...bad }).code, 'INVALID_TIME', JSON.stringify(bad)));
  assert.equal(ctx.adminSaveContent(admin, { kind: 'bonus', title: 'No times' }).ok, true);
});

test('member import: missing columns and blank cells keep values, even if blocked after preview', () => {
  const ctx = createGasContext();
  const { admin } = login(ctx);
  addMember(ctx, 'a@example.com', '100001');
  const find = (email) => ctx.readTab_('Members').find(m => m.email === email);

  const p = ctx.adminPreviewImport(admin, 'email,mt5_id\na@example.com,100009\nnew@example.com,100005\n');
  assert.equal(p.data.changed[0].name, 'Name 100001');
  assert.equal(p.data.added[0].status, 'active');
  ctx.adminSetStatus(admin, 'id-a@example.com', 'blocked');
  assert.equal(ctx.adminApplyImport(admin, p.data.previewId).ok, true);
  const a = find('a@example.com');
  assert.equal([a.mt5_id, a.name, a.telegram_username, a.status].join(), '100009,Name 100001,tg100001,blocked');
  assert.equal(find('new@example.com').status, 'active');

  const blank = ctx.adminPreviewImport(admin, 'email,mt5_id,name,status\na@example.com,100009,,\n').data;
  assert.equal(blank.unchangedCount, 1);
  const unblock = ctx.adminPreviewImport(admin, 'email,mt5_id,status\na@example.com,100009,active\n').data;
  ctx.adminApplyImport(admin, unblock.previewId);
  assert.equal(find('a@example.com').status, 'active');
});

test('member import: duplicate MT5 IDs refused in preview and at apply, swap allowed', () => {
  const ctx = createGasContext();
  const { admin } = login(ctx);
  addMember(ctx, 'a@example.com', '100001');
  addMember(ctx, 'b@example.com', '100002');
  const preview = (body) => ctx.adminPreviewImport(admin, 'email,mt5_id\n' + body).data;

  assert.equal(preview('c@example.com,100003\nd@example.com,100003\n').errorCount, 2);
  const taken = preview('a@example.com,100002\n');
  assert.match(taken.errors[0], /^Row 2: MT5 ID 100002/);
  assert.equal(ctx.adminApplyImport(admin, taken.previewId).code, 'HAS_ERRORS');

  const swap = preview('a@example.com,100002\nb@example.com,100001\n');
  assert.equal(swap.errorCount, 0);
  assert.equal(ctx.adminApplyImport(admin, swap.previewId).ok, true);

  // Taken by someone else between preview and apply
  const late = preview('e@example.com,100007\n');
  addMember(ctx, 'f@example.com', '100007');
  const before = JSON.stringify(ctx.readTab_('Members'));
  assert.equal(ctx.adminApplyImport(admin, late.previewId).code, 'DUPLICATE');
  assert.equal(JSON.stringify(ctx.readTab_('Members')), before);
});

test('lots rows: blank is an error, 0 is valid, impossible dates and decimal commas refused', () => {
  const ctx = createGasContext();
  const lots = (v) => ctx.normalizeLotRows_([{ mt5_id: '9990001', date: '2026-12-10', lots: v }]);
  ['', '  ', undefined, null, '1,5', 'x', -1].forEach(v => assert.equal(lots(v).errors.length, 1, String(v)));
  [[0, 0], ['0', 0], ['1,234.5', 1234.5], ['2.5', 2.5]].forEach(([v, n]) => assert.equal(lots(v).rows[0].lots, n));

  ['2026-13-45', '31/02/2026', '2026-02-29', '12/13/2026', '2026-12-101', ''].forEach(d => assert.equal(ctx.parseTradeDate_(d), '', d));
  ['2026-12-10', '2026.12.10', '2026/12/10', '10/12/2026', '2026.12.10 14:32:11', '2026-12-10T00:00:00Z']
    .forEach(d => assert.equal(ctx.parseTradeDate_(d), '2026-12-10', d));
  assert.equal(ctx.parseTradeDate_('29/02/2028'), '2028-02-29');
});

test('claim proof: private, checked before upload, trashed when the claim is not saved, admin-only read', () => {
  const ctx = createGasContext();
  const { member, admin } = login(ctx);
  const b64 = Buffer.from('png-bytes').toString('base64');
  const claim = () => ctx.claimReward(member, '2026-12', 'm-100', b64, 'image/png');

  assert.equal(claim().code, 'NOT_ENOUGH_POINTS');
  assert.equal(ctx.files.size, 0);
  addLots(ctx, '2026-12-10', 120);

  // Lots corrected down while the file uploads: refused under the lock, file trashed
  const realSave = ctx.saveClaimProof_;
  ctx.saveClaimProof_ = (...a) => { const r = realSave(...a); addLots(ctx, '2026-12-10', 50); return r; };
  assert.equal(claim().code, 'NOT_ENOUGH_POINTS');
  assert.equal(ctx.files.get('file-1').trashed, true);
  ctx.saveClaimProof_ = realSave;
  addLots(ctx, '2026-12-10', 120);

  // Sheet write fails: error surfaces, file trashed
  const realAppend = ctx.appendRow_;
  ctx.appendRow_ = () => { throw new Error('Sheets down'); };
  assert.throws(claim, /Sheets down/);
  assert.equal(ctx.files.get('file-2').trashed, true);
  ctx.appendRow_ = realAppend;

  const id = claim().data.claim.id;
  assert.equal(ctx.files.get('file-3').trashed, false);
  assert.equal(ctx.files.get('file-3').shared, false);
  const item = ctx.adminListClaims(admin, 'all').data.items[0];
  assert.equal(item.hasProof, true);
  assert.equal('proofUrl' in item, false);
  assert.equal(ctx.adminGetClaimProof(admin, id).data.dataUrl, 'data:image/png;base64,' + b64);
  assert.equal(ctx.adminGetClaimProof(member, id).code, 'FORBIDDEN');
  assert.equal(ctx.adminGetClaimProof(admin, 'nope').code, 'NOT_FOUND');
  ctx.files.get('file-3').trashed = true;
  assert.equal(ctx.adminGetClaimProof(admin, id).code, 'NOT_FOUND');
  ctx.files.clear();
  assert.equal(ctx.adminGetClaimProof(admin, id).code, 'NOT_FOUND');
});

test('declined claim can be sent again; status changes follow the allowed order; email goes out after the lock', () => {
  const ctx = createGasContext();
  const { member, admin } = login(ctx);
  addLots(ctx, '2026-12-10', 120);
  const claim = () => ctx.claimReward(member, '2026-12', 'm-100');
  const state = () => ctx.getHome(member).data.milestones[0];
  const set = (id, status) => ctx.adminUpdateClaim(admin, id, status, 'note ' + status);

  const c1 = claim().data.claim.id;
  assert.equal(set(c1, 'rejected').ok, true);
  assert.equal(ctx.sentEmails.pop().lockHeld, 0);
  assert.equal(state().state, 'ready');
  assert.equal(state().adminNote, 'note rejected');
  ['approved', 'fulfilled', 'rejected'].forEach(s => assert.equal(set(c1, s).code, 'INVALID_TRANSITION'));

  // Lots no longer enough: stays declined
  addLots(ctx, '2026-12-10', 20);
  assert.equal(state().state, 'rejected');
  addLots(ctx, '2026-12-10', 120);

  const c2 = claim().data.claim.id;
  assert.equal(state().state, 'pending');
  assert.equal(claim().code, 'DUPLICATE');
  assert.equal(ctx.getRewards(member).data.claims.length, 2);
  assert.equal(set(c2, 'approved').ok, true);
  assert.equal(state().state, 'approved');
  const history = ctx.getRewards(member).data.claims;
  assert.equal(history.find(c => c.id === c2).status, 'approved');
  assert.match(ctx.sentEmails.pop().body, /now: approved/);
  assert.equal(set(c2, 'approved').code, 'INVALID_TRANSITION');
  assert.equal(set(c2, 'fulfilled').ok, true);
  assert.equal(state().state, 'received');
  ['approved', 'rejected'].forEach(s => assert.equal(set(c2, s).code, 'INVALID_TRANSITION'));

  // Latest decline note wins, and a declined month is not claimable once closed
  const ms = [{ id: 'm', points_required: 1, title: 'M', active: true }];
  const cl = ['first', 'second'].map(n => ({ milestone_id: 'm', month_key: '2026-12', status: 'rejected', admin_note: n }));
  assert.equal(ctx.milestoneStates_(5, ms, cl, '2026-12', true)[0].adminNote, 'second');
  assert.equal(ctx.milestoneStates_(5, ms, cl, '2026-12', false)[0].state, 'rejected');
});

test('adminExportMembers returns every match with the list item shape', () => {
  const ctx = createGasContext();
  const { member, admin } = login(ctx);
  for (let i = 0; i < 60; i++) addMember(ctx, 'x' + i + '@example.com', String(200000 + i), { status: i < 55 ? 'active' : 'blocked' });
  const page = ctx.adminListMembers(admin, '@example', 'active', 1).data;
  const all = ctx.adminExportMembers(admin, '@example', 'active').data.items;
  assert.equal(page.items.length, 50);
  assert.equal(page.total, 55);
  assert.equal(all.length, 55);
  assert.equal(JSON.stringify(all.slice(0, 50)), JSON.stringify(page.items));
  assert.equal(ctx.adminExportMembers(member, '', 'all').code, 'FORBIDDEN');
});

test('Db: nested locks hold until the outer call ends, failed write keeps old rows, tabs shrink and grow', () => {
  const ctx = createGasContext();
  const taken = ctx.lock.taken;
  ctx.withLock_(() => {
    ctx.audit_('a', 'NESTED', '', {});
    assert.equal(ctx.lock.held, 1);
  });
  assert.equal(ctx.lock.held, 0);
  assert.equal(ctx.lock.taken, taken + 1);
  assert.throws(() => ctx.withLock_(() => ctx.withLock_(() => { throw new Error('x'); })), /x/);
  assert.equal(ctx.lock.held, 0);

  addMember(ctx, 'a@example.com', '100001');
  const rows = ctx.readTab_('Members');
  const openById = ctx.SpreadsheetApp.openById;
  ctx.SpreadsheetApp.openById = () => ({
    getSheetByName: (n) => {
      const s = openById().getSheetByName(n);
      return { ...s, getRange: (...a) => ({ ...s.getRange(...a), setValues: () => { throw new Error('write failed'); } }) };
    }
  });
  assert.throws(() => ctx.writeTab_('Members', rows.slice(1)), /write failed/);
  ctx.SpreadsheetApp.openById = openById;
  assert.equal(ctx.readTab_('Members').length, 2);

  ctx.writeTab_('Members', rows.slice(1));
  assert.equal(ctx.readTab_('Members').length, 1);
  assert.equal(ctx.readTab_('Members')[0].email, 'a@example.com');
  ctx.writeTab_('Members', []);
  assert.equal(ctx.readTab_('Members').length, 0);

  // Past the default 1000-row sheet
  ctx.writeTab_('AuditLog', new Array(999).fill({ action: 'X' }));
  ctx.audit_('a', 'LAST', '', {});
  assert.equal(ctx.readTab_('AuditLog').pop().action, 'LAST');
});

test('a disabled reward stays disabled when the sheet returns text and rules are saved again', () => {
  const ctx = createGasContext();
  const { admin } = login(ctx);
  ctx.writeTab_('Milestones', [{ id: 'm', points_required: 10, title: 'Off', active: 'FALSE', sort: 1 }]);
  const rules = ctx.adminGetRules(admin).data;
  assert.equal(rules.milestones[0].active, false);
  ctx.adminSaveRules(admin, [{ ...rules.milestones[0], active: 'FALSE' }], rules.levels);
  assert.equal(ctx.adminGetRules(admin).data.milestones[0].active, false);
});

test('consistency: 84 days from a Monday, streak and month share at week and month edges', () => {
  const ctx = createGasContext();
  const { member, memberId } = login(ctx);
  const log = (date, traded) => ctx.appendRow_('Journal', { id: date, member_id: memberId, local_date: date, traded });
  const homeAt = (t) => { ctx.setNowMs(ist(t)); return ctx.getHome(member).data; };
  const check = (h, first, last, future) => {
    assert.equal(h.consistencyDays.length, 84);
    assert.equal(h.consistencyDays[0].date, first);
    assert.equal(h.consistencyDays[83].date, last);
    assert.equal(new Date(first + 'T00:00:00Z').getUTCDay(), 1);
    assert.equal(h.consistencyDays.filter(d => d.status === 'future').length, future);
  };
  log('2026-11-30', true); log('2026-12-11', true); log('2026-12-12', false); log('2026-12-13', true);

  // Sunday 23:59 IST: last cell is today
  let h = homeAt('2026-12-13T23:59:00');
  check(h, '2026-09-21', '2026-12-13', 0);
  assert.equal(h.consistencyDays.slice(-3).map(d => d.status).join(), 'traded,no-trade,traded');
  assert.equal(h.currentStreak, 3);
  assert.equal(h.consistencyPct, 23); // 3 of 13

  // Monday 00:00 IST: new column, today open does not break the streak
  h = homeAt('2026-12-14T00:00:00');
  check(h, '2026-09-28', '2026-12-20', 6);
  assert.equal(h.consistencyDays[77].status, 'none');
  assert.equal(h.currentStreak, 3);
  // Tuesday: Monday missed, streak over
  assert.equal(homeAt('2026-12-15T09:00:00').currentStreak, 0);

  // Month edge: streak crosses it, month share starts again
  h = homeAt('2026-12-01T00:00:00');
  assert.equal(h.currentStreak, 1);
  assert.equal(h.consistencyPct, 0);
  log('2026-12-01', true);
  h = homeAt('2026-12-01T12:00:00');
  assert.equal(h.currentStreak, 2);
  assert.equal(h.consistencyPct, 100);

  // Streaks longer than a year are not cut off
  const start = Date.UTC(2025, 6, 1);
  ctx.writeTab_('Journal', Array.from({ length: 400 }, (_, i) => ({
    id: i, member_id: memberId, local_date: new Date(start + i * 86400000).toISOString().slice(0, 10), traded: true
  })));
  assert.equal(homeAt('2026-08-04T12:00:00').currentStreak, 400);
});

test('daily series: 0 for quiet days, null after today, negative adjustments lower the total', () => {
  const ctx = createGasContext();
  const { member, admin, memberId } = login(ctx);
  addLots(ctx, '2026-12-10', 10.1);
  ctx.adminAddPoints(admin, memberId, -4.05, 'Correction'); // booked on 13 Dec
  const h = ctx.getHome(member).data;
  const at = (d) => h.series[d - 1].dayPoints + '/' + h.series[d - 1].totalPoints;
  assert.equal(h.series.length, 31);
  assert.equal([at(9), at(10), at(11), at(13), at(14), at(31)].join(' '), '0/0 10.1/10.1 0/10.1 -4.05/6.05 null/null null/null');
  assert.equal(h.monthPoints, 6.05);
  assert.equal(ctx.dailySeries_('2027-02', {}, new Date(ist('2026-12-13T12:00:00'))).every(p => p.totalPoints === null), true);
});

test('a day with one bad lots row is skipped whole, so a partial total never replaces the stored one', () => {
  const ctx = createGasContext();
  const res = ctx.normalizeLotRows_([
    { mt5_id: '9990001', date: '2026-12-10', lots: '40' },
    { mt5_id: '9990001', date: '2026-12-10', lots: '' },
    { mt5_id: '9990001', date: '2026-12-11', lots: '5' }
  ]);
  assert.equal(res.errors.length, 1);
  assert.equal(res.rows.map(r => r.trade_date + ':' + r.lots).join(), '2026-12-11:5');
});

test('login codes go through Gmail first, with Brevo as the backup', () => {
  const calls = [];
  let code = 201;
  const options = { quota: 5, fetch: (url, o) => { calls.push({ url, o }); return { getResponseCode: () => code, getContentText: () => 'bad key' }; } };
  const ctx = createGasContext(options);
  const failures = () => ctx.readTab_('AuditLog').filter(a => a.action === 'EMAIL_SEND_FAILED').length;

  // No backup set up: unknown addresses get nothing once the Gmail quota is low
  ctx.requestOtp('outside@example.com', '123456');
  assert.equal(calls.length + ctx.sentEmails.length, 0);

  // Backup set up, Gmail works: Brevo is not called
  ctx.props.set('BREVO_API_KEY', 'k');
  ctx.props.set('MAIL_FROM', 'login@nitishfx.com');
  assert.equal(ctx.requestOtp('outside@example.com', '123456').ok, true);
  assert.equal(ctx.sentEmails.length, 1);
  assert.equal(calls.length, 0);

  // Gmail throws: logged, and Brevo delivers the code
  const gmailSend = ctx.GmailApp.sendEmail;
  ctx.GmailApp.sendEmail = () => { throw new Error('Gmail down'); };
  assert.equal(ctx.requestOtp('second@example.com', '123457').ok, true);
  assert.equal(calls.length, 1);
  assert.equal(failures(), 1);
  const mail = JSON.parse(calls[0].o.payload);
  assert.equal(mail.to[0].email, 'second@example.com');
  assert.equal(mail.sender.email, 'login@nitishfx.com');
  assert.match(mail.textContent, /\d{6}/);
  ctx.GmailApp.sendEmail = gmailSend;

  // Gmail quota used up: Brevo delivers. Both fail: reported as not sent.
  options.quota = 0;
  assert.equal(ctx.sendMail_('otp', 'third@example.com', 's', 'b'), true);
  assert.equal(calls.length, 2);
  code = 401;
  assert.equal(ctx.sendMail_('otp', 'fourth@example.com', 's', 'b'), false);
  assert.equal(failures(), 4);
  assert.equal(ctx.sentEmails.length, 1);
});

test('admin login: admin email alone starts it, nobody else can, and it is limited and logged', () => {
  const ctx = createGasContext();
  const lastCode = () => ctx.sentEmails.pop().body.match(/\d{6,8}/)[0];
  const actions = () => ctx.readTab_('AuditLog').map(a => a.action).join();
  let now = Date.parse('2026-12-13T10:00:00Z');
  const wait = (ms) => ctx.setNowMs(now += ms);
  wait(0);

  // Other emails without an MT5 ID get an error and no email, look-alikes included
  for (const e of ['member@example.com', 'xadmin@nitishfx.com', 'admin@nitishfx.com.evil.com', 'admin@nitishfx.com,a@evil.com']) {
    assert.equal(ctx.requestOtp(e, '').ok, false);
  }
  assert.equal(ctx.sentEmails.length, 0);

  // A member code never gives admin rights, even for the admin email
  ctx.requestOtp('admin@nitishfx.com', '1111111');
  const memberCode = lastCode();
  assert.equal(memberCode.length, 6);
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', memberCode).data.role, 'pending');

  // Five wrong codes kill the real one and leave a trace
  wait(61000);
  ctx.requestOtp(' Admin@NitishFX.com ', undefined);
  const dead = lastCode();
  assert.equal(dead.length, 8);
  const bad = dead === '00000000' ? '00000001' : '00000000';
  for (let i = 0; i < 5; i++) ctx.verifyOtp('admin@nitishfx.com', bad);
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', dead).code, 'OTP_EXPIRED');
  assert.match(actions(), /ADMIN_LOGIN_BLOCKED/);

  // The right code works once, is logged, and the session ends after 12 hours
  wait(61000);
  ctx.requestOtp('admin@nitishfx.com', '');
  const code = lastCode();
  const v = ctx.verifyOtp('admin@nitishfx.com', code);
  assert.equal(v.data.role, 'admin');
  assert.equal(ctx.verifyOtp('admin@nitishfx.com', code).ok, false);
  assert.match(actions(), /ADMIN_LOGIN$/);
  wait(11.9 * 3600000);
  assert.equal(ctx.adminOverview(v.data.token).ok, true);
  wait(0.2 * 3600000);
  assert.equal(ctx.adminOverview(v.data.token).code, 'UNAUTHORIZED');
});

test('every admin function refuses no token, a made-up token, and member or pending logins', () => {
  const ctx = createGasContext();
  const { member } = login(ctx);
  ctx.setNowMs(Date.parse('2026-12-13T12:00:00Z'));
  ctx.requestOtp('stranger@example.com', '1111111');
  const pending = ctx.verifyOtp('stranger@example.com', ctx.sentEmails.pop().body.match(/\d{6,8}/)[0]).data.token;
  const names = Object.keys(ctx).filter(k => /^admin/.test(k) && !/_$/.test(k) && typeof ctx[k] === 'function');
  assert.equal(names.length, 25);
  for (const n of names) {
    for (const t of [undefined, '', 'x'.repeat(73)]) assert.equal(ctx[n](t).code, 'UNAUTHORIZED', n);
    for (const t of [member, pending]) assert.equal(ctx[n](t).code, 'FORBIDDEN', n);
  }
});
