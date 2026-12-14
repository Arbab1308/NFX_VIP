function setupProject() {
  const active = Session.getActiveUser().getEmail();
  const effective = Session.getEffectiveUser().getEmail();
  if (!active || !effective || active.toLowerCase() !== effective.toLowerCase()) {
    return err_('FORBIDDEN', 'Only the script owner can run setupProject.');
  }

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('OTP_PEPPER')) {
    props.setProperty('OTP_PEPPER', Utilities.getUuid() + Utilities.getUuid());
  }
  if (!props.getProperty('WEBHOOK_SECRET')) {
    props.setProperty('WEBHOOK_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }

  let sheetId = props.getProperty('SHEET_ID');
  let ss;
  if (sheetId) {
    ss = SpreadsheetApp.openById(sheetId);
  } else {
    ss = SpreadsheetApp.create('NFX | VIP 2.0 Database');
    sheetId = ss.getId();
    props.setProperty('SHEET_ID', sheetId);
  }

  const names = Object.keys(SCHEMA_);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      const cols = SCHEMA_[name];
      const header = sheet.getRange(1, 1, 1, cols.length);
      header.setNumberFormat('@');
      header.setValues([cols]);
      sheet.setFrozenRows(1);
    }
  }
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) ss.deleteSheet(defaultSheet);

  if (!props.getProperty('DRIVE_FOLDER_ID')) {
    const folder = DriveApp.createFolder('NFX | VIP 2.0 Announcements');
    props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  }

  if (!props.getProperty('ADMIN_EMAILS')) {
    props.setProperty('ADMIN_EMAILS', effective.toLowerCase());
  }
  if (!props.getProperty('SUPPORT_CONTACT')) {
    props.setProperty('SUPPORT_CONTACT', 'https://t.me/NitishFxEliteXBot');
  }

  const now = istNow_();
  if (readTab_('Milestones').length === 0) {
    writeTab_('Milestones', [
      { id: 'm-100', points_required: 100, title: 'Reward A', description: 'First monthly discipline milestone', active: true, sort: 1 },
      { id: 'm-300', points_required: 300, title: 'Reward B', description: 'Consistent execution milestone', active: true, sort: 2 },
      { id: 'm-600', points_required: 600, title: 'Reward C', description: 'High-consistency milestone', active: true, sort: 3 },
      { id: 'm-1000', points_required: 1000, title: 'Free Mentorship', description: 'Elite X or private 1-on-1 session', active: true, sort: 4 }
    ]);
  }
  if (readTab_('Levels').length === 0) {
    writeTab_('Levels', [
      { name: 'Bronze', lifetime_points: 0 },
      { name: 'Silver', lifetime_points: 1500 },
      { name: 'Gold', lifetime_points: 4000 },
      { name: 'Elite', lifetime_points: 9000 },
      { name: 'GOAT', lifetime_points: 18000 }
    ]);
  }
  if (readTab_('PointRules').length === 0) {
    writeTab_('PointRules', [
      { type: 'journal', points: 20, enabled: true },
      { type: 'plan', points: 10, enabled: true },
      { type: 'lesson', points: 25, enabled: true },
      { type: 'session', points: 30, enabled: true },
      { type: 'review', points: 25, enabled: true }
    ]);
  }
  // Seed one verified test member using the owner's email (remove before launch)
  if (readTab_('Members').length === 0) {
    appendRow_('Members', {
      member_id: Utilities.getUuid(),
      email: effective.toLowerCase(),
      mt5_id: '9990001',
      name: 'Test Member (Owner)',
      telegram_username: '',
      status: 'active',
      leaderboard_opt_in: false,
      verified: true,
      verified_at: now,
      created_at: now,
      updated_at: now
    });
  }

  return ok_({ sheetId: sheetId, folderId: props.getProperty('DRIVE_FOLDER_ID') });
}
