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
  const nextText = nextM
    ? nextM.remaining + ' lots to ' + nextM.title + '. ' + daysLeft + ' days left.'
    : 'All milestones reached this month.';

  const memberJournals = readTab_('Journal').filter(function (j) {
    return j.member_id === m.member_id;
  });
  const todayJournalDone = memberJournals.some(function (j) {
    return String(j.local_date) === today;
  });

  // Build 84-day (12-week) consistency grid + current streak + month consistency %
  const jByDate = {};
  memberJournals.forEach(function (j) {
    jByDate[String(j.local_date)] = toBool_(j.traded) ? 'traded' : 'no-trade';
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
    const status = iso > today ? 'future' : (jByDate[iso] || 'none');
    consistencyDays.push({ date: iso, status: status });
  }
  let currentStreak = 0;
  for (let k = 0; k < 365; k++) {
    const d = new Date(todayUtc.getTime() - k * 86400000);
    const iso = d.toISOString().slice(0, 10);
    if (jByDate[iso]) currentStreak++;
    else if (k > 0) break;
  }
  const dayOfMonth = Number(todayParts[2]);
  let loggedThisMonth = 0;
  for (let dm = 1; dm <= dayOfMonth; dm++) {
    const dd = dm < 10 ? '0' + dm : String(dm);
    if (jByDate[monthKey + '-' + dd]) loggedThisMonth++;
  }
  const consistencyPct = dayOfMonth > 0 ? Math.round((loggedThisMonth / dayOfMonth) * 100) : 0;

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
      imageUrl: c.image_id ? 'https://drive.google.com/uc?export=view&id=' + encodeURIComponent(c.image_id) : '',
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
    todayJournalDone: todayJournalDone,
    series: dailySeries_(monthKey, pts.dailyMap, now),
    consistencyDays: consistencyDays,
    consistencyPct: consistencyPct,
    currentStreak: currentStreak,
    milestones: mStates,
    activeBonuses: activeBonuses,
    latestAnnouncement: latest
  });
}

function getJournal(token, monthKey) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const now = new Date();
  const mk = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? String(monthKey) : istMonth_(now);
  const today = istDate_(now);
  const weekKey = istWeekKey_(now);

  const all = readTab_('Journal').filter(function (j) {
    return j.member_id === auth.member.member_id;
  });
  const entries = all.filter(function (j) {
    return String(j.local_date).slice(0, 7) === mk;
  }).sort(function (a, b) {
    return String(b.local_date).localeCompare(String(a.local_date));
  }).map(function (j) {
    return {
      id: j.id,
      localDate: j.local_date,
      traded: toBool_(j.traded),
      setupOrReason: j.setup_or_reason,
      riskPercent: j.risk_percent,
      followedPlan: toBool_(j.followed_plan),
      learned: j.learned,
      createdAt: j.created_at
    };
  });

  const todayDone = all.some(function (j) { return String(j.local_date) === today; });
  const weekReviewDone = readTab_('Reviews').some(function (r) {
    return r.member_id === auth.member.member_id && String(r.week_key) === weekKey;
  });

  return ok_({
    monthKey: mk,
    monthName: monthLabel_(mk),
    today: today,
    weekKey: weekKey,
    todayDone: todayDone,
    weekReviewDone: weekReviewDone,
    entries: entries
  });
}

function submitJournal(token, entry) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  if (!entry || typeof entry !== 'object') return err_('INVALID_INPUT', 'Invalid journal entry.');

  const traded = entry.traded === true;
  const followedPlan = entry.followedPlan === true;
  const setup = String(entry.setupOrReason || '').trim();
  const learned = String(entry.learned || '').trim();
  if (setup.length < 20 || setup.length > 500) {
    return err_('INVALID_LENGTH', 'Setup or reason must be 20 to 500 characters.');
  }
  if (learned.length < 20 || learned.length > 500) {
    return err_('INVALID_LENGTH', 'One thing learned must be 20 to 500 characters.');
  }
  let risk = '';
  if (traded) {
    const rNum = Number(entry.riskPercent);
    if (!isFinite(rNum) || rNum < 0 || rNum > 100) {
      return err_('INVALID_RISK', 'Risk percent must be between 0 and 100.');
    }
    risk = String(Math.round(rNum * 10) / 10);
  }

  return withLock_(function () {
    const now = new Date();
    const today = istDate_(now);
    const monthKey = today.slice(0, 7);
    const nowIso = istNow_(now);
    const memberId = auth.member.member_id;

    const exists = readTab_('Journal').some(function (j) {
      return j.member_id === memberId && String(j.local_date) === today;
    });
    if (exists) return err_('DUPLICATE', 'Today\'s journal is already saved.');

    const jId = Utilities.getUuid();
    appendRow_('Journal', {
      id: jId,
      member_id: memberId,
      local_date: today,
      traded: traded,
      setup_or_reason: setup,
      risk_percent: risk,
      followed_plan: followedPlan,
      learned: learned,
      created_at: nowIso
    });

    const rules = pointRuleMap_();
    let earned = 0;
    if (rules.journal && rules.journal.enabled && rules.journal.points > 0) {
      earned += rules.journal.points;
      appendRow_('Activity', {
        id: Utilities.getUuid(), member_id: memberId, type: 'journal', ref_id: jId,
        points: rules.journal.points, local_date: today, month_key: monthKey,
        created_at: nowIso, revoked_at: '', revoked_by: '', revoke_reason: ''
      });
    }
    if (followedPlan && rules.plan && rules.plan.enabled && rules.plan.points > 0) {
      earned += rules.plan.points;
      appendRow_('Activity', {
        id: Utilities.getUuid(), member_id: memberId, type: 'plan', ref_id: jId,
        points: rules.plan.points, local_date: today, month_key: monthKey,
        created_at: nowIso, revoked_at: '', revoked_by: '', revoke_reason: ''
      });
    }
    return ok_({ pointsEarned: earned });
  });
}

function submitReview(token, review) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  if (!review || typeof review !== 'object') return err_('INVALID_INPUT', 'Invalid review.');

  const wentWell = String(review.wentWell || '').trim();
  const toImprove = String(review.toImprove || '').trim();
  if (wentWell.length < 20 || wentWell.length > 500 || toImprove.length < 20 || toImprove.length > 500) {
    return err_('INVALID_LENGTH', 'Both review fields must be 20 to 500 characters.');
  }

  return withLock_(function () {
    const now = new Date();
    const today = istDate_(now);
    const monthKey = today.slice(0, 7);
    const weekKey = istWeekKey_(now);
    const nowIso = istNow_(now);
    const memberId = auth.member.member_id;

    const exists = readTab_('Reviews').some(function (r) {
      return r.member_id === memberId && String(r.week_key) === weekKey;
    });
    if (exists) return err_('DUPLICATE', 'This week\'s review is already saved.');

    const rId = Utilities.getUuid();
    appendRow_('Reviews', {
      id: rId, member_id: memberId, week_key: weekKey,
      went_well: wentWell, to_improve: toImprove, created_at: nowIso
    });

    const rules = pointRuleMap_();
    let earned = 0;
    if (rules.review && rules.review.enabled && rules.review.points > 0) {
      earned = rules.review.points;
      appendRow_('Activity', {
        id: Utilities.getUuid(), member_id: memberId, type: 'review', ref_id: rId,
        points: earned, local_date: today, month_key: monthKey,
        created_at: nowIso, revoked_at: '', revoked_by: '', revoke_reason: ''
      });
    }
    return ok_({ pointsEarned: earned });
  });
}

function getLearning(token) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const memberId = auth.member.member_id;
  const nowIso = istNow_();
  const rules = pointRuleMap_();

  const doneMap = {};
  readTab_('Activity').forEach(function (a) {
    if (a.member_id === memberId && !a.revoked_at && (a.type === 'lesson' || a.type === 'session')) {
      doneMap[a.type + ':' + a.ref_id] = Number(a.points) || 0;
    }
  });

  const content = readTab_('Content').filter(function (c) { return toBool_(c.published); });
  const lessons = content.filter(function (c) { return c.kind === 'lesson'; }).map(function (c) {
    const pts = doneMap['lesson:' + c.id];
    return {
      id: c.id, title: c.title, body: c.body, link: safeHttps_(c.link),
      completed: pts !== undefined, pointsEarned: pts || 0,
      pointsValue: (rules.lesson && rules.lesson.enabled) ? rules.lesson.points : 0
    };
  });

  const sessions = content.filter(function (c) { return c.kind === 'session'; }).map(function (c) {
    const pts = doneMap['session:' + c.id];
    let state = 'upcoming';
    if (pts !== undefined) state = 'attended';
    else if (c.ends_at && nowIso > String(c.ends_at)) state = 'ended';
    else if (c.starts_at && c.ends_at && nowIso >= String(c.starts_at) && nowIso <= String(c.ends_at)) state = 'live';
    return {
      id: c.id, title: c.title, body: c.body, link: safeHttps_(c.link),
      startsAt: c.starts_at, endsAt: c.ends_at, state: state,
      pointsEarned: pts || 0
    };
  });

  return ok_({ lessons: lessons, sessions: sessions });
}

function completeLesson(token, lessonId, takeaway) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const text = String(takeaway || '').trim();
  if (text.length < 30 || text.length > 500) {
    return err_('INVALID_LENGTH', 'Takeaway must be 30 to 500 characters.');
  }

  return withLock_(function () {
    const lesson = readTab_('Content').find(function (c) {
      return c.id === lessonId && c.kind === 'lesson' && toBool_(c.published);
    });
    if (!lesson) return err_('NOT_FOUND', 'Lesson not found.');

    const memberId = auth.member.member_id;
    const dup = readTab_('Activity').some(function (a) {
      return a.member_id === memberId && a.type === 'lesson' && a.ref_id === lessonId && !a.revoked_at;
    });
    if (dup) return err_('DUPLICATE', 'Lesson already completed.');

    const now = new Date();
    const today = istDate_(now);
    const rules = pointRuleMap_();
    const earned = (rules.lesson && rules.lesson.enabled) ? rules.lesson.points : 0;
    appendRow_('Activity', {
      id: Utilities.getUuid(), member_id: memberId, type: 'lesson', ref_id: lessonId,
      points: earned, local_date: today, month_key: today.slice(0, 7),
      created_at: istNow_(now), revoked_at: '', revoked_by: '', revoke_reason: ''
    });
    return ok_({ pointsEarned: earned });
  });
}

function markAttendance(token, sessionId, code) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const cleanCode = String(code || '').trim();
  if (!cleanCode) return err_('INVALID_CODE', 'Enter the session attendance code.');

  return withLock_(function () {
    const ses = readTab_('Content').find(function (c) {
      return c.id === sessionId && c.kind === 'session' && toBool_(c.published);
    });
    if (!ses) return err_('NOT_FOUND', 'Session not found.');

    const now = new Date();
    const nowIso = istNow_(now);
    if (ses.starts_at && nowIso < String(ses.starts_at)) return err_('NOT_STARTED', 'Session has not started yet.');
    if (ses.ends_at && nowIso > String(ses.ends_at)) return err_('ENDED', 'Session attendance window has ended.');

    const pepper = prop_('OTP_PEPPER');
    if (sha256_(cleanCode + pepper) !== String(ses.code_hash)) {
      return err_('WRONG_CODE', 'Incorrect attendance code.');
    }

    const memberId = auth.member.member_id;
    const dup = readTab_('Activity').some(function (a) {
      return a.member_id === memberId && a.type === 'session' && a.ref_id === sessionId && !a.revoked_at;
    });
    if (dup) return err_('DUPLICATE', 'Attendance already marked.');

    const today = istDate_(now);
    const rules = pointRuleMap_();
    const earned = (rules.session && rules.session.enabled) ? rules.session.points : 0;
    appendRow_('Activity', {
      id: Utilities.getUuid(), member_id: memberId, type: 'session', ref_id: sessionId,
      points: earned, local_date: today, month_key: today.slice(0, 7),
      created_at: nowIso, revoked_at: '', revoked_by: '', revoke_reason: ''
    });
    return ok_({ pointsEarned: earned });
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
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    console.error('Claim proof sharing warning:', e);
  }
  return { fileId: file.getId() };
}

function claimReward(token, monthKey, milestoneId, proofBase64, proofMime) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const now = new Date();
  if (!canClaimMonth_(monthKey, now)) {
    return err_('CLAIM_CLOSED', 'Claims for ' + monthKey + ' are closed.');
  }

  let proofId = '';
  if (proofBase64 && proofMime) {
    const up = saveClaimProof_(proofBase64, proofMime);
    if (up.error) return up.error;
    proofId = up.fileId;
  }

  return withLock_(function () {
    const ms = readTab_('Milestones').find(function (m) {
      return m.id === milestoneId && toBool_(m.active);
    });
    if (!ms) return err_('NOT_FOUND', 'Milestone not found.');

    const memberId = auth.member.member_id;
    const pts = memberPoints_(memberId, monthKey).monthPoints;
    if (pts < Number(ms.points_required)) {
      return err_('NOT_ENOUGH_POINTS', 'You need ' + ms.points_required + ' lots to claim this reward.');
    }

    const dup = readTab_('Claims').some(function (c) {
      return c.member_id === memberId && String(c.month_key) === String(monthKey) && c.milestone_id === milestoneId;
    });
    if (dup) return err_('DUPLICATE', 'Already claimed for this month.');

    const nowIso = istNow_(now);
    const claim = {
      id: Utilities.getUuid(),
      member_id: memberId,
      month_key: monthKey,
      milestone_id: milestoneId,
      title_snapshot: ms.title,
      status: 'pending',
      admin_note: '',
      proof_image_id: proofId,
      created_at: nowIso,
      updated_at: nowIso
    };
    appendRow_('Claims', claim);
    sendTelegramAlert_('New reward claim: ' + (auth.member.name || auth.member.email) + ' (' + auth.member.mt5_id + ') — ' + ms.title + ' (' + monthKey + ')' + (proofId ? ' [Proof attached]' : ''));
    return ok_({ claim: claim });
  });
}

function getLeaderboard(token) {
  const auth = requireSession_(token, ['member']);
  if (auth.error) return auth.error;
  const monthKey = istMonth_();
  const act = readTab_('Activity');
  const ptsByMember = {};
  for (let i = 0; i < act.length; i++) {
    const a = act[i];
    if (!a.revoked_at && String(a.month_key) === monthKey) {
      ptsByMember[a.member_id] = (ptsByMember[a.member_id] || 0) + (Number(a.points) || 0);
    }
  }

  const rows = readTab_('Members').filter(function (m) {
    return m.status === 'active' && toBool_(m.verified) && toBool_(m.leaderboard_opt_in);
  }).map(function (m) {
    const mt5 = String(m.mt5_id || '');
    return {
      memberId: m.member_id,
      mt5Masked: '••••••' + mt5.slice(-2),
      points: ptsByMember[m.member_id] || 0,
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
      imageUrl: c.image_id ? 'https://drive.google.com/uc?export=view&id=' + encodeURIComponent(c.image_id) : '',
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
