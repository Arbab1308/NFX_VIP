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
