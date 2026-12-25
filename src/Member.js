function monthLabel_(monthKey) {
  const parts = String(monthKey).split('-');
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, 1));
  return Utilities.formatDate(d, 'UTC', 'MMMM yyyy');
}

function safeHttps_(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  return /^https:\/\/.+/i.test(s) ? s : '';
}

function driveImageUrl_(fileId) {
  return fileId ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fileId) + '&sz=w1600' : '';
}

function getHome(token) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const m = auth.member;
  const now = new Date();
  const monthKey = istMonth_(now);
  const today = istDate_(now);

  const pts = memberPoints_(m.member_id, monthKey);
  const level = currentLevel_(pts.lifetimePoints);
  const milestones = readTab_('Milestones');
  const claims = readTab_('Claims').filter(function (c) { return c.member_id === m.member_id; });
  const mStates = milestoneStates_(pts.monthPoints, milestones, claims, monthKey, true);
  const daysLeft = daysLeftInMonth_(monthKey, now);

  const nextM = mStates.find(function (x) { return x.remaining > 0; });
  const timeText = daysLeft === 0 ? 'Last day of the month.' : daysLeft + (daysLeft === 1 ? ' day left.' : ' days left.');
  const nextText = nextM
    ? nextM.remaining + ' lots to ' + nextM.title + '. ' + timeText
    : 'All milestones reached this month.';

  // Build 84-day (12-week) consistency grid + current streak from the days this account has lots on
  const traded = {};
  readTab_('Lots').forEach(function (r) {
    if (String(r.mt5_id) === String(m.mt5_id) && Number(r.lots) > 0) traded[String(r.trade_date)] = true;
  });
  const todayParts = today.split('-');
  const todayUtc = new Date(Date.UTC(Number(todayParts[0]), Number(todayParts[1]) - 1, Number(todayParts[2])));
  const dow = todayUtc.getUTCDay(); // 0=Sun..6=Sat
  const padAfter = dow === 0 ? 0 : 7 - dow; // align grid columns Mon..Sun
  const totalCells = 84;
  const consistencyDays = [];
  for (let offset = totalCells - 1 - padAfter; offset >= -padAfter; offset--) {
    const d = new Date(todayUtc.getTime() - offset * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const status = iso > today ? 'future' : (traded[iso] ? 'traded' : 'none');
    consistencyDays.push({ date: iso, status: status });
  }
  let currentStreak = 0;
  for (let k = 0; ; k++) {
    const d = new Date(todayUtc.getTime() - k * 86400000);
    const iso = d.toISOString().slice(0, 10);
    if (traded[iso]) currentStreak++;
    else if (k > 0 && d.getUTCDay() % 6 !== 0) break; // the market is closed at weekends
  }
  const daysTraded = Object.keys(traded).filter(function (d) { return d.slice(0, 7) === monthKey && d <= today; }).length;

  const announcements = readTab_('Content').filter(function (c) {
    return c.kind === 'announcement' && toBool_(c.published);
  }).sort(function (a, b) {
    const pinDiff = (toBool_(b.pinned) ? 1 : 0) - (toBool_(a.pinned) ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return String(b.created_at).localeCompare(String(a.created_at));
  });

  const latest = announcements[0] ? {
    id: announcements[0].id,
    title: announcements[0].title,
    pinned: toBool_(announcements[0].pinned),
    createdAt: announcements[0].created_at
  } : null;

  const activeBonuses = readTab_('Content').filter(function (c) {
    return c.kind === 'bonus' && toBool_(c.published);
  }).sort(function (a, b) {
    const pinDiff = (toBool_(b.pinned) ? 1 : 0) - (toBool_(a.pinned) ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return String(b.created_at).localeCompare(String(a.created_at));
  }).map(function (c) {
    return {
      id: c.id,
      title: c.title,
      body: c.body,
      link: safeHttps_(c.link),
      imageUrl: driveImageUrl_(c.image_id),
      pinned: toBool_(c.pinned)
    };
  });

  return ok_({
    member: {
      name: m.name || m.email,
      mt5Id: m.mt5_id,
      level: level,
      optIn: toBool_(m.leaderboard_opt_in),
      phone: String(m.phone || ''),
      broker: String(m.broker || ''),
      needsProfileSetup: !String(m.phone || '').trim() || !String(m.broker || '').trim()
    },
    monthKey: monthKey,
    monthName: monthLabel_(monthKey),
    monthPoints: pts.monthPoints,
    lifetimePoints: pts.lifetimePoints,
    daysLeft: daysLeft,
    nextMilestoneText: nextText,
    series: dailySeries_(monthKey, pts.dailyMap, now),
    consistencyDays: consistencyDays,
    daysTraded: daysTraded,
    currentStreak: currentStreak,
    milestones: mStates,
    activeBonuses: activeBonuses,
    latestAnnouncement: latest
  });
}

function prevMonthKey_(monthKey) {
  const p = monthKey.split('-');
  let y = Number(p[0]);
  let m = Number(p[1]) - 1;
  if (m < 1) { m = 12; y -= 1; }
  return y + '-' + (m < 10 ? '0' + m : String(m));
}

function getRewards(token) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const memberId = auth.member.member_id;
  const now = new Date();
  const curMk = istMonth_(now);
  const prevMk = prevMonthKey_(curMk);
  const milestones = readTab_('Milestones');
  const claims = readTab_('Claims').filter(function (c) { return c.member_id === memberId; });

  const curPts = memberPoints_(memberId, curMk).monthPoints;
  const claimable = milestoneStates_(curPts, milestones, claims, curMk, true).map(function (s) {
    s.monthKey = curMk;
    return s;
  });

  if (canClaimMonth_(prevMk, now)) {
    const prevPts = memberPoints_(memberId, prevMk).monthPoints;
    milestoneStates_(prevPts, milestones, claims, prevMk, true).forEach(function (s) {
      if (s.state === 'ready') {
        s.monthKey = prevMk;
        claimable.push(s);
      }
    });
  }

  const history = claims.slice().sort(function (a, b) {
    return String(b.created_at).localeCompare(String(a.created_at));
  }).map(function (c) {
    return {
      id: c.id, monthKey: c.month_key, title: c.title_snapshot,
      status: c.status === 'fulfilled' ? 'received' : c.status,
      adminNote: c.admin_note || '', createdAt: c.created_at
    };
  });

  return ok_({
    currentMonthKey: curMk,
    prevMonthKey: prevMk,
    prevClaimDeadline: claimDeadlineDate_(prevMk),
    claimable: claimable,
    claims: history
  });
}

function saveClaimProof_(base64, mime) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowed.indexOf(mime) === -1) return { error: err_('INVALID_IMAGE', 'Only JPG, PNG, or WebP images are allowed.') };
  const bytes = Utilities.base64Decode(String(base64 || ''));
  if (bytes.length > 2 * 1024 * 1024) return { error: err_('TOO_LARGE', 'Proof image must be 2 MB or smaller.') };
  const folderId = prop_('DRIVE_FOLDER_ID');
  const folder = DriveApp.getFolderById(folderId);
  const ext = mime.split('/')[1];
  const file = folder.createFile(Utilities.newBlob(bytes, mime, 'claim-proof-' + Date.now() + '.' + ext));
  return { fileId: file.getId() };
}

function trashClaimProof_(fileId) {
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch (e) {
    console.error('Could not trash unused claim proof ' + fileId + ':', e);
  }
}

function checkClaim_(memberId, monthKey, milestoneId) {
  if (!canClaimMonth_(monthKey)) {
    return { error: err_('CLAIM_CLOSED', 'Claims for ' + monthKey + ' are closed.') };
  }
  const ms = readTab_('Milestones').find(function (m) {
    return m.id === milestoneId && toBool_(m.active);
  });
  if (!ms) return { error: err_('NOT_FOUND', 'Milestone not found.') };

  if (memberPoints_(memberId, monthKey).monthPoints < Number(ms.points_required)) {
    return { error: err_('NOT_ENOUGH_POINTS', 'You need ' + ms.points_required + ' lots this month to claim this reward.') };
  }

  // A declined claim may be sent again as a new row.
  const dup = readTab_('Claims').some(function (c) {
    return c.member_id === memberId && String(c.month_key) === String(monthKey) &&
      c.milestone_id === milestoneId && c.status !== 'rejected';
  });
  if (dup) return { error: err_('DUPLICATE', 'Already claimed for this month.') };
  return { milestone: ms };
}

function claimReward(token, monthKey, milestoneId, proofBase64, proofMime) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const memberId = auth.member.member_id;
  const pre = checkClaim_(memberId, monthKey, milestoneId);
  if (pre.error) return pre.error;

  let proofId = '';
  if (proofBase64 && proofMime) {
    const up = saveClaimProof_(proofBase64, proofMime);
    if (up.error) return up.error;
    proofId = up.fileId;
  }

  let saved = false;
  let res;
  try {
    res = withLock_(function () {
      const chk = checkClaim_(memberId, monthKey, milestoneId);
      if (chk.error) return chk.error;

      const nowIso = istNow_();
      const claim = {
        id: Utilities.getUuid(),
        member_id: memberId,
        month_key: monthKey,
        milestone_id: milestoneId,
        title_snapshot: chk.milestone.title,
        status: 'pending',
        admin_note: '',
        proof_image_id: proofId,
        created_at: nowIso,
        updated_at: nowIso
      };
      appendRow_('Claims', claim);
      saved = true;
      return ok_({ claim: claim });
    });
  } finally {
    if (proofId && !saved) trashClaimProof_(proofId);
  }
  if (res.ok) {
    sendTelegramAlert_('New reward claim: ' + (auth.member.name || auth.member.email) + ' (' + auth.member.mt5_id + ') — ' + res.data.claim.title_snapshot + ' (' + monthKey + ')' + (proofId ? ' [Proof attached]' : ''));
  }
  return res;
}

function getLeaderboard(token) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const monthKey = istMonth_();
  const members = readTab_('Members');
  const lotsByMt5 = lotsTotals_(monthKey);
  const manualByMember = manualTotals_(monthKey);

  const rows = members.filter(function (m) {
    return m.status === 'active' && toBool_(m.verified) && toBool_(m.leaderboard_opt_in);
  }).map(function (m) {
    const mt5 = String(m.mt5_id || '');
    return {
      memberId: m.member_id,
      mt5Masked: '••••••' + mt5.slice(-2),
      points: memberPoints_(m.member_id, monthKey, members, lotsByMt5, manualByMember).monthPoints,
      isMe: m.member_id === auth.member.member_id
    };
  }).sort(function (a, b) {
    return b.points - a.points;
  }).map(function (r, idx) {
    return {
      rank: idx + 1,
      displayName: 'NFX VIP Member ' + (idx + 1),
      mt5Masked: r.mt5Masked,
      lots: r.points,
      isMe: r.isMe
    };
  });

  return ok_({ optedIn: toBool_(auth.member.leaderboard_opt_in), rows: rows });
}

function getAnnouncements(token, offset) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const off = Math.max(0, Number(offset) || 0);
  const all = readTab_('Content').filter(function (c) {
    return c.kind === 'announcement' && toBool_(c.published);
  }).sort(function (a, b) {
    const p = (toBool_(b.pinned) ? 1 : 0) - (toBool_(a.pinned) ? 1 : 0);
    return p !== 0 ? p : String(b.created_at).localeCompare(String(a.created_at));
  });

  const items = all.slice(off, off + 10).map(function (c) {
    return {
      id: c.id,
      title: c.title,
      body: c.body,
      link: safeHttps_(c.link),
      imageUrl: driveImageUrl_(c.image_id),
      pinned: toBool_(c.pinned),
      createdAt: c.created_at
    };
  });

  return ok_({ items: items, hasMore: off + 10 < all.length });
}

function updateProfile(token, name, optIn, phone, broker) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.length > 80) {
    return err_('INVALID_NAME', 'Name must be 1 to 80 characters.');
  }
  const cleanPhone = String(phone || '').trim();
  if (cleanPhone && (!/^[+\d][\d\s-]{6,19}$/.test(cleanPhone))) {
    return err_('INVALID_PHONE', 'Enter a valid phone number (7 to 20 digits).');
  }
  const cleanBroker = String(broker || '').trim();
  if (cleanBroker.length > 60) {
    return err_('INVALID_BROKER', 'Broker name must be 60 characters or less.');
  }
  return withLock_(function () {
    const all = readTab_('Members');
    const nowIso = istNow_();
    for (let i = 0; i < all.length; i++) {
      if (all[i].member_id === auth.member.member_id) {
        all[i].name = cleanName;
        all[i].leaderboard_opt_in = Boolean(optIn);
        if (phone !== undefined) all[i].phone = cleanPhone;
        if (broker !== undefined) all[i].broker = cleanBroker;
        all[i].updated_at = nowIso;
        break;
      }
    }
    writeTab_('Members', all);
    return ok_({ name: cleanName, optIn: Boolean(optIn), phone: cleanPhone, broker: cleanBroker });
  });
}
