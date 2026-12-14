const TELEGRAM_BOT_URL_ = 'https://t.me/NitishFxEliteXBot';

function isValidEmail_(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.length <= 160;
}

function isValidMt5_(mt5Id) {
  return typeof mt5Id === 'string' && /^\d{5,12}$/.test(mt5Id.trim());
}

function adminEmails_() {
  return prop_('ADMIN_EMAILS').split(',').map(function (s) {
    return s.trim().toLowerCase();
  }).filter(Boolean);
}

function isAdminEmail_(email) {
  return adminEmails_().indexOf(String(email || '').trim().toLowerCase()) !== -1;
}

function isKnownEmail_(email) {
  const clean = email.trim().toLowerCase();
  if (isAdminEmail_(clean)) return true;
  return readTab_('Members').some(function (m) {
    return String(m.email || '').toLowerCase() === clean;
  });
}

function generateOtpCode_(pepper) {
  const hex = sha256_(Utilities.getUuid() + pepper);
  const num = parseInt(hex.slice(0, 8), 16) % 1000000;
  return ('000000' + num).slice(-6);
}

function issueOtp_(email, mt5Id, purpose) {
  const clean = email.trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const coolKey = 'cool:' + clean;
  if (cache.get(coolKey)) {
    return err_('RATE_LIMIT', 'Please wait 60 seconds before requesting another code.');
  }

  const hrKey = 'hr:' + clean + ':' + Math.floor(Date.now() / 3600000);
  const hrCount = Number(cache.get(hrKey) || '0');
  if (hrCount >= 5) {
    return err_('RATE_LIMIT', 'Too many codes requested this hour. Try again later.');
  }

  if (purpose === 'member' && !isKnownEmail_(clean) && !takeUnknownOtpSlot_()) {
    return ok_({ message: 'We have emailed you a code. Check your inbox and spam folder.' });
  }

  const pepper = prop_('OTP_PEPPER');
  const code = generateOtpCode_(pepper);
  const payload = {
    hash: sha256_(code + pepper),
    mt5Id: mt5Id || '',
    purpose: purpose,
    tries: 0,
    exp: Date.now() + 300000
  };

  if (!sendOtpEmail_(clean, code)) {
    return err_('QUOTA_EXCEEDED', 'Daily email limit reached. Contact support.');
  }

  cache.put('otp:' + clean, JSON.stringify(payload), 300);
  cache.put(coolKey, '1', 60);
  cache.put(hrKey, String(hrCount + 1), 3600);
  return ok_({ message: 'We have emailed you a code. Check your inbox and spam folder.' });
}

// Unknown emails share a daily cap, and always leave UNKNOWN_QUOTA_RESERVE_ sends for real members.
const UNKNOWN_OTP_DAILY_CAP_ = 100;
const UNKNOWN_QUOTA_RESERVE_ = 20;

function takeUnknownOtpSlot_() {
  if (MailApp.getRemainingDailyQuota() < UNKNOWN_QUOTA_RESERVE_) return false;
  return withLock_(function () {
    const props = PropertiesService.getScriptProperties();
    const today = istDate_();
    let state = {};
    try { state = JSON.parse(props.getProperty('UNKNOWN_OTP_DAY') || '{}'); } catch (e) {}
    const used = state.d === today ? Number(state.n) || 0 : 0;
    if (used >= UNKNOWN_OTP_DAILY_CAP_) return false;
    props.setProperty('UNKNOWN_OTP_DAY', JSON.stringify({ d: today, n: used + 1 }));
    return true;
  });
}

function createSession_(memberId, role, email, mt5Id, hours) {
  const pepper = prop_('OTP_PEPPER');
  const token = Utilities.getUuid() + '-' + Utilities.getUuid();
  const now = new Date();
  const exp = new Date(now.getTime() + (hours || 48) * 3600000);
  withLock_(function () {
    const nowIso = istNow_(now);
    const all = readTab_('Sessions');
    const live = all.filter(function (r) { return String(r.expires_at) > nowIso; });
    if (live.length < all.length) writeTab_('Sessions', live);
    appendRow_('Sessions', {
      token_hash: sha256_(token + pepper),
      member_id: memberId || '',
      role: role,
      email: email,
      mt5_id: mt5Id || '',
      expires_at: istNow_(exp),
      created_at: nowIso
    });
  });
  return token;
}

// TEMPORARY test accounts that log in without an OTP, for manual QA. Member portal only, never admin.
// Each needs an active, verified member row with this exact email + MT5 ID.
// Anyone who knows these pairs can open these test portals, so keep only fake data in them.
const TEST_LOGINS_ = {
  'test1.nfx@gmail.com': '550011',
  'test2.nfx@gmail.com': '550022',
  'test3.nfx@gmail.com': '550033'
};

function isTestLogin_(email, mt5Id) {
  const e = String(email || '').trim().toLowerCase();
  return TEST_LOGINS_.hasOwnProperty(e) && TEST_LOGINS_[e] === String(mt5Id || '').trim();
}

function requestOtp(email, mt5Id) {
  if (!isValidEmail_(email)) return err_('INVALID_EMAIL', 'Enter a valid email address.');
  if (!isValidMt5_(mt5Id)) return err_('INVALID_MT5', 'MT5 ID is digits only (5 to 12 digits).');
  if (isTestLogin_(email, mt5Id)) {
    const clean = email.trim().toLowerCase();
    const mt5 = mt5Id.trim();
    const m = readTab_('Members').find(function (r) {
      return String(r.email || '').toLowerCase() === clean && String(r.mt5_id || '') === mt5;
    });
    if (m && m.status === 'active' && toBool_(m.verified)) {
      const token = createSession_(m.member_id, 'member', clean, mt5, 48);
      audit_(clean, 'TEST_LOGIN', m.member_id, { mt5_id: mt5 });
      return ok_({ directLogin: true, token: token, role: 'member', mt5Id: mt5 });
    }
  }
  return issueOtp_(email, mt5Id.trim(), 'member');
}

function requestAdminOtp(email) {
  if (!isValidEmail_(email)) return err_('INVALID_EMAIL', 'Enter a valid email address.');
  const clean = email.trim().toLowerCase();
  if (!isAdminEmail_(clean)) {
    return ok_({ message: 'We have emailed you a code. Check your inbox and spam folder.' });
  }
  return issueOtp_(clean, '', 'admin');
}

function verifyOtp(email, code) {
  if (!isValidEmail_(email)) return err_('INVALID_EMAIL', 'Enter a valid email address.');
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) return err_('INVALID_CODE', 'Enter the 6-digit code from your email.');

  const clean = email.trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const otpKey = 'otp:' + clean;
  const raw = cache.get(otpKey);
  if (!raw) return err_('OTP_EXPIRED', 'Code expired or not found. Request a new code.');

  const stored = JSON.parse(raw);
  if (Date.now() > stored.exp) {
    cache.remove(otpKey);
    return err_('OTP_EXPIRED', 'Code expired. Request a new code.');
  }

  const pepper = prop_('OTP_PEPPER');
  if (sha256_(cleanCode + pepper) !== stored.hash) {
    stored.tries = (stored.tries || 0) + 1;
    if (stored.tries >= 5) {
      cache.remove(otpKey);
      return err_('TOO_MANY_TRIES', 'Too many wrong attempts. Request a new code.');
    }
    const remSec = Math.max(1, Math.ceil((stored.exp - Date.now()) / 1000));
    cache.put(otpKey, JSON.stringify(stored), remSec);
    return err_('WRONG_CODE', 'Wrong code. ' + (5 - stored.tries) + ' attempts left.');
  }

  cache.remove(otpKey);

  let role = 'pending';
  let memberId = '';
  const storedMt5 = String(stored.mt5Id || '');

  if (stored.purpose === 'admin' && isAdminEmail_(clean)) {
    role = 'admin';
  } else {
    const members = readTab_('Members');
    const match = members.find(function (m) {
      return String(m.email || '').toLowerCase() === clean && String(m.mt5_id || '') === storedMt5;
    });
    if (match && match.status === 'active' && toBool_(match.verified)) {
      role = 'member';
      memberId = match.member_id;
    }
  }

  const hrs = role === 'admin' ? 168 : 48;
  const token = createSession_(memberId, role, clean, storedMt5, hrs);
  return ok_({ token: token, role: role, mt5Id: storedMt5 });
}

function findSession_(token) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const pepper = prop_('OTP_PEPPER');
  const hash = sha256_(token + pepper);
  const nowIso = istNow_();
  const sessions = readTab_('Sessions');
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i];
    if (s.token_hash === hash) {
      if (String(s.expires_at) <= nowIso) return null;
      return s;
    }
  }
  return null;
}

function requireSession_(token, allowedRoles) {
  const s = findSession_(token);
  if (!s) return { error: err_('UNAUTHORIZED', 'Session expired. Please log in again.') };
  if (allowedRoles.indexOf(s.role) === -1) {
    return { error: err_('FORBIDDEN', 'You do not have access to this action.') };
  }
  if (s.role === 'admin') {
    if (!isAdminEmail_(s.email)) {
      return { error: err_('FORBIDDEN', 'Admin access revoked.') };
    }
    return { session: s };
  }
  if (s.role === 'member') {
    const member = readTab_('Members').find(function (m) {
      return m.member_id === s.member_id;
    });
    if (!member || member.status !== 'active' || !toBool_(member.verified)) {
      return { error: err_('LOCKED', 'Your dashboard is locked.') };
    }
    return { session: s, member: member };
  }
  return { session: s };
}

function getAccessStatus(token) {
  const res = requireSession_(token, ['pending', 'member', 'admin']);
  if (res.error) return res.error;
  const s = res.session;
  return ok_({
    role: s.role,
    status: s.role === 'pending' ? 'pending' : 'verified',
    mt5Id: s.mt5_id,
    telegramUrl: TELEGRAM_BOT_URL_
  });
}

function recheckAccess(token) {
  const res = requireSession_(token, ['pending', 'member']);
  if (res.error) return res.error;
  const s = res.session;
  if (s.role === 'member') {
    return ok_({ status: 'verified', mt5Id: s.mt5_id });
  }
  const match = readTab_('Members').find(function (m) {
    return String(m.email || '').toLowerCase() === String(s.email || '').toLowerCase() &&
      String(m.mt5_id || '') === String(s.mt5_id || '');
  });
  if (!match || match.status !== 'active' || !toBool_(match.verified)) {
    return ok_({
      status: 'pending',
      mt5Id: s.mt5_id,
      telegramUrl: TELEGRAM_BOT_URL_,
      message: 'Not verified yet. The list is updated daily.'
    });
  }
  withLock_(function () {
    const all = readTab_('Sessions');
    const updated = all.map(function (row) {
      if (row.token_hash === s.token_hash) {
        row.role = 'member';
        row.member_id = match.member_id;
      }
      return row;
    });
    writeTab_('Sessions', updated);
  });
  return ok_({ status: 'verified', mt5Id: s.mt5_id });
}

function logout(token) {
  if (typeof token !== 'string' || !token) return ok_({});
  const pepper = prop_('OTP_PEPPER');
  const hash = sha256_(token + pepper);
  withLock_(function () {
    const kept = readTab_('Sessions').filter(function (s) {
      return s.token_hash !== hash;
    });
    writeTab_('Sessions', kept);
  });
  return ok_({});
}
