function pointRuleMap_() {
  const map = {};
  readTab_('PointRules').forEach(function (r) {
    map[String(r.type)] = { points: Number(r.points) || 0, enabled: toBool_(r.enabled) };
  });
  return map;
}

function memberPoints_(memberId, monthKey) {
  const rows = readTab_('Activity');
  let monthPoints = 0;
  let lifetimePoints = 0;
  const dailyMap = {};

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.member_id !== memberId || r.revoked_at) continue;
    const pts = Number(r.points) || 0;
    lifetimePoints += pts;
    if (String(r.month_key) === String(monthKey)) {
      monthPoints += pts;
      const d = String(r.local_date || '');
      dailyMap[d] = (dailyMap[d] || 0) + pts;
    }
  }
  return { monthPoints: monthPoints, lifetimePoints: lifetimePoints, dailyMap: dailyMap };
}

function currentLevel_(lifetimePoints, levels) {
  const sorted = (levels || readTab_('Levels')).slice().sort(function (a, b) {
    return (Number(b.lifetime_points) || 0) - (Number(a.lifetime_points) || 0);
  });
  for (let i = 0; i < sorted.length; i++) {
    if (lifetimePoints >= (Number(sorted[i].lifetime_points) || 0)) {
      return String(sorted[i].name);
    }
  }
  return 'Bronze';
}

function daysInMonth_(monthKey) {
  const parts = String(monthKey).split('-');
  return new Date(Date.UTC(Number(parts[0]), Number(parts[1]), 0)).getUTCDate();
}

function daysLeftInMonth_(monthKey, nowDate) {
  const today = istDate_(nowDate);
  if (today.slice(0, 7) !== monthKey) return 0;
  const day = Number(today.slice(8, 10));
  return Math.max(0, daysInMonth_(monthKey) - day);
}

function claimDeadlineDate_(monthKey) {
  const parts = String(monthKey).split('-');
  let y = Number(parts[0]);
  let m = Number(parts[1]) + 1;
  if (m > 12) { m = 1; y += 1; }
  return y + '-' + (m < 10 ? '0' + m : String(m)) + '-07';
}

function canClaimMonth_(monthKey, nowDate) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey))) return false;
  const today = istDate_(nowDate);
  const currentMonth = today.slice(0, 7);
  if (monthKey > currentMonth) return false;
  if (monthKey === currentMonth) return true;
  return today <= claimDeadlineDate_(monthKey);
}

function dailySeries_(monthKey, dailyMap, nowDate) {
  const totalDays = daysInMonth_(monthKey);
  const today = istDate_(nowDate);
  const currentMonth = today.slice(0, 7);
  const maxDay = monthKey === currentMonth ? Number(today.slice(8, 10)) : (monthKey < currentMonth ? totalDays : 0);
  const series = [];
  let running = 0;
  for (let d = 1; d <= totalDays; d++) {
    const dd = d < 10 ? '0' + d : String(d);
    const dateStr = monthKey + '-' + dd;
    const pts = d <= maxDay ? (dailyMap[dateStr] || 0) : null;
    if (pts !== null) running += pts;
    series.push({
      day: d,
      date: dateStr,
      dayPoints: pts,
      totalPoints: pts !== null ? running : null
    });
  }
  return series;
}

function milestoneStates_(monthPoints, milestones, claims, monthKey, canClaim) {
  const claimMap = {};
  (claims || []).forEach(function (c) {
    if (String(c.month_key) === String(monthKey)) claimMap[c.milestone_id] = c;
  });

  return (milestones || []).filter(function (m) {
    return toBool_(m.active);
  }).sort(function (a, b) {
    return (Number(a.points_required) || 0) - (Number(b.points_required) || 0);
  }).map(function (m) {
    const req = Number(m.points_required) || 0;
    const c = claimMap[m.id];
    let state = 'locked';
    let note = '';
    if (c) {
      state = c.status === 'fulfilled' ? 'received' : String(c.status);
      note = String(c.admin_note || '');
    } else if (monthPoints >= req) {
      state = canClaim ? 'ready' : 'closed';
    }
    return {
      id: m.id,
      title: String(m.title),
      description: String(m.description || ''),
      pointsRequired: req,
      remaining: Math.max(0, req - monthPoints),
      state: state,
      adminNote: note
    };
  });
}

function maxMonthlyAchievable_(monthKey, rules, contentRows) {
  const days = daysInMonth_(monthKey);
  const r = rules || pointRuleMap_();
  const jPts = r.journal && r.journal.enabled ? r.journal.points : 0;
  const pPts = r.plan && r.plan.enabled ? r.plan.points : 0;
  const revPts = r.review && r.review.enabled ? r.review.points : 0;
  const sesPts = r.session && r.session.enabled ? r.session.points : 0;
  const lesPts = r.lesson && r.lesson.enabled ? r.lesson.points : 0;
  const pubLessons = (contentRows || []).filter(function (c) { return c.kind === 'lesson' && toBool_(c.published); }).length;
  const pubSessions = (contentRows || []).filter(function (c) { return c.kind === 'session' && toBool_(c.published); }).length;
  return days * (jPts + pPts) + 4 * revPts + pubLessons * lesPts + pubSessions * sesPts;
}
