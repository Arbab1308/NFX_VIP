function adminOverview(token) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;

  const members = readTab_('Members');
  const activeMembers = members.filter(function (m) { return m.status === 'active' && toBool_(m.verified); }).length;
  const pendingClaims = readTab_('Claims').filter(function (c) { return c.status === 'pending'; }).length;
  const today = istDate_();
  const todayJournals = readTab_('Journal').filter(function (j) { return String(j.local_date) === today; }).length;
  const emailQuotaLeft = MailApp.getRemainingDailyQuota();
  const emailSendFailures = readTab_('AuditLog').filter(function (a) {
    return a.action === 'EMAIL_SEND_FAILED';
  }).length;

  const uploads = readTab_('VerificationUploads').slice().sort(function (a, b) {
    return String(b.uploaded_at).localeCompare(String(a.uploaded_at));
  });
  const lastUpload = uploads[0] ? uploads[0].uploaded_at : '';

  const warnings = [];
  if (!lastUpload) {
    warnings.push('No daily verification file has been uploaded yet.');
  } else {
    const ageMs = Date.now() - Date.parse(lastUpload);
    if (ageMs > 2 * 86400000) warnings.push('Daily verification is more than 2 days old.');
  }

  const lastLotsAt = readTab_('Lots').reduce(function (mx, r) {
    return String(r.updated_at) > mx ? String(r.updated_at) : mx;
  }, '');
  if (!lastLotsAt) {
    warnings.push('No lots data has been uploaded yet.');
  } else if (Date.now() - Date.parse(lastLotsAt) > 2 * 86400000) {
    warnings.push('Lots data is more than 2 days old.');
  }

  return ok_({
    activeMembers: activeMembers,
    pendingClaims: pendingClaims,
    todayJournals: todayJournals,
    emailQuotaLeft: emailQuotaLeft,
    emailSendFailures: emailSendFailures,
    lastVerificationAt: lastUpload,
    lastLotsAt: lastLotsAt,
    warnings: warnings
  });
}

function filterMembers_(query, statusFilter) {
  const q = String(query || '').trim().toLowerCase();
  const st = String(statusFilter || 'all').toLowerCase();
  return readTab_('Members').filter(function (m) {
    if (st !== 'all' && m.status !== st) return false;
    if (!q) return true;
    return String(m.email).toLowerCase().indexOf(q) !== -1 ||
      String(m.name).toLowerCase().indexOf(q) !== -1 ||
      String(m.mt5_id).indexOf(q) !== -1;
  }).map(function (m) {
    return {
      memberId: m.member_id, email: m.email, mt5Id: m.mt5_id, name: m.name,
      telegramUsername: m.telegram_username, status: m.status, verified: toBool_(m.verified)
    };
  });
}

function adminExportMembers(token, query, statusFilter) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  return ok_({ items: filterMembers_(query, statusFilter) });
}

function adminListMembers(token, query, statusFilter, page) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const p = Math.max(1, Number(page) || 1);
  const filtered = filterMembers_(query, statusFilter);
  const perPage = 50;
  const total = filtered.length;
  const start = (p - 1) * perPage;
  const items = filtered.slice(start, start + perPage);

  return ok_({ items: items, total: total, page: p, totalPages: Math.max(1, Math.ceil(total / perPage)) });
}

function adminSaveMember(token, member) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  if (!member || typeof member !== 'object') return err_('INVALID_INPUT', 'Invalid member data.');

  const email = String(member.email || '').trim().toLowerCase();
  const mt5Id = String(member.mt5Id || '').trim();
  const name = String(member.name || '').trim();
  const tg = String(member.telegramUsername || '').trim();
  if (!isValidEmail_(email)) return err_('INVALID_EMAIL', 'Enter a valid email address.');
  if (!isValidMt5_(mt5Id)) return err_('INVALID_MT5', 'MT5 ID must be 5 to 12 digits.');

  return withLock_(function () {
    const all = readTab_('Members');
    const nowIso = istNow_();
    const id = member.memberId ? String(member.memberId) : '';

    const dup = all.find(function (m) {
      return m.member_id !== id && (String(m.email).toLowerCase() === email || String(m.mt5_id) === mt5Id);
    });
    if (dup) return err_('DUPLICATE', 'Another member already uses this email or MT5 ID.');

    if (id) {
      const idx = all.findIndex(function (m) { return m.member_id === id; });
      if (idx === -1) return err_('NOT_FOUND', 'Member not found.');
      all[idx].email = email;
      all[idx].mt5_id = mt5Id;
      all[idx].name = name;
      all[idx].telegram_username = tg;
      if (member.verified !== undefined) {
        all[idx].verified = Boolean(member.verified);
        all[idx].verified_at = member.verified ? (all[idx].verified_at || nowIso) : '';
      }
      all[idx].updated_at = nowIso;
      writeTab_('Members', all);
      audit_(auth.session.email, 'UPDATE_MEMBER', id, { email: email, mt5Id: mt5Id });
      return ok_({ memberId: id });
    }

    const newId = Utilities.getUuid();
    const verified = member.verified === true;
    appendRow_('Members', {
      member_id: newId, email: email, mt5_id: mt5Id, name: name, telegram_username: tg,
      status: 'active', leaderboard_opt_in: false, verified: verified,
      verified_at: verified ? nowIso : '', created_at: nowIso, updated_at: nowIso
    });
    audit_(auth.session.email, 'CREATE_MEMBER', newId, { email: email, mt5Id: mt5Id });
    return ok_({ memberId: newId });
  });
}

function adminSetStatus(token, memberId, status) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  if (status !== 'active' && status !== 'blocked') return err_('INVALID_STATUS', 'Status must be active or blocked.');

  return withLock_(function () {
    const all = readTab_('Members');
    const idx = all.findIndex(function (m) { return m.member_id === memberId; });
    if (idx === -1) return err_('NOT_FOUND', 'Member not found.');
    all[idx].status = status;
    all[idx].updated_at = istNow_();
    writeTab_('Members', all);

    if (status === 'blocked') {
      const sessions = readTab_('Sessions').filter(function (s) { return s.member_id !== memberId; });
      writeTab_('Sessions', sessions);
    }
    audit_(auth.session.email, 'SET_MEMBER_STATUS', memberId, { status: status });
    return ok_({ status: status });
  });
}

function adminListContent(token, kind) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const items = readTab_('Content').filter(function (c) {
    return !kind || c.kind === kind;
  }).sort(function (a, b) {
    return String(b.created_at).localeCompare(String(a.created_at));
  }).map(function (c) {
    return {
      id: c.id, kind: c.kind, title: c.title, body: c.body, link: c.link,
      imageId: c.image_id, imageUrl: driveImageUrl_(c.image_id), startsAt: c.starts_at, endsAt: c.ends_at,
      published: toBool_(c.published), pinned: toBool_(c.pinned), createdAt: c.created_at
    };
  });
  return ok_({ items: items });
}

// Returns the time as IST ISO, '' when blank, or null when it is not a valid time. No offset means IST.
function normalizeTime_(v) {
  let s = String(v || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) s += ':00+05:30';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return null;
  const ms = Date.parse(s);
  return isRealDate_(s.slice(0, 10)) && !isNaN(ms) ? istNow_(new Date(ms)) : null;
}

function adminSaveContent(token, item) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  if (!item || ['lesson', 'session', 'announcement', 'bonus'].indexOf(item.kind) === -1) {
    return err_('INVALID_KIND', 'Invalid content kind.');
  }
  const title = String(item.title || '').trim();
  if (!title) return err_('INVALID_TITLE', 'Title is required.');
  const link = String(item.link || '').trim();
  if (link && !/^https:\/\/.+/i.test(link)) return err_('INVALID_LINK', 'Link must start with https://');
  const startsAt = normalizeTime_(item.startsAt);
  const endsAt = normalizeTime_(item.endsAt);
  if (startsAt === null || endsAt === null) return err_('INVALID_TIME', 'Enter a valid date and time.');
  if (item.kind === 'session') {
    if (!startsAt || !endsAt) return err_('INVALID_TIME', 'A live session needs a start and an end time.');
    if (endsAt <= startsAt) return err_('INVALID_TIME', 'The session must end after it starts.');
  }

  return withLock_(function () {
    const all = readTab_('Content');
    const nowIso = istNow_();
    const pepper = prop_('OTP_PEPPER');
    const codeHash = item.attendanceCode ? sha256_(String(item.attendanceCode).trim() + pepper) : '';

    if (item.id) {
      const idx = all.findIndex(function (c) { return c.id === item.id; });
      if (idx === -1) return err_('NOT_FOUND', 'Content item not found.');
      all[idx].title = title;
      all[idx].body = String(item.body || '').trim();
      all[idx].link = link;
      all[idx].image_id = String(item.imageId || '');
      all[idx].starts_at = startsAt;
      all[idx].ends_at = endsAt;
      if (codeHash) all[idx].code_hash = codeHash;
      if (item.published !== undefined) all[idx].published = Boolean(item.published);
      all[idx].pinned = Boolean(item.pinned);
      all[idx].updated_at = nowIso;
      writeTab_('Content', all);
      audit_(auth.session.email, 'UPDATE_CONTENT', item.id, { kind: item.kind, title: title });
      return ok_({ id: item.id });
    }

    const id = Utilities.getUuid();
    appendRow_('Content', {
      id: id, kind: item.kind, title: title, body: String(item.body || '').trim(),
      link: link, image_id: String(item.imageId || ''), starts_at: startsAt,
      ends_at: endsAt, code_hash: codeHash, published: Boolean(item.published),
      pinned: Boolean(item.pinned), created_at: nowIso, updated_at: nowIso
    });
    audit_(auth.session.email, 'CREATE_CONTENT', id, { kind: item.kind, title: title });
    return ok_({ id: id });
  });
}

function adminPublish(token, id, published) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  return withLock_(function () {
    const all = readTab_('Content');
    const idx = all.findIndex(function (c) { return c.id === id; });
    if (idx === -1) return err_('NOT_FOUND', 'Content not found.');
    all[idx].published = Boolean(published);
    all[idx].updated_at = istNow_();
    writeTab_('Content', all);
    audit_(auth.session.email, published ? 'PUBLISH_CONTENT' : 'UNPUBLISH_CONTENT', id, {});
    return ok_({ published: Boolean(published) });
  });
}

function adminDeleteContent(token, id) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  return withLock_(function () {
    const kept = readTab_('Content').filter(function (c) { return c.id !== id; });
    writeTab_('Content', kept);
    audit_(auth.session.email, 'DELETE_CONTENT', id, {});
    return ok_({});
  });
}

function adminUploadImage(token, base64, mime) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowed.indexOf(mime) === -1) return err_('INVALID_IMAGE', 'Only JPG, PNG, or WebP images are allowed.');
  const bytes = Utilities.base64Decode(String(base64 || ''));
  if (bytes.length > 2 * 1024 * 1024) return err_('TOO_LARGE', 'Image must be 2 MB or smaller.');

  const folderId = prop_('DRIVE_FOLDER_ID');
  const folder = DriveApp.getFolderById(folderId);
  const ext = mime.split('/')[1];
  const file = folder.createFile(Utilities.newBlob(bytes, mime, 'announcement-' + Date.now() + '.' + ext));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    return err_('DRIVE_SHARING_BLOCKED', 'Workspace blocks public Drive links. Enable "Anyone with the link" sharing or host images externally.');
  }
  const fId = file.getId();
  audit_(auth.session.email, 'UPLOAD_IMAGE', fId, {});
  return ok_({ fileId: fId, url: driveImageUrl_(fId) });
}

function adminGetRules(token) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  return ok_({
    milestones: readTab_('Milestones').map(function (m) {
      m.active = toBool_(m.active);
      return m;
    }),
    levels: readTab_('Levels')
  });
}

function adminSaveRules(token, milestones, levels) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  if (!Array.isArray(milestones) || !Array.isArray(levels)) {
    return err_('INVALID_INPUT', 'Invalid rules payload.');
  }
  return withLock_(function () {
    const cleanMs = milestones.map(function (m, i) {
      return {
        id: m.id || ('m-' + Utilities.getUuid().slice(0, 8)),
        points_required: Math.max(0.01, round2_(m.points_required) || 100),
        title: String(m.title || '').trim() || 'Reward',
        description: String(m.description || '').trim(),
        active: m.active === undefined || toBool_(m.active),
        sort: i + 1
      };
    });
    const cleanLv = levels.map(function (l) {
      return { name: String(l.name || '').trim() || 'Level', lifetime_points: Math.max(0, Number(l.lifetime_points) || 0) };
    });
    writeTab_('Milestones', cleanMs);
    writeTab_('Levels', cleanLv);
    audit_(auth.session.email, 'SAVE_RULES', 'rules', {});
    return ok_({});
  });
}

function adminListClaims(token, statusFilter) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const membersById = {};
  readTab_('Members').forEach(function (m) { membersById[m.member_id] = m; });

  const items = readTab_('Claims').filter(function (c) {
    return !statusFilter || statusFilter === 'all' || c.status === statusFilter;
  }).sort(function (a, b) {
    return String(b.created_at).localeCompare(String(a.created_at));
  }).map(function (c) {
    const m = membersById[c.member_id] || {};
    return {
      id: c.id, monthKey: c.month_key, title: c.title_snapshot, status: c.status,
      adminNote: c.admin_note || '',
      hasProof: Boolean(c.proof_image_id),
      memberEmail: m.email || '', memberName: m.name || '',
      mt5Id: m.mt5_id || '', createdAt: c.created_at
    };
  });
  return ok_({ items: items });
}

function adminGetClaimProof(token, claimId) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const claim = readTab_('Claims').find(function (c) { return c.id === claimId; });
  if (!claim) return err_('NOT_FOUND', 'Claim not found.');
  if (!claim.proof_image_id) return err_('NOT_FOUND', 'This claim has no proof image.');
  try {
    const file = DriveApp.getFileById(claim.proof_image_id);
    if (file.isTrashed()) return err_('NOT_FOUND', 'The proof image was deleted from Drive.');
    const blob = file.getBlob();
    return ok_({ dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) });
  } catch (e) {
    console.error('Claim proof read failed:', e);
    return err_('NOT_FOUND', 'The proof image could not be opened in Drive.');
  }
}

const CLAIM_TRANSITIONS_ = {
  pending: ['approved', 'rejected', 'fulfilled'],
  approved: ['fulfilled', 'rejected']
};

function adminUpdateClaim(token, claimId, status, note) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  if (['approved', 'rejected', 'fulfilled'].indexOf(status) === -1) {
    return err_('INVALID_STATUS', 'Invalid claim status.');
  }
  const cleanNote = String(note || '').trim();
  if (status === 'rejected' && !cleanNote) {
    return err_('NOTE_REQUIRED', 'A decline reason is required when declining a claim.');
  }

  let mail = null;
  const res = withLock_(function () {
    const claims = readTab_('Claims');
    const idx = claims.findIndex(function (c) { return c.id === claimId; });
    if (idx === -1) return err_('NOT_FOUND', 'Claim not found.');
    const from = claims[idx].status;
    if ((CLAIM_TRANSITIONS_[from] || []).indexOf(status) === -1) {
      return err_('INVALID_TRANSITION', 'A claim that is ' + from + ' cannot be changed to ' + status + '.');
    }
    claims[idx].status = status;
    claims[idx].admin_note = cleanNote;
    claims[idx].updated_at = istNow_();
    writeTab_('Claims', claims);

    const m = readTab_('Members').find(function (x) { return x.member_id === claims[idx].member_id; });
    if (m && m.email) mail = { to: m.email, title: claims[idx].title_snapshot };
    audit_(auth.session.email, 'UPDATE_CLAIM', claimId, { status: status, note: cleanNote });
    return ok_({});
  });
  if (mail) sendClaimEmail_(mail.to, mail.title, status, cleanNote);
  return res;
}

function adminListActivity(token, memberId, monthKey) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const membersById = {};
  readTab_('Members').forEach(function (m) { membersById[m.member_id] = m; });

  const items = readTab_('Activity').filter(function (a) {
    if (a.type !== 'manual') return false;
    if (memberId && a.member_id !== memberId) return false;
    if (monthKey && String(a.month_key) !== monthKey) return false;
    return true;
  }).slice(-100).reverse().map(function (a) {
    const m = membersById[a.member_id] || {};
    return {
      id: a.id, memberId: a.member_id, memberLabel: (m.name || m.email || a.member_id) + ' (' + (m.mt5_id || '') + ')',
      type: a.type, points: round2_(a.points), localDate: a.local_date, monthKey: a.month_key,
      reason: a.ref_id, revokedAt: a.revoked_at, revokeReason: a.revoke_reason
    };
  });
  return ok_({ items: items });
}

function adminRevokeActivity(token, activityId, reason) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const r = String(reason || '').trim();
  if (!r) return err_('REASON_REQUIRED', 'Reason is required to revoke lots.');

  return withLock_(function () {
    const all = readTab_('Activity');
    const idx = all.findIndex(function (a) { return a.id === activityId; });
    if (idx === -1) return err_('NOT_FOUND', 'Activity row not found.');
    all[idx].revoked_at = istNow_();
    all[idx].revoked_by = auth.session.email;
    all[idx].revoke_reason = r;
    writeTab_('Activity', all);
    audit_(auth.session.email, 'REVOKE_ACTIVITY', activityId, { reason: r });
    return ok_({});
  });
}

function adminAddPoints(token, memberId, points, reason) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const pts = round2_(points);
  const r = String(reason || '').trim();
  if (!isFinite(pts) || pts === 0) return err_('INVALID_LOTS', 'Lots must be a non-zero number.');
  if (!r) return err_('REASON_REQUIRED', 'Reason is required.');

  return withLock_(function () {
    const member = readTab_('Members').find(function (m) { return m.member_id === memberId; });
    if (!member) return err_('NOT_FOUND', 'Member not found.');
    const now = new Date();
    const today = istDate_(now);
    const id = Utilities.getUuid();
    appendRow_('Activity', {
      id: id, member_id: memberId, type: 'manual', ref_id: r, points: pts,
      local_date: today, month_key: today.slice(0, 7), created_at: istNow_(now),
      revoked_at: '', revoked_by: '', revoke_reason: ''
    });
    audit_(auth.session.email, 'ADD_MANUAL_LOTS', memberId, { lots: pts, reason: r });
    return ok_({ id: id });
  });
}

function adminAuditLog(token, offset) {
  const auth = requireSession_(token, ['admin']);
  if (auth.error) return auth.error;
  const off = Math.max(0, Number(offset) || 0);
  const all = readTab_('AuditLog').slice().reverse();
  return ok_({ items: all.slice(off, off + 50), hasMore: off + 50 < all.length });
}
