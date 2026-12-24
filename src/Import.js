function cachePutLarge_(key, obj, ttl) {
  const json = JSON.stringify(obj);
  const chunkSize = 30000; // the 100 KB cache limit is in bytes, and Hindi text takes 3 bytes per character
  const count = Math.ceil(json.length / chunkSize);
  const cache = CacheService.getScriptCache();
  const entries = {};
  entries[key + ':n'] = String(count);
  for (let i = 0; i < count; i++) {
    entries[key + ':' + i] = json.slice(i * chunkSize, (i + 1) * chunkSize);
  }
  cache.putAll ? cache.putAll(entries, ttl) : Object.keys(entries).forEach(function (k) { cache.put(k, entries[k], ttl); });
}

function cacheGetLarge_(key) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key + ':n') || '0');
  if (!n) return null;
  let out = '';
  for (let i = 0; i < n; i++) {
    const part = cache.get(key + ':' + i);
    if (part === null) return null;
    out += part;
  }
  return JSON.parse(out);
}

function cacheRemoveLarge_(key) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key + ':n') || '0');
  for (let i = 0; i < n; i++) cache.remove(key + ':' + i);
  cache.remove(key + ':n');
}

function parseCsv_(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const s = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') { row.push(cell.trim()); cell = ''; }
      else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell.trim()); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return c !== ''; }); });
}

// Blank fields in a CSV item keep the member's current value.
function mergeImport_(cur, item) {
  const c = cur || { name: '', telegram_username: '', status: 'active' };
  return {
    email: item.email, mt5Id: item.mt5Id, name: item.name || String(c.name),
    telegramUsername: item.telegramUsername || String(c.telegram_username), status: item.status || c.status
  };
}

function countIds_(ids) {
  const counts = {};
  ids.forEach(function (id) { counts[id] = (counts[id] || 0) + 1; });
  return counts;
}

function adminPreviewImport(token, csvText) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const rows = parseCsv_(csvText);
  if (rows.length < 2) return err_('EMPTY_CSV', 'CSV must include a header row and at least one data row.');

  const hdr = rows[0].map(function (h) { return h.toLowerCase().trim(); });
  const idx = {
    email: hdr.indexOf('email'),
    mt5: hdr.indexOf('mt5_id'),
    name: hdr.indexOf('name'),
    tg: hdr.indexOf('telegram_username'),
    status: hdr.indexOf('status')
  };
  if (idx.email === -1 || idx.mt5 === -1) {
    return err_('MISSING_COLUMNS', 'CSV must include email and mt5_id columns.');
  }

  const existing = readTab_('Members');
  const byEmail = {};
  existing.forEach(function (m) { byEmail[String(m.email).toLowerCase()] = m; });

  const seenEmails = {};
  const parsed = [], added = [], changed = [], shownChanged = [], errors = [];
  let unchangedCount = 0;

  for (let r = 1; r < rows.length; r++) {
    const line = rows[r];
    const email = String(line[idx.email] || '').trim().toLowerCase();
    const mt5Id = String(line[idx.mt5] || '').trim();
    const name = idx.name !== -1 ? String(line[idx.name] || '').trim() : '';
    const tg = idx.tg !== -1 ? String(line[idx.tg] || '').trim() : '';
    const status = idx.status !== -1 && line[idx.status] ? String(line[idx.status]).trim().toLowerCase() : '';

    if (!isValidEmail_(email)) { errors.push('Row ' + (r + 1) + ': invalid email'); continue; }
    if (!isValidMt5_(mt5Id)) { errors.push('Row ' + (r + 1) + ': invalid MT5 ID'); continue; }
    if (status && status !== 'active' && status !== 'blocked') { errors.push('Row ' + (r + 1) + ': invalid status'); continue; }
    if (seenEmails[email]) { errors.push('Row ' + (r + 1) + ': duplicate email in CSV'); continue; }
    seenEmails[email] = true;

    parsed.push({ line: r + 1, item: { email: email, mt5Id: mt5Id, name: name, telegramUsername: tg, status: status } });
  }

  // MT5 IDs as they would stand after the import, so two members may swap IDs.
  const idCounts = countIds_(existing.filter(function (m) {
    return !seenEmails[String(m.email).toLowerCase()];
  }).map(function (m) { return String(m.mt5_id); }).concat(parsed.map(function (p) { return p.item.mt5Id; })));

  parsed.forEach(function (p) {
    const item = p.item;
    if (idCounts[item.mt5Id] > 1) {
      errors.push('Row ' + p.line + ': MT5 ID ' + item.mt5Id + ' is used by more than one member');
      return;
    }
    const cur = byEmail[item.email];
    const next = mergeImport_(cur, item);
    if (!cur) {
      added.push(next);
    } else if (String(cur.mt5_id) !== next.mt5Id || String(cur.name) !== next.name || String(cur.telegram_username) !== next.telegramUsername || cur.status !== next.status) {
      changed.push(item); // raw, so apply merges onto the row as it is then
      shownChanged.push(next);
    } else {
      unchangedCount++;
    }
  });

  const previewId = Utilities.getUuid();
  cachePutLarge_('imp:' + previewId, { added: added, changed: changed, errors: errors }, 900);
  return ok_({ previewId: previewId, added: added.slice(0, 100), changed: shownChanged.slice(0, 100), addedCount: added.length, changedCount: changed.length, unchangedCount: unchangedCount, errors: errors.slice(0, 100), errorCount: errors.length });
}

function adminApplyImport(token, previewId) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const data = cacheGetLarge_('imp:' + previewId);
  if (!data) return err_('PREVIEW_EXPIRED', 'Preview expired. Run preview again.');
  if (data.errors && data.errors.length > 0) return err_('HAS_ERRORS', 'Fix CSV errors before applying.');

  return withLock_(function () {
    const all = readTab_('Members');
    const byEmail = {};
    all.forEach(function (m, i) { byEmail[String(m.email).toLowerCase()] = i; });
    const nowIso = istNow_();

    data.changed.forEach(function (item) {
      const i = byEmail[item.email];
      if (i !== undefined) {
        const next = mergeImport_(all[i], item);
        all[i].mt5_id = next.mt5Id;
        all[i].name = next.name;
        all[i].telegram_username = next.telegramUsername;
        all[i].status = next.status;
        all[i].updated_at = nowIso;
      }
    });
    data.added.forEach(function (item) {
      if (byEmail[item.email] === undefined) {
        all.push({
          member_id: Utilities.getUuid(), email: item.email, mt5_id: item.mt5Id,
          name: item.name, telegram_username: item.telegramUsername, status: item.status,
          leaderboard_opt_in: false, verified: false, verified_at: '',
          created_at: nowIso, updated_at: nowIso
        });
      }
    });

    const idCounts = countIds_(all.map(function (m) { return String(m.mt5_id); }));
    const clash = data.added.concat(data.changed).find(function (item) { return idCounts[item.mt5Id] > 1; });
    if (clash) return err_('DUPLICATE', 'MT5 ID ' + clash.mt5Id + ' is now used by another member. Run preview again.');

    writeTab_('Members', all);
    cacheRemoveLarge_('imp:' + previewId);
    audit_(auth.session.email, 'APPLY_IMPORT', previewId, { added: data.added.length, changed: data.changed.length });
    return ok_({ added: data.added.length, changed: data.changed.length });
  });
}

function adminPreviewVerification(token, csvText, columnName) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const rows = parseCsv_(csvText);
  if (rows.length < 2) return err_('EMPTY_FILE', 'Verification CSV is empty.');

  const hdr = rows[0];
  let colIdx = hdr.indexOf(columnName);
  if (colIdx === -1) {
    colIdx = hdr.findIndex(function (h) { return /mt5/i.test(h); });
  }
  if (colIdx === -1) colIdx = 0;

  const idSet = {};
  const errors = [];
  for (let r = 1; r < rows.length; r++) {
    const val = String(rows[r][colIdx] || '').trim();
    if (!val) continue;
    if (!isValidMt5_(val)) errors.push('Row ' + (r + 1) + ': invalid MT5 ID "' + val + '"');
    else idSet[val] = true;
  }

  const validIds = Object.keys(idSet);
  if (validIds.length === 0) return err_('EMPTY_FILE', 'No valid MT5 IDs found in the file.');

  const members = readTab_('Members');
  const knownMt5 = {};
  const newlyVerified = [];
  const willLoseAccess = [];
  let currentlyVerifiedCount = 0;

  members.forEach(function (m) {
    const id = String(m.mt5_id || '');
    knownMt5[id] = true;
    const isVer = toBool_(m.verified);
    if (isVer) currentlyVerifiedCount += 1;
    const inFile = Boolean(idSet[id]);
    if (inFile && !isVer) {
      newlyVerified.push({ memberId: m.member_id, name: m.name || m.email, mt5Id: id });
    } else if (!inFile && isVer) {
      willLoseAccess.push({ memberId: m.member_id, name: m.name || m.email, email: m.email, mt5Id: id });
    }
  });

  const unknownIds = validIds.filter(function (id) { return !knownMt5[id]; });
  const requiresSecondConfirm = currentlyVerifiedCount > 0 && (willLoseAccess.length / currentlyVerifiedCount) > 0.3;

  const previewId = Utilities.getUuid();
  cachePutLarge_('ver:' + previewId, {
    idSet: idSet, rowCount: validIds.length, newlyVerifiedCount: newlyVerified.length,
    removedCount: willLoseAccess.length, requiresSecondConfirm: requiresSecondConfirm, errors: errors
  }, 900);

  return ok_({
    previewId: previewId,
    headers: hdr,
    rowCount: validIds.length,
    newlyVerified: newlyVerified.slice(0, 100),
    newlyVerifiedCount: newlyVerified.length,
    willLoseAccess: willLoseAccess.slice(0, 100),
    willLoseAccessCount: willLoseAccess.length,
    unknownIds: unknownIds.slice(0, 100),
    unknownCount: unknownIds.length,
    requiresSecondConfirm: requiresSecondConfirm,
    errors: errors.slice(0, 100)
  });
}

function adminApplyVerification(token, previewId, confirmedSecond) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const data = cacheGetLarge_('ver:' + previewId);
  if (!data) return err_('PREVIEW_EXPIRED', 'Verification preview expired. Run preview again.');
  if (data.requiresSecondConfirm && confirmedSecond !== true) {
    return err_('CONFIRM_REQUIRED', 'More than 30% of verified members will lose access. Second confirmation required.');
  }

  return withLock_(function () {
    const all = readTab_('Members');
    const nowIso = istNow_();
    let newlyVer = 0;
    let removed = 0;

    for (let i = 0; i < all.length; i++) {
      const inFile = Boolean(data.idSet[String(all[i].mt5_id || '')]);
      const wasVer = toBool_(all[i].verified);
      if (inFile && !wasVer) {
        all[i].verified = true;
        all[i].verified_at = nowIso;
        all[i].updated_at = nowIso;
        newlyVer += 1;
      } else if (!inFile && wasVer) {
        all[i].verified = false;
        all[i].updated_at = nowIso;
        removed += 1;
      }
    }

    writeTab_('Members', all);
    appendRow_('VerificationUploads', {
      id: previewId, uploaded_at: nowIso, actor_email: auth.session.email,
      row_count: data.rowCount, newly_verified: newlyVer, removed: removed
    });
    audit_(auth.session.email, 'APPLY_VERIFICATION', previewId, { newlyVerified: newlyVer, removed: removed });
    cacheRemoveLarge_('ver:' + previewId);
    return ok_({ newlyVerified: newlyVer, removed: removed });
  });
}

// ---- Lots import (CSV now, CRM webhook later) ----
// A file holds lots per MT5 ID per trade date. Several rows for the same MT5 ID and date are added up,
// and that daily total replaces any total already stored for the pair, so re-uploading a file is safe.

function parseTradeDate_(v) {
  const s = String(v || '').trim();
  let iso = '';
  let m = /^(\d{4})([-.\/])(\d{2})\2(\d{2})(?!\d)/.exec(s); // a time may follow
  if (m) iso = m[1] + '-' + m[3] + '-' + m[4];
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s); // DD/MM/YYYY
  if (m) iso = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return iso && isRealDate_(iso) ? iso : '';
}

function normalizeLotRows_(rows) {
  const totals = {};
  const errors = [];
  const badKeys = {}; // a day with one bad row is skipped whole: a partial total must not replace the stored one
  rows.forEach(function (r, i) {
    const label = 'Row ' + (r.line || i + 1) + ': ';
    const mt5 = String(r.mt5_id || '').trim();
    const date = parseTradeDate_(r.date);
    const lotsText = r.lots === undefined || r.lots === null ? '' : String(r.lots).trim();
    // Commas only as thousands separators: "1,5" must not be read as 15.
    const lots = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(lotsText) ? lotsText.replace(/,/g, '') : lotsText);
    if (!isValidMt5_(mt5)) return errors.push(label + 'invalid MT5 ID "' + mt5 + '"');
    if (!date) return errors.push(label + 'invalid date "' + r.date + '" (use YYYY-MM-DD, YYYY.MM.DD or DD/MM/YYYY)');
    const key = mt5 + '|' + date;
    if (!lotsText || !isFinite(lots) || lots < 0 || lots > 100000) {
      badKeys[key] = true;
      return errors.push(label + (lotsText ? 'invalid lots "' + r.lots + '"' : 'lots is missing'));
    }
    totals[key] = round2_((totals[key] || 0) + lots);
  });
  return {
    rows: Object.keys(totals).filter(function (k) { return !badKeys[k]; }).map(function (k) {
      const p = k.split('|');
      return { mt5_id: p[0], trade_date: p[1], lots: totals[k] };
    }),
    errors: errors
  };
}

function upsertLots_(rows, source) {
  return withLock_(function () {
    const now = istNow_();
    const all = readTab_('Lots');
    const idx = {};
    all.forEach(function (r, i) { idx[r.mt5_id + '|' + r.trade_date] = i; });
    let added = 0;
    let updated = 0;
    rows.forEach(function (r) {
      const key = r.mt5_id + '|' + r.trade_date;
      const row = {
        id: idx[key] !== undefined ? all[idx[key]].id : Utilities.getUuid(),
        mt5_id: r.mt5_id, trade_date: r.trade_date, month_key: r.trade_date.slice(0, 7),
        lots: r.lots, source: source, updated_at: now
      };
      if (idx[key] !== undefined) { all[idx[key]] = row; updated++; } else { idx[key] = all.length; all.push(row); added++; }
    });
    writeTab_('Lots', all);
    return { added: added, updated: updated };
  });
}

function adminPreviewLots(token, csvText) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const rows = parseCsv_(csvText);
  if (rows.length < 2) return err_('EMPTY_FILE', 'Lots CSV is empty.');
  const hdr = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const col = function (re) { return hdr.findIndex(function (h) { return re.test(h); }); };
  const iMt5 = col(/mt5|login|account/);
  const iDate = col(/date|day/);
  const iLots = col(/lot|volume/);
  if (iMt5 === -1 || iDate === -1 || iLots === -1) {
    return err_('MISSING_COLUMNS', 'CSV needs columns for MT5 ID, date and lots (for example: mt5_id, date, lots).');
  }
  const parsed = normalizeLotRows_(rows.slice(1).map(function (r, i) {
    return { line: i + 2, mt5_id: r[iMt5], date: r[iDate], lots: r[iLots] };
  }));
  if (!parsed.rows.length) return err_('EMPTY_FILE', 'No valid rows found. ' + parsed.errors.slice(0, 3).join(' '));

  const known = {};
  readTab_('Members').forEach(function (m) { known[String(m.mt5_id)] = m.name || m.email; });
  const perMt5 = {};
  let total = 0;
  parsed.rows.forEach(function (r) { perMt5[r.mt5_id] = round2_((perMt5[r.mt5_id] || 0) + r.lots); total += r.lots; });
  const unknown = Object.keys(perMt5).filter(function (id) { return !known[id]; });

  const previewId = Utilities.getUuid();
  cachePutLarge_('lots:' + previewId, { rows: parsed.rows }, 900);
  return ok_({
    previewId: previewId,
    rowCount: parsed.rows.length,
    accountCount: Object.keys(perMt5).length,
    totalLots: round2_(total),
    unknownIds: unknown.slice(0, 100),
    unknownCount: unknown.length,
    accounts: Object.keys(perMt5).slice(0, 100).map(function (id) {
      return { mt5Id: id, name: known[id] || '', lots: perMt5[id] };
    }),
    errors: parsed.errors.slice(0, 100),
    errorCount: parsed.errors.length
  });
}

function adminApplyLots(token, previewId) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const data = cacheGetLarge_('lots:' + previewId);
  if (!data) return err_('PREVIEW_EXPIRED', 'Lots preview expired. Run preview again.');
  const res = upsertLots_(data.rows, 'csv');
  cacheRemoveLarge_('lots:' + previewId);
  audit_(auth.session.email, 'IMPORT_LOTS', previewId, res);
  return ok_(res);
}
