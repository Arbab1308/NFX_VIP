function cachePutLarge_(key, obj, ttl) {
  const json = JSON.stringify(obj);
  const chunkSize = 80000;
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
  const added = [], changed = [], unchanged = [], errors = [];

  for (let r = 1; r < rows.length; r++) {
    const line = rows[r];
    const email = String(line[idx.email] || '').trim().toLowerCase();
    const mt5Id = String(line[idx.mt5] || '').trim();
    const name = idx.name !== -1 ? String(line[idx.name] || '').trim() : '';
    const tg = idx.tg !== -1 ? String(line[idx.tg] || '').trim() : '';
    const status = idx.status !== -1 && line[idx.status] ? String(line[idx.status]).trim().toLowerCase() : 'active';

    if (!isValidEmail_(email)) { errors.push('Row ' + (r + 1) + ': invalid email'); continue; }
    if (!isValidMt5_(mt5Id)) { errors.push('Row ' + (r + 1) + ': invalid MT5 ID'); continue; }
    if (status !== 'active' && status !== 'blocked') { errors.push('Row ' + (r + 1) + ': invalid status'); continue; }
    if (seenEmails[email]) { errors.push('Row ' + (r + 1) + ': duplicate email in CSV'); continue; }
    seenEmails[email] = true;

    const item = { email: email, mt5Id: mt5Id, name: name, telegramUsername: tg, status: status };
    const cur = byEmail[email];
    if (!cur) {
      added.push(item);
    } else if (String(cur.mt5_id) !== mt5Id || String(cur.name) !== name || String(cur.telegram_username) !== tg || cur.status !== status) {
      changed.push(item);
    } else {
      unchanged.push(item);
    }
  }

  const previewId = Utilities.getUuid();
  cachePutLarge_('imp:' + previewId, { added: added, changed: changed, errors: errors }, 900);
  return ok_({ previewId: previewId, added: added.slice(0, 100), changed: changed.slice(0, 100), addedCount: added.length, changedCount: changed.length, unchangedCount: unchanged.length, errors: errors.slice(0, 100), errorCount: errors.length });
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
        all[i].mt5_id = item.mt5Id;
        all[i].name = item.name;
        all[i].telegram_username = item.telegramUsername;
        all[i].status = item.status;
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
