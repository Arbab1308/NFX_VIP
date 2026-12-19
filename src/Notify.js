function logEmailError_(kind, toEmail, errObj) {
  const msg = errObj && errObj.message ? errObj.message : String(errObj || 'Unknown mail error');
  console.error('MailApp ' + kind + ' failed:', msg);
  try {
    audit_(toEmail, 'EMAIL_SEND_FAILED', kind, { error: msg });
  } catch (e) {
    console.error('audit_ failed during EMAIL_SEND_FAILED:', e);
  }
}

function sendOtpEmail_(toEmail, code) {
  if (MailApp.getRemainingDailyQuota() < 1) {
    logEmailError_('otp', toEmail, 'Daily MailApp quota exhausted');
    return false;
  }
  const replyTo = prop_('ADMIN_EMAILS').split(',')[0].trim();
  const subject = 'Your NFX | VIP 2.0 login code: ' + code;
  const body = 'Hi,\n\nUse this 6-digit code to sign in to NFX | VIP 2.0:\n\n' +
    code + '\n\nIt expires in 5 minutes. If you did not request this, you can ignore this email.';
  const opts = { name: 'NFX | VIP 2.0' };
  if (replyTo) opts.replyTo = replyTo;
  try {
    GmailApp.sendEmail(toEmail, subject, body, opts);
    return true;
  } catch (e) {
    logEmailError_('otp', toEmail, e);
    return false;
  }
}

function sendClaimEmail_(toEmail, title, status, note) {
  if (!toEmail || MailApp.getRemainingDailyQuota() < 1) {
    if (toEmail) logEmailError_('claim', toEmail, 'Daily MailApp quota exhausted');
    return false;
  }
  const subject = 'NFX | VIP 2.0 Reward Update: ' + title;
  const body = 'Your reward claim for "' + title + '" is now: ' + status + '.' +
    (note ? '\n\nNote from admin: ' + note : '');
  try {
    GmailApp.sendEmail(toEmail, subject, body);
    return true;
  } catch (e) {
    logEmailError_('claim', toEmail, e);
    return false;
  }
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
