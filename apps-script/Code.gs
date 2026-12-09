const ARCHIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const ARCHIVE_ID_PATTERN = /^[A-Za-z0-9_-]{10,150}$/;
const ARCHIVE_MAX_BYTES = 50 * 1024 * 1024;
const ARCHIVE_MAX_BASE64 = Math.ceil(ARCHIVE_MAX_BYTES / 3) * 4;

// Script Properties: ARCHIVE_ROOT_FOLDER_ID and ARCHIVE_SHARED_KEY.
function doPost(event) {
  let operation;
  try {
    const input = event && event.postData && event.postData.contents;
    if (!input || input.length > ARCHIVE_MAX_BASE64 + 32000) return archiveResponse_('unsupported');
    const config = PropertiesService.getScriptProperties();
    const key = config.getProperty('ARCHIVE_SHARED_KEY') || '';
    const rootId = config.getProperty('ARCHIVE_ROOT_FOLDER_ID') || '';
    const envelope = JSON.parse(input);
    if (!archiveAuthorized_(envelope, key)) return archiveResponse_('unauthorized');
    const request = JSON.parse(envelope.data);
    operation = request.action;
    if (!ARCHIVE_ID_PATTERN.test(rootId) || request.rootFolderId !== rootId) {
      return archiveResponse_('configuration');
    }

    if (operation === 'status') {
      return archiveRootWritable_(rootId) ? archiveResponse_(null, { rootFolderId: rootId }) : archiveResponse_('configuration');
    }
    if (operation === 'upload') return archiveUpload_(rootId, request);
    if (operation === 'download' || operation === 'trash') return archiveExisting_(rootId, request);
    return archiveResponse_('unsupported');
  } catch (error) {
    // Keep file names, credentials, PDF contents and provider exceptions out of the logs and response.
    console.warn('Mosty archive operation failed: ' + (['status', 'upload', 'download', 'trash'].includes(operation) ? operation : 'request'));
    return archiveResponse_('failed');
  }
}

function archiveAuthorized_(envelope, key) {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key) ||
      !Number.isSafeInteger(envelope.timestamp) ||
      Math.abs(Date.now() - envelope.timestamp) > 2 * 60 * 1000 ||
      typeof envelope.data !== 'string' ||
      typeof envelope.signature !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(envelope.signature)) return false;
  const signed = Utilities.computeHmacSha256Signature(
    envelope.timestamp + '\n' + envelope.data, key, Utilities.Charset.UTF_8);
  const expected = Utilities.base64EncodeWebSafe(signed).replace(/=+$/, '');
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ envelope.signature.charCodeAt(index);
  }
  return difference === 0;
}

function archiveRootWritable_(rootId) {
  const root = Drive.Files.get(rootId, { fields: 'mimeType,trashed,capabilities(canAddChildren)', supportsAllDrives: true });
  return root.mimeType === ARCHIVE_FOLDER_MIME && !root.trashed && Boolean(root.capabilities.canAddChildren);
}

function archiveUpload_(rootId, request) {
  const { name, mimeType, pathSegments, base64, archiveKey } = request;
  if (!archiveValidName_(name) || !Array.isArray(pathSegments) || pathSegments.length > 10 ||
      !pathSegments.every(archiveValidName_) ||
      !['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType) ||
      typeof archiveKey !== 'string' || !/^[a-f0-9]{64}$/.test(archiveKey) ||
      typeof base64 !== 'string' || !base64.length || base64.length > ARCHIVE_MAX_BASE64) {
    return archiveResponse_('unsupported');
  }
  const bytes = Utilities.base64Decode(base64);
  if (!bytes.length || bytes.length > ARCHIVE_MAX_BYTES) return archiveResponse_('unsupported');

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return archiveResponse_('busy');
  try {
    let parentId = rootId;
    for (const segment of pathSegments) {
      const existing = archiveFind_(
        parentId, "mimeType = '" + ARCHIVE_FOLDER_MIME + "' and name = '" + archiveEscape_(segment) + "'");
      parentId = (existing || Drive.Files.create(
        { name: segment, mimeType: ARCHIVE_FOLDER_MIME, parents: [parentId] },
        null, { fields: 'id', supportsAllDrives: true })).id;
    }
    const existing = archiveFind_(parentId, "appProperties has { key='mostyArchiveKey' and value='" + archiveKey + "' }");
    if (existing) return archiveResponse_(null, { id: existing.id });
    const blob = Utilities.newBlob(bytes, mimeType, name);
    const file = Drive.Files.create({
      name, parents: [parentId], appProperties: { mostyArchiveKey: archiveKey },
    }, blob, { fields: 'id', supportsAllDrives: true });
    return archiveResponse_(null, { id: file.id });
  } finally {
    lock.releaseLock();
  }
}

function archiveFind_(parentId, filter) {
  const response = Drive.Files.list({
    q: "'" + parentId + "' in parents and trashed = false and " + filter,
    fields: 'files(id)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    spaces: 'drive',
    pageSize: 1,
  });
  return (response.files || [])[0];
}

function archiveExisting_(rootId, request) {
  const id = request.fileId;
  if (typeof id !== 'string' || !ARCHIVE_ID_PATTERN.test(id) || id === rootId) return archiveResponse_('not_found');
  const file = archiveFileInfo_(id);
  if (!file || file.mimeType === ARCHIVE_FOLDER_MIME ||
      !archiveWithinRoot_(file, rootId)) return archiveResponse_('not_found');
  if (request.action === 'trash') {
    if (!file.trashed) Drive.Files.update({ trashed: true }, id, null, { fields: 'id', supportsAllDrives: true });
    return archiveResponse_();
  }
  if (file.trashed) return archiveResponse_('not_found');
  const bytes = DriveApp.getFileById(id).getBlob().getBytes();
  if (bytes.length > ARCHIVE_MAX_BYTES) return archiveResponse_('unsupported');
  return archiveResponse_(null, { base64: Utilities.base64Encode(bytes) });
}

function archiveWithinRoot_(file, rootId) {
  let parentId = (file.parents || [])[0];
  for (let level = 0; parentId && level < 30; level += 1) {
    if (parentId === rootId) return true;
    const parent = archiveFileInfo_(parentId);
    if (!parent || parent.trashed || parent.mimeType !== ARCHIVE_FOLDER_MIME) return false;
    parentId = (parent.parents || [])[0];
  }
  return false;
}

function archiveFileInfo_(id) {
  try {
    return Drive.Files.get(id, { fields: 'id,parents,trashed,mimeType', supportsAllDrives: true });
  } catch {
    return null;
  }
}

function archiveValidName_(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 512 &&
    !/[\u0000-\u001f]/.test(value);
}

function archiveEscape_(value) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function archiveResponse_(code, data) {
  const result = code ? { ok: false, code } : Object.assign({ ok: true }, data || {});
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
