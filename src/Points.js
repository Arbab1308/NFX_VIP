// Rewards run on lots traded under the IB. Lots come from the Lots tab (CSV upload or CRM webhook),
// keyed by MT5 ID and trade date, plus admin "manual" adjustments in Activity.
function round2_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function lotsTotals_(monthKey) {
  const byMt5 = {};
  readTab_('Lots').forEach(function (r) {
    const id = String(r.mt5_id || '');
    const lots = Number(r.lots) || 0;
    if (!id || !lots) return;
    const t = byMt5[id] || (byMt5[id] = { month: 0, lifetime: 0, daily: {} });
    t.lifetime += lots;
    if (String(r.month_key) === String(monthKey)) {
      t.month += lots;
      const d = String(r.trade_date || '');
      t.daily[d] = (t.daily[d] || 0) + lots;
    }
  });
  return byMt5;
}

function manualTotals_(monthKey) {
  const byMember = {};
  readTab_('Activity').forEach(function (a) {
    if (a.type !== 'manual' || a.revoked_at) return;
    const lots = Number(a.points) || 0;
    const t = byMember[a.member_id] || (byMember[a.member_id] = { month: 0, lifetime: 0, daily: {} });
    t.lifetime += lots;
    if (String(a.month_key) === String(monthKey)) {
      t.month += lots;
      const d = String(a.local_date || '');
      t.daily[d] = (t.daily[d] || 0) + lots;
    }
  });
  return byMember;
}

// Returns month and lifetime lots for one member. Field names kept for the existing UI contract.
function memberPoints_(memberId, monthKey, members, lotsByMt5, manualByMember) {
  const m = (members || readTab_('Members')).find(function (x) { return x.member_id === memberId; });
  const a = (lotsByMt5 || lotsTotals_(monthKey))[String((m && m.mt5_id) || '')] || { month: 0, lifetime: 0, daily: {} };
  const b = (manualByMember || manualTotals_(monthKey))[memberId] || { month: 0, lifetime: 0, daily: {} };
  const dailyMap = {};
  [a.daily, b.daily].forEach(function (src) {
    Object.keys(src).forEach(function (d) { dailyMap[d] = round2_((dailyMap[d] || 0) + src[d]); });
  });
  return {
    monthPoints: round2_(a.month + b.month),
    lifetimePoints: round2_(a.lifetime + b.lifetime),
    dailyMap: dailyMap
  };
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
    if (pts !== null) running = round2_(running + pts);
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
    if (String(c.month_key) !== String(monthKey)) return;
    const cur = claimMap[c.milestone_id];
    // A live claim beats declined ones; among declined ones the last row is the latest.
    if (!cur || cur.status === 'rejected') claimMap[c.milestone_id] = c;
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
      if (state === 'rejected' && canClaim && monthPoints >= req) state = 'ready';
    } else if (monthPoints >= req) {
      state = canClaim ? 'ready' : 'closed';
    }
    return {
      id: m.id,
      title: String(m.title),
      description: String(m.description || ''),
      pointsRequired: req,
      remaining: round2_(Math.max(0, req - monthPoints)),
      state: state,
      adminNote: note
    };
  });
}
