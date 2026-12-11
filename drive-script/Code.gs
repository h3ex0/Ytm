/**
 * Obsidian Tunes — Google Drive music lister.
 * Paste into script.google.com, set FOLDER_ID (and optionally TOKEN), then
 * Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 * Keep this file's real values private: do not commit your folder ID or token.
 */
var FOLDER_ID = 'PASTE_YOUR_FOLDER_ID_HERE';
var TOKEN = '';   // optional: set a long random string, then append ?token=THAT to the web-app URL you paste in the app

var AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;

function doGet(e) {
  if (TOKEN && (!e || !e.parameter || e.parameter.token !== TOKEN)) return json_({ error: 'unauthorized' });
  var out = [];
  walk_(DriveApp.getFolderById(FOLDER_ID), '', 0, out);
  return json_(out);
}

function walk_(folder, artist, depth, out) {
  var name = artist || folder.getName();
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    if (f.getMimeType().indexOf('audio/') === 0 || AUDIO.test(f.getName())) {
      try {
        if (f.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK && f.getSharingAccess() !== DriveApp.Access.ANYONE) {
          f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);   // needed so the browser can stream it
        }
      } catch (err) { /* ignore files we cannot re-share */ }
      out.push({ id: f.getId(), name: f.getName(), artist: name, mime: f.getMimeType() });
    }
  }
  if (depth < 3) {
    var subs = folder.getFolders();
    while (subs.hasNext()) { var s = subs.next(); walk_(s, s.getName(), depth + 1, out); }
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
