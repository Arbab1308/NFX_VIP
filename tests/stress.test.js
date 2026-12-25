const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function makeStressContext() {
  const tables = {};
  const cache = new Map();
  const grid = {};
  const files = new Map();
  let uuidCounter = 0;
  const nowMs = Date.parse('2026-12-13T10:00:00Z');
  const props = new Map(Object.entries({
    SHEET_ID: 'mock-sheet', OTP_PEPPER: 'pepper', ADMIN_EMAILS: 'admin@nitishfx.com'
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
        setValues: (vals) => { for (let i = 0; i < vals.length; i++) rows[r - 1 + i] = vals[i].slice(); }
        };
      },
      setFrozenRows: () => {}
    };
  }
  const ctx = {
    console,
    Date: class extends Date { constructor(...a) { super(a.length ? a[0] : nowMs); } static now() { return nowMs; } },
    tables, cache,
    Utilities: {
      base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: (bytes, mime) => ({ getBytes: () => bytes, getContentType: () => mime }),
      getUuid: () => 'u-' + (++uuidCounter) + '-' + crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_a, t) => Array.from(crypto.createHash('sha256').update(String(t)).digest()),
      formatDate: () => '2026-12-13T15:30:00+05:30'
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)) }) },
    SpreadsheetApp: { flush: () => {}, openById: () => ({ getSheetByName: makeSheet, insertSheet: makeSheet, getSheets: () => Object.keys(tables).map(makeSheet), deleteSheet: () => {} }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    CacheService: {
      getScriptCache: () => ({
        get: k => cache.get(k) ?? null,
        put: (k, v) => {
          const bytes = Buffer.byteLength(String(v), 'utf8');
          if (bytes > 100 * 1024) throw new Error(`CacheService 100KB limit exceeded: ${bytes} bytes for ${k}`);
          cache.set(k, String(v));
        },
        remove: k => cache.delete(k)
      })
    },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: () => {} },
    GmailApp: { sendEmail: () => {} },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200 }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'admin@nitishfx.com' }), getEffectiveUser: () => ({ getEmail: () => 'admin@nitishfx.com' }) },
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
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8'), ctx, { filename: file });
  }
  ctx.setupProject();
  return ctx;
}

test('5000-row CSV import & verification stress test vs 100KB CacheService limit', () => {
  const ctx = makeStressContext();
  ctx.writeTab_('Sessions', [{
    token_hash: ctx.sha256_('adm-tok-12345678901234567890pepper'),
    member_id: '', role: 'admin', email: 'admin@nitishfx.com', mt5_id: '',
    expires_at: '2026-12-20T00:00:00+05:30', created_at: '2026-12-13T00:00:00+05:30'
  }]);
  const tok = 'adm-tok-12345678901234567890';

  const lines = ['email,mt5_id,name,telegram_username,status'];
  const verLines = ['mt5_id', '9990001'];
  for (let i = 1; i <= 5000; i++) {
    const mt5 = String(1000000 + i);
    lines.push(`trader${i}@example.com,${mt5},राजेश्वर प्रसाद श्रीवास्तव कुमार ${i},tg_${i},active`);
    verLines.push(mt5);
  }
  const t0 = Date.now();
  const prevImp = ctx.adminPreviewImport(tok, lines.join('\n'));
  const t1 = Date.now();
  assert.equal(prevImp.ok, true, prevImp.message);
  const appImp = ctx.adminApplyImport(tok, prevImp.data.previewId);
  const t2 = Date.now();
  assert.equal(appImp.ok, true, appImp.message);
  assert.equal(appImp.data.added, 5000);

  const prevVer = ctx.adminPreviewVerification(tok, verLines.join('\n'), 'mt5_id');
  const t3 = Date.now();
  assert.equal(prevVer.ok, true, prevVer.message);
  const appVer = ctx.adminApplyVerification(tok, prevVer.data.previewId, false);
  const t4 = Date.now();
  assert.equal(appVer.ok, true, appVer.message);
  assert.equal(appVer.data.newlyVerified, 5000);
  console.log(`5000-row timings (ms): previewImp=${t1-t0}, applyImp=${t2-t1}, previewVer=${t3-t2}, applyVer=${t4-t3}`);
});
