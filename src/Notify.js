function logEmailError_(kind, toEmail, errObj) {
  const msg = errObj && errObj.message ? errObj.message : String(errObj || 'Unknown mail error');
  console.error('Email ' + kind + ' failed:', msg);
  try {
    audit_(toEmail, 'EMAIL_SEND_FAILED', kind, { error: msg });
  } catch (e) {
    console.error('audit_ failed during EMAIL_SEND_FAILED:', e);
  }
}

function brevoReady_() {
  return Boolean(prop_('BREVO_API_KEY') && prop_('MAIL_FROM'));
}

// Gmail sends first. Brevo is the backup when Gmail refuses and its two Script Properties are set.
function sendMail_(kind, toEmail, subject, body) {
  const replyTo = prop_('ADMIN_EMAILS').split(',')[0].trim();
  if (MailApp.getRemainingDailyQuota() < 1) {
    logEmailError_(kind, toEmail, 'Daily MailApp quota exhausted');
  } else {
    const opts = { name: 'NFX | VIP 2.0' };
    if (replyTo) opts.replyTo = replyTo;
    try {
      GmailApp.sendEmail(toEmail, subject, body, opts);
      return true;
    } catch (e) {
      logEmailError_(kind, toEmail, e);
    }
  }
  if (!brevoReady_()) return false;
  try {
    const mail = { sender: { name: 'NFX | VIP 2.0', email: prop_('MAIL_FROM') }, to: [{ email: toEmail }], subject: subject, textContent: body };
    if (replyTo) mail.replyTo = { email: replyTo };
    const res = UrlFetchApp.fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'api-key': prop_('BREVO_API_KEY') },
      payload: JSON.stringify(mail),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code >= 200 && code < 300) return true;
    logEmailError_(kind, toEmail, 'Brevo ' + code + ': ' + String(res.getContentText()).slice(0, 200));
  } catch (e) {
    logEmailError_(kind, toEmail, e);
  }
  return false;
}

function sendOtpEmail_(toEmail, code) {
  return sendMail_('otp', toEmail, 'Your NFX | VIP 2.0 login code: ' + code,
    'Hi,\n\nUse this ' + code.length + '-digit code to sign in to NFX | VIP 2.0:\n\n' +
    code + '\n\nIt expires in 5 minutes. If you did not request this, you can ignore this email.');
}

function sendClaimEmail_(toEmail, title, status, note) {
  if (!toEmail) return false;
  return sendMail_('claim', toEmail, 'NFX | VIP 2.0 Reward Update: ' + title,
    'Your reward claim for "' + title + '" is now: ' + status + '.' +
    (note ? '\n\nNote from admin: ' + note : ''));
}

function sendTelegramAlert_(text) {
  const token = prop_('TELEGRAM_BOT_TOKEN');
  const chatId = prop_('TELEGRAM_CHAT_ID');
  if (!token || !chatId) return false;
  try {
    UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(token) + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ chat_id: chatId, text: String(text) }),
      muteHttpExceptions: true
    });
    return true;
  } catch (e) {
    console.error('Telegram alert failed:', e);
    return false;
  }
}
