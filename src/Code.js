function doGet() {
  const tpl = HtmlService.createTemplateFromFile('Index');
  tpl.supportContact = prop_('SUPPORT_CONTACT');
  return tpl.evaluate()
    .setTitle('NFX | VIP 2.0')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// CRM webhook: POST JSON { "secret": "<WEBHOOK_SECRET>", "rows": [{ "mt5_id": "123456", "date": "2026-12-14", "lots": 2.5 }] }
// Each row is the full daily total for that MT5 ID and date; it replaces the stored value.
function doPost(e) {
  const out = function (obj) {
    return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  };
  let body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out(err_('BAD_JSON', 'Body must be JSON.')); }
  const secret = prop_('WEBHOOK_SECRET');
  if (!secret || typeof body.secret !== 'string' || sha256_(body.secret) !== sha256_(secret)) {
    return out(err_('UNAUTHORIZED', 'Invalid secret.'));
  }
  if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 5000) {
    return out(err_('INVALID_INPUT', 'rows must be a list of 1 to 5000 items.'));
  }
  const parsed = normalizeLotRows_(body.rows);
  if (parsed.errors.length) return out(err_('INVALID_ROWS', parsed.errors.slice(0, 20).join(' | ')));
  const res = upsertLots_(parsed.rows, 'crm');
  audit_('crm-webhook', 'IMPORT_LOTS', 'webhook', res);
  return out(ok_(res));
}
