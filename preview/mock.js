// Fake google.script.run and clearly fake preview data (local preview only, never pushed)
(function () {
  if (typeof google !== 'undefined' && google.script && google.script.run) return;

  const params = new URLSearchParams(window.location.search || '');
  const isStress = params.get('stress') === '1';
  const roleParam = params.get('role') || 'member';

  const longTitle = isStress
    ? 'FAKE VERY LONG TITLE WITH EMOJI 🚀 HINDI नमस्ते =1+1 <script>alert(1)<\/script> AND EXTRA WORDS FOR WRAPPING CHECKS AT 360PX'
    : 'FAKE TEST LESSON: Risk 0.5% Per Trade';

  const membersList = Array.from({ length: isStress ? 500 : 3 }, function (_, i) {
    return {
      memberId: 'm-' + (i + 1),
      email: 'fake' + (i + 1) + '@example.com',
      mt5Id: String(1000000 + i),
      name: isStress && i === 0
        ? 'FAKE Very Long Trader Name 🚀 हिन्दी =1+1 <script>x<\/script> Extra Long Surname'
        : 'FAKE Trader ' + (i + 1),
      telegramUsername: 'fake_tg_' + (i + 1),
      status: i % 10 === 0 ? 'blocked' : 'active',
      verified: i % 5 !== 0
    };
  });

  const FAKE_STATE = {
    role: roleParam,
    member: {
      name: isStress ? 'FAKE Very Long Trader Name 🚀 हिन्दी =1+1' : 'FAKE Preview Trader',
      mt5Id: '9990001',
      level: 'Silver',
      optIn: true,
      phone: '+91 9876543210',
      broker: 'Exness',
      needsProfileSetup: false
    },
    monthKey: '2026-12',
    monthName: 'December 2026',
    monthPoints: 340,
    daysLeft: 18,
    todayJournalDone: false,
    weekReviewDone: false,
    series: Array.from({ length: 31 }, function (_, i) {
      const d = i + 1;
      const dd = d < 10 ? '0' + d : String(d);
      if (d > 13) return { day: d, date: '2026-12-' + dd }; // google.script.run drops null values, so mimic that
      const dp = d % 3 === 0 ? 30 : 20;
      return { day: d, date: '2026-12-' + dd, dayPoints: dp, totalPoints: Math.min(340, d * 26) };
    }),
    milestones: [
      { id: 'm-100', title: 'Reward A', description: 'First milestone', pointsRequired: 100, remaining: 0, state: 'received', adminNote: '' },
      { id: 'm-300', title: 'Reward B', description: 'Second milestone', pointsRequired: 300, remaining: 0, state: 'ready', adminNote: '' },
      { id: 'm-600', title: 'Reward C', description: 'Third milestone', pointsRequired: 600, remaining: 260, state: 'locked', adminNote: '' },
      { id: 'm-1000', title: 'Free Mentorship', description: 'Top milestone', pointsRequired: 1000, remaining: 660, state: 'locked', adminNote: '' }
    ],
    entries: Array.from({ length: isStress ? 25 : 1 }, function (_, i) {
      return {
        id: 'j' + i, localDate: '2026-12-' + String(Math.max(1, 12 - (i % 12))).padStart(2, '0'),
        traded: i % 2 === 0,
        setupOrReason: longTitle,
        riskPercent: i % 2 === 0 ? '0.5' : '',
        followedPlan: true,
        learned: 'FAKE Waiting for candle close prevented early entry.'
      };
    }),
    lessons: [{ id: 'l1', title: longTitle, body: 'Clearly fake preview lesson.', link: 'https://example.com', completed: false }],
    sessions: [{ id: 's1', title: 'FAKE TEST SESSION: Weekly Tape Reading', body: 'Live Q&A', link: 'https://example.com', startsAt: '2026-12-13T15:00:00+05:30', endsAt: '2026-12-13T23:59:00+05:30', state: 'live' }],
    claims: [{ id: 'c1', monthKey: '2026-12', title: 'Reward A', status: 'pending', adminNote: '', memberEmail: 'fake1@example.com', memberName: 'FAKE Trader 1', mt5Id: '1000000' }],
    announcements: [{ id: 'a1', title: longTitle, body: 'Clearly fake preview announcement.', link: 'https://example.com', imageUrl: '', pinned: true, createdAt: '2026-12-01T10:00:00+05:30' }]
  };

  function makeRunner() {
    let onOk = function () {};
    let onErr = function () {};
    const ok = function (d) { setTimeout(function () { onOk({ ok: true, data: d }); }, 15); };
    const api = {
      withSuccessHandler: function (fn) { onOk = fn; return api; },
      withFailureHandler: function (fn) { onErr = fn; return api; },
      requestOtp: function () { ok({ message: 'We have emailed you a code. Check your inbox and spam folder.' }); },
      requestAdminOtp: function () { ok({ message: 'We have emailed you a code. Check your inbox and spam folder.' }); },
      verifyOtp: function () { ok({ token: 'fake-token-12345678901234567890', role: FAKE_STATE.role, mt5Id: '9990001' }); },
      getAccessStatus: function () { ok({ status: 'verified', mt5Id: '9990001' }); },
      recheckAccess: function () { ok({ status: 'pending', mt5Id: '9990001', message: 'Not verified yet. The list is updated daily.' }); },
      logout: function () { ok({}); },
      getHome: function () {
        ok({
          member: FAKE_STATE.member, monthKey: FAKE_STATE.monthKey, monthName: FAKE_STATE.monthName,
          monthPoints: FAKE_STATE.monthPoints, daysLeft: FAKE_STATE.daysLeft,
          nextMilestoneText: '260 lots to Reward C. 18 days left.',
          todayJournalDone: FAKE_STATE.todayJournalDone, series: FAKE_STATE.series,
          consistencyDays: Array.from({ length: 84 }, function (_, i) {
            const d = new Date(Date.UTC(2026, 11, 13) - (83 - i) * 86400000);
            const st = i % 5 === 0 ? 'none' : (i % 3 === 0 ? 'no-trade' : 'traded');
            return { date: d.toISOString().slice(0, 10), status: st };
          }),
          consistencyPct: 87,
          currentStreak: 12,
          milestones: FAKE_STATE.milestones,
          activeBonuses: [{ id: 'b1', title: 'FAKE December 100% Discipline Giveaway', body: 'Top 5 consistent traders win bonus access.', link: 'https://example.com', imageUrl: '', pinned: true }],
          latestAnnouncement: FAKE_STATE.announcements[0]
        });
      },
      getJournal: function () {
        ok({
          monthKey: FAKE_STATE.monthKey, monthName: FAKE_STATE.monthName, today: '2026-12-13',
          weekKey: '2026-12-07', todayDone: FAKE_STATE.todayJournalDone,
          weekReviewDone: FAKE_STATE.weekReviewDone, entries: FAKE_STATE.entries
        });
      },
      submitJournal: function () { FAKE_STATE.todayJournalDone = true; ok({}); },
      submitReview: function () { FAKE_STATE.weekReviewDone = true; ok({}); },
      getLearning: function () { ok({ lessons: FAKE_STATE.lessons, sessions: FAKE_STATE.sessions }); },
      completeLesson: function () { FAKE_STATE.lessons[0].completed = true; ok({}); },
      markAttendance: function () { FAKE_STATE.sessions[0].state = 'attended'; ok({}); },
      getRewards: function () { ok({ currentMonthKey: '2026-12', prevMonthKey: '2026-11', prevClaimDeadline: '2026-12-07', claimable: FAKE_STATE.milestones.map(function (m) { return Object.assign({ monthKey: '2026-12' }, m); }), claims: FAKE_STATE.claims }); },
      claimReward: function () { ok({}); },
      getLeaderboard: function () {
        ok({
          optedIn: true,
          rows: membersList.slice(0, isStress ? 100 : 3).map(function (m, idx) {
            return { rank: idx + 1, displayName: 'NFX VIP Member ' + (idx + 1), mt5Masked: '••••••' + m.mt5Id.slice(-2), lots: 500 - idx * 3, isMe: idx === 0 };
          })
        });
      },
      getAnnouncements: function () { ok({ items: FAKE_STATE.announcements, hasMore: false }); },
      updateProfile: function (_, name, optIn, phone, broker) {
        FAKE_STATE.member.name = name; FAKE_STATE.member.optIn = optIn;
        if (phone !== undefined) FAKE_STATE.member.phone = phone;
        if (broker !== undefined) FAKE_STATE.member.broker = broker;
        FAKE_STATE.member.needsProfileSetup = !FAKE_STATE.member.phone || !FAKE_STATE.member.broker;
        ok({});
      },

      // Admin mocks
      adminOverview: function () { ok({ activeMembers: membersList.length, pendingClaims: 1, todayJournals: 42, emailQuotaLeft: 1490, emailSendFailures: 0, lastVerificationAt: '2026-12-13T09:00:00+05:30', warnings: [] }); },
      adminListMembers: function (_, q, st, page) {
        const p = page || 1;
        const query = String(q || '').trim().toLowerCase();
        const filtered = membersList.filter(function (m) {
          if (st && st !== 'all' && m.status !== st) return false;
          if (!query) return true;
          return m.email.toLowerCase().indexOf(query) !== -1 || m.name.toLowerCase().indexOf(query) !== -1 || m.mt5Id.indexOf(query) !== -1;
        });
        ok({ items: filtered.slice((p - 1) * 50, p * 50), total: filtered.length, page: p, totalPages: Math.max(1, Math.ceil(filtered.length / 50)) });
      },
      adminSaveMember: function (_, m) {
        if (m.memberId) {
          const ex = membersList.find(function (x) { return x.memberId === m.memberId; });
          if (ex) { ex.email = m.email; ex.mt5Id = m.mt5Id; ex.name = m.name; ex.telegramUsername = m.telegramUsername; ex.verified = !!m.verified; }
          ok({ memberId: m.memberId });
        } else {
          const id = 'm-' + (membersList.length + 1);
          membersList.unshift({ memberId: id, email: m.email, mt5Id: m.mt5Id, name: m.name, telegramUsername: m.telegramUsername || '', status: 'active', verified: !!m.verified });
          ok({ memberId: id });
        }
      },
      adminSetStatus: function (_, memberId, status) {
        const ex = membersList.find(function (x) { return x.memberId === memberId; });
        if (ex) ex.status = status;
        ok({ status: status });
      },
      adminPreviewImport: function () { ok({ previewId: 'imp-1', added: [], changed: [], addedCount: 2, changedCount: 0, unchangedCount: 1, errors: [], errorCount: 0 }); },
      adminApplyImport: function () { ok({ added: 2, changed: 0 }); },
      adminPreviewVerification: function () { ok({ previewId: 'ver-1', rowCount: 10, newlyVerified: [], newlyVerifiedCount: 1, willLoseAccess: [], willLoseAccessCount: 0, unknownIds: [], unknownCount: 0, requiresSecondConfirm: false, errors: [] }); },
      adminApplyVerification: function () { ok({ newlyVerified: 1, removed: 0 }); },
      adminListContent: function (_, kind) { ok({ items: kind === 'lesson' ? FAKE_STATE.lessons : (kind === 'session' ? FAKE_STATE.sessions : FAKE_STATE.announcements) }); },
      adminSaveContent: function () { ok({ id: 'c-new' }); },
      adminPublish: function () { ok({}); },
      adminDeleteContent: function () { ok({}); },
      adminUploadImage: function () { ok({ fileId: 'fake-img-1', url: '' }); },
      adminPreviewLots: function () { ok({ previewId: 'p1', rowCount: 2, accountCount: 1, totalLots: 12.5, unknownIds: [], unknownCount: 0, accounts: [{ mt5Id: '9990001', name: 'FAKE TEST MEMBER', lots: 12.5 }], errors: [], errorCount: 0 }); },
      adminApplyLots: function () { ok({ added: 2, updated: 0 }); },
      adminGetRules: function () { ok({ milestones: FAKE_STATE.milestones.map(function (m) { return { id: m.id, title: m.title, points_required: m.pointsRequired, description: m.description, active: true }; }), levels: [{ name: 'Bronze', lifetime_points: 0 }] }); },
      adminSaveRules: function () { ok({ warning: '' }); },
      adminListClaims: function () { ok({ items: FAKE_STATE.claims }); },
      adminUpdateClaim: function (_, id, st, note) {
        const c = FAKE_STATE.claims.find(function (x) { return x.id === id; });
        if (c) { c.status = st; c.adminNote = note || ''; }
        ok({});
      },
      adminListActivity: function () { ok({ items: [{ id: 'a1', memberLabel: 'FAKE Trader 1 (1000000)', type: 'journal', points: 20, localDate: '2026-12-13', revokedAt: '', revokeReason: '' }] }); },
      adminRevokeActivity: function () { ok({}); },
      adminAddPoints: function () { ok({ id: 'a-new' }); },
      adminAuditLog: function () { ok({ items: [{ at: '2026-12-13T10:00:00+05:30', actor_email: 'admin@nitishfx.com', action: 'UPDATE_CLAIM', target_id: 'c1' }], hasMore: false }); }
    };
    return api;
  }

  window.google = { script: { run: makeRunner() } };
})();
