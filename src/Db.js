const TZ_ = 'Asia/Kolkata';

const SCHEMA_ = {
  Members: ['member_id', 'email', 'mt5_id', 'name', 'telegram_username', 'status', 'leaderboard_opt_in', 'verified', 'verified_at', 'created_at', 'updated_at', 'phone', 'broker'],
  Sessions: ['token_hash', 'member_id', 'role', 'email', 'mt5_id', 'expires_at', 'created_at'],
  Journal: ['id', 'member_id', 'local_date', 'traded', 'setup_or_reason', 'risk_percent', 'followed_plan', 'learned', 'created_at'],
  Reviews: ['id', 'member_id', 'week_key', 'went_well', 'to_improve', 'created_at'],
  Activity: ['id', 'member_id', 'type', 'ref_id', 'points', 'local_date', 'month_key', 'created_at', 'revoked_at', 'revoked_by', 'revoke_reason'],
  Content: ['id', 'kind', 'title', 'body', 'link', 'image_id', 'starts_at', 'ends_at', 'code_hash', 'published', 'pinned', 'created_at', 'updated_at'],
  Milestones: ['id', 'points_required', 'title', 'description', 'active', 'sort'],
  Levels: ['name', 'lifetime_points'],
  Claims: ['id', 'member_id', 'month_key', 'milestone_id', 'title_snapshot', 'status', 'admin_note', 'created_at', 'updated_at', 'proof_image_id'],
  Lots: ['id', 'mt5_id', 'trade_date', 'month_key', 'lots', 'source', 'updated_at'],
  VerificationUploads: ['id', 'uploaded_at', 'actor_email', 'row_count', 'newly_verified', 'removed'],
  AuditLog: ['at', 'actor_email', 'action', 'target_id', 'details_json']
};

function ok_(data) {
  return { ok: true, data: data === undefined ? {} : data };
}

function err_(code, message) {
  return { ok: false, code: String(code || 'ERROR'), message: String(message || 'Something went wrong.') };
}

function prop_(key, fallback) {
  const v = PropertiesService.getScriptProperties().getProperty(key);
  return v !== null && v !== undefined && v !== '' ? v : (fallback || '');
}

function ss_() {
  const id = prop_('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not configured.');
  return SpreadsheetApp.openById(id);
}

function escapeFormula_(val) {
  if (typeof val !== 'string') return val;
  if (/^[=+\-@]/.test(val)) return "'" + val;
  return val;
}

function unescapeFormula_(val) {
  if (typeof val === 'string' && /^'[=+\-@]/.test(val)) return val.slice(1);
  return val;
}

function toBool_(v) {
  return v === true || v === 'TRUE' || v === 'true';
}

function istNow_(d) {
  return Utilities.formatDate(d || new Date(), TZ_, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function istDate_(d) {
  return Utilities.formatDate(d || new Date(), TZ_, 'yyyy-MM-dd');
}

function istMonth_(d) {
  return Utilities.formatDate(d || new Date(), TZ_, 'yyyy-MM');
}

function istWeekKey_(d) {
  // Monday-to-Sunday week key in Asia/Kolkata: YYYY-MM-DD of that Monday
  const date = d || new Date();
  const ymd = istDate_(date);
  const parts = ymd.split('-');
  const utc = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  const day = utc.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diff);
  return utc.toISOString().slice(0, 10);
}

function sha256_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const u = b < 0 ? b + 256 : b;
    return (u < 16 ? '0' : '') + u.toString(16);
  }).join('');
}

// True only for a real calendar day in YYYY-MM-DD form (Date.parse rolls 31 Feb over to March).
function isRealDate_(ymd) {
  const p = String(ymd).split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

// Re-entrant: only the outermost call takes and releases the script lock.
let lockDepth_ = 0;

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (lockDepth_ === 0) lock.waitLock(15000);
  lockDepth_++;
  try {
    return fn();
  } finally {
    lockDepth_--;
    if (lockDepth_ === 0) {
      // Sheet writes are buffered: push them out before another execution can read.
      try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
    }
  }
}

function readTab_(name) {
  const cols = SCHEMA_[name];
  if (!cols) throw new Error('Unknown tab: ' + name);
  const sheet = ss_().getSheetByName(name);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, cols.length).getValues();
  return values.map(function (row) {
    const obj = {};
    for (let i = 0; i < cols.length; i++) {
      let v = row[i];
      if (v instanceof Date) v = istNow_(v);
      else v = unescapeFormula_(v);
      obj[cols[i]] = v;
    }
    return obj;
  });
}

function sheet_(name) {
  const book = ss_();
  let sheet = book.getSheetByName(name);
  if (!sheet) {
    sheet = book.insertSheet(name);
    const cols = SCHEMA_[name];
    const header = sheet.getRange(1, 1, 1, cols.length);
    header.setNumberFormat('@');
    header.setValues([cols]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureRows_(sheet, count) {
  const max = sheet.getMaxRows();
  if (max < count) sheet.insertRowsAfter(max, count - max);
}

// Callers hold withLock_. New rows go in before old ones are cleared, so a failed write never empties the tab.
function writeTab_(name, rows) {
  const cols = SCHEMA_[name];
  if (!cols) throw new Error('Unknown tab: ' + name);
  const sheet = sheet_(name);
  const matrix = [cols];
  for (let r = 0; r < rows.length; r++) {
    const item = rows[r];
    matrix.push(cols.map(function (c) {
      const v = item[c];
      return v === undefined || v === null ? '' : escapeFormula_(v);
    }));
  }
  const oldLast = sheet.getLastRow();
  ensureRows_(sheet, matrix.length);
  const range = sheet.getRange(1, 1, matrix.length, cols.length);
  range.setNumberFormat('@');
  range.setValues(matrix);
  if (oldLast > matrix.length) {
    sheet.getRange(matrix.length + 1, 1, oldLast - matrix.length, sheet.getLastColumn()).clearContent();
  }
  sheet.setFrozenRows(1);
}

function appendRow_(name, obj) {
  const cols = SCHEMA_[name];
  if (!cols) throw new Error('Unknown tab: ' + name);
  const row = cols.map(function (c) {
    const v = obj[c];
    return v === undefined || v === null ? '' : escapeFormula_(v);
  });
  withLock_(function () {
    const sheet = sheet_(name);
    const nextRow = sheet.getLastRow() + 1;
    ensureRows_(sheet, nextRow);
    const range = sheet.getRange(nextRow, 1, 1, cols.length);
    range.setNumberFormat('@');
    range.setValues([row]);
  });
}

function audit_(actorEmail, action, targetId, details) {
  appendRow_('AuditLog', {
    at: istNow_(),
    actor_email: String(actorEmail || ''),
    action: String(action || ''),
    target_id: String(targetId || ''),
    details_json: JSON.stringify(details || {})
  });
}
