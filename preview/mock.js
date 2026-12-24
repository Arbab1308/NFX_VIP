// Fake google.script.run and clearly fake preview data (local preview only, never pushed).
// URL options: ?role=admin|member|pending  ?setup=1 (profile not filled in)  ?empty=1 (no data)  ?stress=1 (long text, many rows)
(function () {
  if (typeof google !== 'undefined' && google.script && google.script.run) return;

  const params = new URLSearchParams(window.location.search || '');
  const isStress = params.get('stress') === '1';
  const isEmpty = params.get('empty') === '1';
  const isSetup = params.get('setup') === '1';
  let role = params.get('role') || '';

  // The mock clock: Wednesday 16 December 2026, 11:00 IST
  const TODAY = '2026-12-16';
  const NOW = TODAY + 'T11:00:00+05:30';
  const MONTH = TODAY.slice(0, 7);
  const DAY = Number(TODAY.slice(8));
  const DAYS_IN_MONTH = 31;

  const LONG = 'FAKE VERY LONG TITLE WITH EMOJI 🚀 HINDI नमस्ते =1+1 <script>alert(1)<\/script> AND EXTRA WORDS FOR WRAPPING CHECKS AT 360PX';
  const title = function (t) { return isStress ? LONG : t; };
  const round2 = function (n) { return Math.round(n * 100) / 100; };
  const addDays = function (iso, n) {
    const p = iso.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  };
  let seq = 100;
  const newId = function (prefix) { seq += 1; return prefix + '-' + seq; };

  function fakeImage(label) {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    const g = c.getContext('2d');
    g.fillStyle = '#6b1f2e'; g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#fbeff0'; g.font = '600 40px sans-serif'; g.textAlign = 'center';
    g.fillText(label, 320, 190);
    return c.toDataURL('image/png');
  }

  // ---- State ----
  const me = {
    memberId: 'm-1', email: 'fake1@example.com', mt5Id: '9990001',
    name: isStress ? 'FAKE Very Long Trader Name 🚀 हिन्दी =1+1 <script>x<\/script> Extra Long Surname' : 'FAKE Preview Trader',
    telegramUsername: 'fake_tg_1', status: 'active', verified: true,
    phone: isSetup ? '' : '+00 0000000000', broker: isSetup ? '' : 'FAKE Broker', optIn: true
  };
  const members = isEmpty ? [] : [me].concat(Array.from({ length: isStress ? 499 : 5 }, function (_, i) {
    const n = i + 2;
    return {
      memberId: 'm-' + n, email: 'fake' + n + '@example.com', mt5Id: String(9990000 + n), name: 'FAKE Trader ' + n,
      telegramUsername: n % 3 ? 'fake_tg_' + n : '', status: n % 6 === 0 ? 'blocked' : 'active', verified: n % 5 !== 0
    };
  }));

  const dailyLots = isEmpty ? [] : [22.5, 31.25, 18, 40.75, 0, 0, 35.5, 27.25, 42.5, 0, 24.75, 0, 0, 38, 52.25, 20];
  const activity = isEmpty ? [] : [
    { id: 'act-1', memberId: 'm-1', points: -12.5, localDate: '2026-12-10', monthKey: MONTH, revokedAt: '', revokeReason: '' },
    { id: 'act-2', memberId: 'm-2', points: 5.25, localDate: '2026-12-14', monthKey: MONTH, revokedAt: '', revokeReason: '' },
    { id: 'act-3', memberId: 'm-3', points: 10, localDate: '2026-12-12', monthKey: MONTH, revokedAt: '2026-12-13T10:00:00+05:30', revokeReason: 'FAKE entered twice' }
  ];

  let milestones = [
    { id: 'ms-100', points_required: 100, title: 'FAKE Trading Journal', description: 'FAKE printed journal', active: true, sort: 1 },
    { id: 'ms-300', points_required: 300, title: 'FAKE Headphones', description: 'FAKE wireless headphones', active: true, sort: 2 },
    { id: 'ms-500', points_required: 500, title: 'FAKE Thailand Trip', description: 'FAKE trip for one person', active: true, sort: 3 },
    { id: 'ms-1000', points_required: 1000, title: 'FAKE Free Mentorship', description: 'FAKE one month of mentorship', active: true, sort: 4 }
  ];
  let levels = [{ name: 'Bronze', lifetime_points: 0 }, { name: 'Silver', lifetime_points: 250 }, { name: 'Gold', lifetime_points: 1000 }];

  const claim = function (id, memberId, monthKey, milestoneId, claimTitle, status, adminNote, proof, day) {
    return { id: id, memberId: memberId, monthKey: monthKey, milestoneId: milestoneId, title: claimTitle, status: status, adminNote: adminNote, proof: proof, createdAt: day + 'T10:00:00+05:30' };
  };
  const claims = isEmpty ? [] : [
    claim('c-1', 'm-1', '2026-11', 'ms-100', 'FAKE Trading Journal', 'fulfilled', '', true, '2026-11-20'),
    claim('c-2', 'm-1', MONTH, 'ms-100', 'FAKE Trading Journal', 'fulfilled', '', true, '2026-12-05'),
    claim('c-3', 'm-1', MONTH, 'ms-300', 'FAKE Headphones', 'rejected', 'FAKE: the screenshot was cropped. Send it again.', true, '2026-12-15'),
    claim('c-4', 'm-2', MONTH, 'ms-300', 'FAKE Headphones', 'pending', '', true, '2026-12-14'),
    claim('c-5', 'm-3', MONTH, 'ms-100', 'FAKE Trading Journal', 'pending', '', false, '2026-12-13'),
    claim('c-6', 'm-4', MONTH, 'ms-100', 'FAKE Trading Journal', 'approved', '', true, '2026-12-12')
  ];

  const item = function (id, kind, itemTitle, extra) {
    return Object.assign({
      id: id, kind: kind, title: itemTitle, body: 'Clearly fake preview text for this ' + kind + '.', link: 'https://example.com',
      imageId: '', startsAt: '', endsAt: '', published: true, pinned: false, createdAt: '2026-12-0' + (1 + id.length % 8) + 'T10:00:00+05:30'
    }, extra);
  };
  const content = isEmpty ? [] : [
    item('l-1', 'lesson', title('FAKE Lesson: Risk 0.5% per trade')),
    item('l-2', 'lesson', 'FAKE Lesson: Reading the daily close', { link: '' }),
    item('l-3', 'lesson', 'FAKE Lesson: Draft, not published', { published: false }),
    item('s-1', 'session', title('FAKE Session: Weekly tape reading'), { startsAt: '2026-12-16T10:00:00+05:30', endsAt: '2026-12-16T23:59:00+05:30' }),
    item('s-2', 'session', 'FAKE Session: Year-end review', { startsAt: '2026-12-22T19:00:00+05:30', endsAt: '2026-12-22T20:00:00+05:30' }),
    item('s-3', 'session', 'FAKE Session: Journal clinic', { startsAt: '2026-12-08T19:00:00+05:30', endsAt: '2026-12-08T20:00:00+05:30' }),
    item('a-1', 'announcement', title('FAKE Announcement: Holiday trading hours'), { pinned: true, imageId: 'fake-img-1' }),
    item('a-2', 'announcement', 'FAKE Announcement: New lesson added', { createdAt: '2026-12-11T10:00:00+05:30' }),
    item('a-3', 'announcement', 'FAKE Announcement: Draft, not published', { published: false }),
    item('b-1', 'bonus', 'FAKE December Discipline Giveaway', { pinned: true })
  ].concat(Array.from({ length: isStress ? 24 : 0 }, function (_, i) { return item('ax-' + i, 'announcement', LONG); }));
  const completed = {};

  // Journal: date -> entry. Weekdays traded or logged as no trade, with some gaps; the last 12 days before today are complete.
  const journal = {};
  if (!isEmpty) {
    for (let back = 1; back <= 90; back++) {
      if (back > 12 && (back % 9 === 0 || back % 11 === 0 || back === 13)) continue;
      const date = addDays(TODAY, -back);
      const traded = back % 4 !== 0;
      journal[date] = {
        id: 'j-' + back, localDate: date, traded: traded, setupOrReason: isStress ? LONG : 'FAKE setup: waited for the candle to close at the level.',
        riskPercent: traded ? '0.5' : '', followedPlan: back % 5 !== 0, learned: 'FAKE Waiting for candle close prevented early entry.',
        createdAt: date + 'T21:00:00+05:30'
      };
    }
  }
  let weekReviewDone = false;

  const audit = isEmpty ? [] : Array.from({ length: 60 }, function (_, i) {
    const row = [['UPDATE_CLAIM', 'c-4'], ['IMPORT_LOTS', 'p-1'], ['PUBLISH_CONTENT', 'a-1']][i % 3];
    return { at: addDays(TODAY, -Math.floor(i / 4)) + 'T09:00:00+05:30', actor_email: 'fake-admin@example.com', action: row[0], target_id: row[1], details_json: '{}' };
  });
  function log(action, target) {
    audit.unshift({ at: NOW, actor_email: 'fake-admin@example.com', action: action, target_id: target, details_json: '{}' });
  }

  // ---- The same calculations the backend makes ----
  function lotsByDate() {
    const map = {};
    dailyLots.forEach(function (lots, i) { map[MONTH + '-' + String(i + 1).padStart(2, '0')] = lots; });
    activity.forEach(function (a) {
      if (a.memberId === me.memberId && !a.revokedAt) map[a.localDate] = round2((map[a.localDate] || 0) + a.points);
    });
    return map;
  }
  function getSeries() {
    const map = lotsByDate();
    let total = 0;
    return Array.from({ length: DAYS_IN_MONTH }, function (_, i) {
      const date = MONTH + '-' + String(i + 1).padStart(2, '0');
      if (i + 1 > DAY) return { day: i + 1, date: date, dayPoints: null, totalPoints: null };
      total = round2(total + (map[date] || 0));
      return { day: i + 1, date: date, dayPoints: map[date] || 0, totalPoints: total };
    });
  }
  function monthPoints() { return getSeries()[DAY - 1].totalPoints; }
  function memberMilestones() {
    const points = monthPoints();
    return milestones.filter(function (m) { return m.active; }).sort(function (a, b) { return a.points_required - b.points_required; }).map(function (m) {
      const mine = claims.filter(function (c) { return c.memberId === me.memberId && c.monthKey === MONTH && c.milestoneId === m.id; });
      const c = mine.find(function (x) { return x.status !== 'rejected'; }) || mine[mine.length - 1];
      let state = points >= m.points_required ? 'ready' : 'locked';
      if (c && !(c.status === 'rejected' && state === 'ready')) state = c.status === 'fulfilled' ? 'received' : c.status;
      return {
        id: m.id, title: m.title, description: m.description, pointsRequired: m.points_required,
        remaining: round2(Math.max(0, m.points_required - points)), state: state, adminNote: c ? c.adminNote : ''
      };
    });
  }
  function consistency() {
    const start = addDays(TODAY, -79); // a Monday; today is a Wednesday, so the last 4 of the 84 days are still to come
    const days = Array.from({ length: 84 }, function (_, i) {
      const date = addDays(start, i);
      return { date: date, status: date > TODAY ? 'future' : (journal[date] ? (journal[date].traded ? 'traded' : 'no-trade') : 'none') };
    });
    let streak = 0;
    for (let k = 0; ; k++) {
      if (journal[addDays(TODAY, -k)]) streak++;
      else if (k > 0) break;
    }
    const logged = Object.keys(journal).filter(function (d) { return d.slice(0, 7) === MONTH; }).length;
    return { days: days, pct: Math.round(logged / DAY * 100), streak: streak };
  }
  function imageUrl(c) { return c.imageId ? fakeImage('FAKE IMAGE') : ''; }
  function published(kind) {
    return content.filter(function (c) { return c.kind === kind && c.published; }).sort(function (a, b) {
      return (b.pinned - a.pinned) || b.createdAt.localeCompare(a.createdAt);
    });
  }
  function memberLabel(id) {
    const m = members.find(function (x) { return x.memberId === id; }) || {};
    return (m.name || id) + ' (' + (m.mt5Id || '') + ')';
  }
  function filterMembers(q, st) {
    const query = String(q || '').trim().toLowerCase();
    return members.filter(function (m) {
      if (st && st !== 'all' && m.status !== st) return false;
      return !query || m.email.indexOf(query) !== -1 || m.name.toLowerCase().indexOf(query) !== -1 || m.mt5Id.indexOf(query) !== -1;
    }).map(function (m) {
      return { memberId: m.memberId, email: m.email, mt5Id: m.mt5Id, name: m.name, telegramUsername: m.telegramUsername, status: m.status, verified: m.verified };
    });
  }

  // ---- API. Return data for success, or fail(code, message). ----
  function fail(code, message) { return { failed: { ok: false, code: code, message: message } }; }
  const findIn = function (list, id) { return list.find(function (x) { return x.id === id; }); };
  const sent = function () { return { message: 'FAKE: enter any six digits. No email was sent.' }; };

  const API = {
    requestOtp: function () { role = params.get('role') || 'member'; return sent(); },
    requestAdminOtp: function () { role = params.get('role') || 'admin'; return sent(); },
    verifyOtp: function () { return { token: 'fake-token-' + role, role: role, mt5Id: role === 'admin' ? '' : me.mt5Id }; },
    getAccessStatus: function (token) {
      role = params.get('role') || String(token).replace('fake-token-', '');
      if (['admin', 'member', 'pending'].indexOf(role) === -1) role = 'member';
      return { role: role, status: role === 'pending' ? 'pending' : 'verified', mt5Id: role === 'admin' ? '' : me.mt5Id, telegramUrl: 'https://t.me/NitishFxEliteXBot' };
    },
    recheckAccess: function () { return { status: 'pending', mt5Id: me.mt5Id, message: 'Not verified yet. The list is updated daily.' }; },
    logout: function () { return {}; },

    getHome: function () {
      const points = monthPoints(), ms = memberMilestones(), con = consistency(), daysLeft = DAYS_IN_MONTH - DAY;
      const next = ms.find(function (m) { return m.remaining > 0; });
      const latest = published('announcement')[0];
      const lifetime = isEmpty ? 0 : round2(points + 210.5);
      return {
        member: {
          name: me.name, mt5Id: me.mt5Id, optIn: me.optIn, phone: me.phone, broker: me.broker, needsProfileSetup: !me.phone || !me.broker,
          level: levels.filter(function (l) { return lifetime >= l.lifetime_points; }).pop().name
        },
        monthKey: MONTH, monthName: 'December 2026', monthPoints: points, lifetimePoints: lifetime, daysLeft: daysLeft,
        nextMilestoneText: next ? next.remaining + ' lots to ' + next.title + '. ' + daysLeft + ' days left.' : 'All milestones reached this month.',
        todayJournalDone: Boolean(journal[TODAY]), series: getSeries(),
        consistencyDays: con.days, consistencyPct: con.pct, currentStreak: con.streak, milestones: ms,
        activeBonuses: published('bonus').map(function (c) {
          return { id: c.id, title: c.title, body: c.body, link: c.link, imageUrl: imageUrl(c), pinned: c.pinned };
        }),
        latestAnnouncement: latest ? { id: latest.id, title: latest.title, pinned: latest.pinned, createdAt: latest.createdAt } : null
      };
    },
    getJournal: function (_, monthKey) {
      const mk = monthKey || MONTH, p = mk.split('-').map(Number);
      return {
        monthKey: mk, monthName: new Date(Date.UTC(p[0], p[1] - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
        today: TODAY, weekKey: addDays(TODAY, -2), todayDone: Boolean(journal[TODAY]), weekReviewDone: weekReviewDone,
        entries: Object.keys(journal).filter(function (d) { return d.slice(0, 7) === mk; }).sort().reverse().map(function (d) { return journal[d]; })
      };
    },
    submitJournal: function (_, e) {
      if (journal[TODAY]) return fail('DUPLICATE', "Today's journal is already saved.");
      const id = newId('j');
      journal[TODAY] = Object.assign({}, e, { id: id, localDate: TODAY, createdAt: NOW });
      return { id: id };
    },
    submitReview: function () {
      if (weekReviewDone) return fail('DUPLICATE', "This week's review is already saved.");
      weekReviewDone = true;
      return { id: newId('r') };
    },
    getLearning: function () {
      return {
        lessons: published('lesson').map(function (c) {
          return { id: c.id, title: c.title, body: c.body, link: c.link, completed: Boolean(completed[c.id]) };
        }),
        sessions: published('session').map(function (c) {
          const state = completed[c.id] ? 'attended' : NOW > c.endsAt ? 'ended' : NOW >= c.startsAt ? 'live' : 'upcoming';
          return { id: c.id, title: c.title, body: c.body, link: c.link, startsAt: c.startsAt, endsAt: c.endsAt, state: state };
        })
      };
    },
    completeLesson: function (_, id) { completed[id] = true; return {}; },
    markAttendance: function (_, id) { completed[id] = true; return {}; },
    getRewards: function () {
      return {
        currentMonthKey: MONTH, prevMonthKey: '2026-11', prevClaimDeadline: '2026-12-07',
        claimable: memberMilestones().map(function (m) { return Object.assign({ monthKey: MONTH }, m); }),
        claims: claims.filter(function (c) { return c.memberId === me.memberId; }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); }).map(function (c) {
          return { id: c.id, monthKey: c.monthKey, title: c.title, status: c.status === 'fulfilled' ? 'received' : c.status, adminNote: c.adminNote, createdAt: c.createdAt };
        })
      };
    },
    claimReward: function (_, monthKey, milestoneId, proofBase64) {
      const m = memberMilestones().find(function (x) { return x.id === milestoneId; });
      if (monthKey !== MONTH) return fail('CLAIM_CLOSED', 'Claims for ' + monthKey + ' are closed.');
      if (!m) return fail('NOT_FOUND', 'Milestone not found.');
      if (m.state !== 'ready') return fail('DUPLICATE', m.remaining ? 'You need ' + m.pointsRequired + ' lots this month to claim this reward.' : 'Already claimed for this month.');
      const c = claim(newId('c'), me.memberId, MONTH, m.id, m.title, 'pending', '', Boolean(proofBase64), TODAY);
      c.createdAt = NOW;
      claims.push(c);
      return { claim: c };
    },
    getLeaderboard: function () {
      const rows = members.filter(function (m) { return m.status === 'active' && m.verified && (m !== me || me.optIn); }).map(function (m, i) {
        return { mt5Masked: '••••••' + m.mt5Id.slice(-2), lots: m === me ? monthPoints() : round2(Math.max(0, 612.75 - i * 187.4)), isMe: m === me };
      }).sort(function (a, b) { return b.lots - a.lots; });
      return { optedIn: me.optIn, rows: rows.map(function (r, i) { return Object.assign({ rank: i + 1, displayName: 'NFX VIP Member ' + (i + 1) }, r); }) };
    },
    getAnnouncements: function (_, offset) {
      const off = Number(offset) || 0, all = published('announcement');
      return {
        items: all.slice(off, off + 10).map(function (c) {
          return { id: c.id, title: c.title, body: c.body, link: c.link, imageUrl: imageUrl(c), pinned: c.pinned, createdAt: c.createdAt };
        }),
        hasMore: off + 10 < all.length
      };
    },
    updateProfile: function (_, name, optIn, phone, broker) {
      me.name = name; me.optIn = Boolean(optIn);
      if (phone !== undefined) me.phone = phone;
      if (broker !== undefined) me.broker = broker;
      return { name: me.name, optIn: me.optIn, phone: me.phone, broker: me.broker };
    },

    adminOverview: function () {
      return {
        activeMembers: members.filter(function (m) { return m.status === 'active' && m.verified; }).length,
        pendingClaims: claims.filter(function (c) { return c.status === 'pending'; }).length,
        todayJournals: isEmpty ? 0 : 42, emailQuotaLeft: 1490, emailSendFailures: isEmpty ? 0 : 1,
        lastVerificationAt: isEmpty ? '' : '2026-12-13T09:00:00+05:30', lastLotsAt: isEmpty ? '' : '2026-12-16T08:30:00+05:30',
        warnings: isEmpty ? ['No daily verification file has been uploaded yet.', 'No lots data has been uploaded yet.'] : ['Daily verification is more than 2 days old.']
      };
    },
    adminListMembers: function (_, q, st, page) {
      const all = filterMembers(q, st), p = Math.max(1, Number(page) || 1);
      return { items: all.slice((p - 1) * 50, p * 50), total: all.length, page: p, totalPages: Math.max(1, Math.ceil(all.length / 50)) };
    },
    adminExportMembers: function (_, q, st) { return { items: filterMembers(q, st) }; },
    adminSaveMember: function (_, m) {
      const same = members.find(function (x) { return x.memberId !== m.memberId && (x.email === m.email || x.mt5Id === m.mt5Id); });
      if (same) return fail('DUPLICATE', 'Another member already uses this email or MT5 ID.');
      let cur = members.find(function (x) { return x.memberId === m.memberId; });
      if (m.memberId && !cur) return fail('NOT_FOUND', 'Member not found.');
      if (!cur) { cur = { memberId: newId('m'), status: 'active', verified: false }; members.unshift(cur); }
      ['email', 'mt5Id', 'name', 'telegramUsername'].forEach(function (k) { cur[k] = String(m[k] || ''); });
      if (m.verified !== undefined) cur.verified = Boolean(m.verified);
      log(m.memberId ? 'UPDATE_MEMBER' : 'CREATE_MEMBER', cur.memberId);
      return { memberId: cur.memberId };
    },
    adminSetStatus: function (_, id, status) {
      members.find(function (x) { return x.memberId === id; }).status = status;
      log('SET_MEMBER_STATUS', id);
      return { status: status };
    },
    adminPreviewImport: function () {
      const row = function (n) { return { email: 'fake-new' + n + '@example.com', mt5Id: String(9991000 + n), name: 'FAKE New Trader ' + n, telegramUsername: '', status: 'active' }; };
      return { previewId: 'imp-1', added: [row(1), row(2)], changed: [Object.assign(row(3), { name: 'FAKE Renamed Trader' })], addedCount: 2, changedCount: 1, unchangedCount: 3, errors: [], errorCount: 0 };
    },
    adminApplyImport: function () { log('APPLY_IMPORT', 'imp-1'); return { added: 2, changed: 1 }; },
    adminPreviewVerification: function () {
      const pickRows = function (verified) {
        return members.filter(function (m) { return m !== me && m.verified === verified; }).slice(0, 2).map(function (m) { return { memberId: m.memberId, name: m.name, email: m.email, mt5Id: m.mt5Id }; });
      };
      const add = pickRows(false), lose = pickRows(true);
      return {
        previewId: 'ver-1', headers: ['mt5_id', 'name'], rowCount: 10, newlyVerified: add, newlyVerifiedCount: add.length,
        willLoseAccess: lose, willLoseAccessCount: lose.length, unknownIds: ['8880001', '8880002'], unknownCount: 2,
        requiresSecondConfirm: lose.length > 0, errors: ['Row 7: invalid MT5 ID "FAKE-12"']
      };
    },
    adminApplyVerification: function (_, id, confirmed) {
      const p = API.adminPreviewVerification();
      if (p.requiresSecondConfirm && confirmed !== true) return fail('CONFIRM_REQUIRED', 'More than 30% of verified members will lose access. Second confirmation required.');
      p.newlyVerified.concat(p.willLoseAccess).forEach(function (r) {
        const m = members.find(function (x) { return x.memberId === r.memberId; });
        m.verified = !m.verified;
      });
      log('APPLY_VERIFICATION', id);
      return { newlyVerified: p.newlyVerifiedCount, removed: p.willLoseAccessCount };
    },
    adminListContent: function (_, kind) {
      return {
        items: content.filter(function (c) { return !kind || c.kind === kind; }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); })
          .map(function (c) { return Object.assign({}, c, { imageUrl: imageUrl(c) }); })
      };
    },
    adminSaveContent: function (_, it) {
      if (!String(it.title || '').trim()) return fail('INVALID_TITLE', 'Title is required.');
      const cur = findIn(content, it.id);
      if (it.id && !cur) return fail('NOT_FOUND', 'Content item not found.');
      const time = function (v) { return /T\d{2}:\d{2}$/.test(v || '') ? v + ':00+05:30' : (v || ''); };
      const next = {
        title: it.title, body: it.body || '', link: it.link || '', imageId: it.imageId || '',
        startsAt: time(it.startsAt), endsAt: time(it.endsAt), pinned: Boolean(it.pinned)
      };
      if (it.kind === 'session' && (!next.startsAt || !next.endsAt || next.endsAt <= next.startsAt)) return fail('INVALID_TIME', 'A live session needs a start and a later end time.');
      if (it.published !== undefined || !cur) next.published = Boolean(it.published);
      if (cur) Object.assign(cur, next);
      else content.push(Object.assign({ id: newId('ct'), kind: it.kind, createdAt: NOW }, next));
      const id = cur ? cur.id : content[content.length - 1].id;
      log(cur ? 'UPDATE_CONTENT' : 'CREATE_CONTENT', id);
      return { id: id };
    },
    adminPublish: function (_, id, on) {
      const c = findIn(content, id);
      if (!c) return fail('NOT_FOUND', 'Content not found.');
      c.published = Boolean(on);
      log(on ? 'PUBLISH_CONTENT' : 'UNPUBLISH_CONTENT', id);
      return { published: c.published };
    },
    adminDeleteContent: function (_, id) {
      const i = content.findIndex(function (c) { return c.id === id; });
      if (i !== -1) content.splice(i, 1);
      log('DELETE_CONTENT', id);
      return {};
    },
    adminUploadImage: function () { return { fileId: newId('fake-img'), url: fakeImage('FAKE UPLOAD') }; },
    adminPreviewLots: function () {
      return {
        previewId: 'lots-1', rowCount: 4, accountCount: 3, totalLots: 48.75, unknownIds: ['8880001'], unknownCount: 1,
        accounts: [{ mt5Id: '9990001', name: me.name, lots: 12.5 }, { mt5Id: '9990002', name: 'FAKE Trader 2', lots: 30.25 }, { mt5Id: '8880001', name: '', lots: 6 }],
        errors: ['Row 4: invalid lots "FAKE"', 'Row 6: lots is missing'], errorCount: 2
      };
    },
    adminApplyLots: function () { log('IMPORT_LOTS', 'lots-1'); return { added: 3, updated: 1 }; },
    adminGetRules: function () { return { milestones: milestones, levels: levels }; },
    adminSaveRules: function (_, ms, lv) {
      milestones = ms.map(function (m, i) {
        return { id: m.id || newId('ms'), points_required: Number(m.points_required) || 100, title: m.title || 'Reward', description: m.description || '', active: m.active !== false, sort: i + 1 };
      });
      levels = lv.map(function (l) { return { name: l.name || 'Level', lifetime_points: Number(l.lifetime_points) || 0 }; });
      log('SAVE_RULES', 'rules');
      return {};
    },
    adminListClaims: function (_, st) {
      return {
        items: claims.filter(function (c) { return !st || st === 'all' || c.status === st; }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); }).map(function (c) {
          const m = members.find(function (x) { return x.memberId === c.memberId; }) || {};
          return {
            id: c.id, monthKey: c.monthKey, title: c.title, status: c.status, adminNote: c.adminNote, hasProof: c.proof,
            memberEmail: m.email || '', memberName: m.name || '', mt5Id: m.mt5Id || '', createdAt: c.createdAt
          };
        })
      };
    },
    adminGetClaimProof: function (_, id) {
      const c = findIn(claims, id);
      return c && c.proof ? { dataUrl: fakeImage('FAKE LOT PROOF') } : fail('NOT_FOUND', 'This claim has no proof image.');
    },
    adminUpdateClaim: function (_, id, status, note) {
      const c = findIn(claims, id);
      if (!c) return fail('NOT_FOUND', 'Claim not found.');
      const allowed = { pending: ['approved', 'rejected', 'fulfilled'], approved: ['fulfilled', 'rejected'] }[c.status] || [];
      if (allowed.indexOf(status) === -1) return fail('INVALID_TRANSITION', 'A claim that is ' + c.status + ' cannot be changed to ' + status + '.');
      if (status === 'rejected' && !note) return fail('NOTE_REQUIRED', 'A decline reason is required when declining a claim.');
      c.status = status; c.adminNote = note || '';
      log('UPDATE_CLAIM', id);
      return {};
    },
    adminListActivity: function (_, memberId, monthKey) {
      return {
        items: activity.filter(function (a) { return (!memberId || a.memberId === memberId) && (!monthKey || a.monthKey === monthKey); }).slice().reverse()
          .map(function (a) { return Object.assign({ type: 'manual', memberLabel: memberLabel(a.memberId) }, a); })
      };
    },
    adminRevokeActivity: function (_, id, reason) {
      const a = findIn(activity, id);
      if (!a) return fail('NOT_FOUND', 'Activity row not found.');
      a.revokedAt = NOW; a.revokeReason = reason;
      log('REVOKE_ACTIVITY', id);
      return {};
    },
    adminAddPoints: function (_, memberId, points, reason) {
      const lots = round2(Number(points));
      if (!lots) return fail('INVALID_LOTS', 'Lots must be a non-zero number.');
      if (!String(reason || '').trim()) return fail('REASON_REQUIRED', 'Reason is required.');
      if (!members.some(function (m) { return m.memberId === memberId; })) return fail('NOT_FOUND', 'Member not found.');
      const id = newId('act');
      activity.push({ id: id, memberId: memberId, points: lots, reason: reason, localDate: TODAY, monthKey: MONTH, revokedAt: '', revokeReason: '' });
      log('ADD_MANUAL_LOTS', memberId);
      return { id: id };
    },
    adminAuditLog: function (_, offset) {
      const off = Number(offset) || 0;
      return { items: audit.slice(off, off + 50), hasMore: off + 50 < audit.length };
    }
  };

  // The live bridge copies replies and leaves out null values, so mimic both here.
  function wire(value) {
    return JSON.parse(JSON.stringify(value, function (_, v) { return v === null ? undefined : v; }));
  }

  function makeRunner() {
    let onOk = function () {};
    let onErr = function () {};
    const runner = {
      withSuccessHandler: function (fn) { onOk = fn; return runner; },
      withFailureHandler: function (fn) { onErr = fn; return runner; }
    };
    Object.keys(API).forEach(function (name) {
      runner[name] = function () {
        const args = arguments;
        setTimeout(function () {
          let reply;
          try {
            const data = API[name].apply(null, args);
            reply = data.failed || { ok: true, data: data };
          } catch (e) { onErr(e); return; }
          onOk(wire(reply));
        }, 15);
      };
    });
    return runner;
  }

  // A new runner for each call, so overlapping calls keep their own handlers.
  window.google = { script: { get run() { return makeRunner(); } } };
})();
