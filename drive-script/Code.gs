// Obsidian Tunes - Google Drive music script. Paste into script.google.com, set FOLDER_ID,
// then Deploy > Web app (Execute as: Me, Access: Anyone). To update: Deploy > Manage deployments > Edit > New version.
var FOLDER_ID = 'PASTE_YOUR_FOLDER_ID_HERE';
var TOKEN = '';   // optional: set a long random string, then append ?token=THAT to the web-app URL you paste in the app

var AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;

function doGet(e) {
  if (TOKEN && (!e || !e.parameter || e.parameter.token !== TOKEN)) {
    return json_({ error: 'unauthorized' });
  }
  if (e && e.parameter && e.parameter.id) {
    return file_(e.parameter.id);
  }
  var out = [];
  var root = DriveApp.getFolderById(FOLDER_ID);
  walk_(root, root.getName(), 0, out);
  return json_(out);
}

function file_(id) {
  try {
    var f = DriveApp.getFileById(id);
    var isAudio = f.getMimeType().indexOf('audio/') === 0 || AUDIO.test(f.getName());
    if (!isAudio || !inFolder_(f, 0)) return json_({ error: 'not an allowed file' });
    if (f.getSize() > 45 * 1024 * 1024) return json_({ error: 'file too large (max 45 MB)' });
    var blob = f.getBlob();
    return json_({
      name: f.getName(),
      mime: blob.getContentType(),
      data: Utilities.base64Encode(blob.getBytes())
    });
  } catch (err) {
    return json_({ error: String(err) });
  }
}

function inFolder_(item, depth) {
  if (depth > 6) return false;
  var parents = item.getParents();
  while (parents.hasNext()) {
    var p = parents.next();
    if (p.getId() === FOLDER_ID || inFolder_(p, depth + 1)) return true;
  }
  return false;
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
