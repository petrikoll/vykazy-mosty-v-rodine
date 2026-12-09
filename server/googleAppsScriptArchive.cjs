const { createHash, createHmac } = require("node:crypto");

const GOOGLE_SCRIPT_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
const GOOGLE_CONTENT_URL = /^https:\/\/script\.googleusercontent\.com\//;
const DRIVE_ID = /^[A-Za-z0-9_-]{10,150}$/;

function isRequested() {
  return Boolean(process.env.GOOGLE_APPS_SCRIPT_ARCHIVE_URL?.trim() || process.env.GOOGLE_APPS_SCRIPT_ARCHIVE_KEY?.trim());
}

function getConfig() {
  const url = process.env.GOOGLE_APPS_SCRIPT_ARCHIVE_URL?.trim();
  const key = process.env.GOOGLE_APPS_SCRIPT_ARCHIVE_KEY?.trim();
  const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim();
  if (!url && !key) return null;
  if (!GOOGLE_SCRIPT_URL.test(url || "") || !/^[A-Za-z0-9_-]{43,128}$/.test(key || "") || !DRIVE_ID.test(rootFolderId || "")) {
    return null;
  }
  return { url, key, rootFolderId };
}

async function request(action, payload = {}) {
  const config = getConfig();
  if (!config) throw new Error("Archiv Apps Script nemá kompletní serverové nastavení.");
  const timestamp = Date.now();
  const data = JSON.stringify({ action, rootFolderId: config.rootFolderId, ...payload });
  const signature = createHmac("sha256", config.key).update(timestamp + "\n" + data).digest("base64url");
  const signal = AbortSignal.timeout(90000);
  let result;
  try {
    let response = await fetch(config.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ timestamp, data, signature }),
      redirect: "manual",
      signal,
    });
    if ([301, 302, 303].includes(response.status)) {
      const location = response.headers.get("location") || "";
      if (!GOOGLE_CONTENT_URL.test(location)) throw new Error("Unexpected redirect");
      response = await fetch(location, { redirect: "error", signal });
    }
    if (!response.ok) throw new Error("Unexpected HTTP status");
    result = await response.json();
  } catch {
    throw new Error("Server archivu Google neodpověděl. Zkuste akci znovu.");
  }
  if (!result?.ok) {
    throw new Error({
      unauthorized: "Portál nemá platné oprávnění k archivu Apps Script.",
      configuration: "Apps Script nemá nastavenou stejnou složku archivu jako portál.",
      not_found: "Soubor se v archivu Google nenašel nebo k němu aplikace nemá přístup.",
      unsupported: "Soubor nebo jeho velikost archiv nepodporuje.",
      busy: "Archiv je právě vytížený. Zkuste akci znovu.",
    }[result?.code] || "Google Disk operaci s archivem nedokončil. Zkuste akci znovu.");
  }
  return result;
}

async function uploadFile({ name, mimeType, buffer, pathSegments = [] }) {
  const contentHash = createHash("sha256").update(buffer).digest("hex");
  const archiveKey = createHash("sha256")
    .update(JSON.stringify([name, mimeType, pathSegments, contentHash]))
    .digest("hex");
  const result = await request("upload", {
    name, mimeType, pathSegments, archiveKey, base64: buffer.toString("base64"),
  });
  if (!DRIVE_ID.test(result.id || "")) throw new Error("Archiv nepotvrdil ID uloženého souboru.");
  return {
    uploaded: true,
    id: result.id,
    name,
    webViewLink: "https://drive.google.com/file/d/" + result.id + "/view",
  };
}

async function downloadFile(fileId) {
  const { base64 } = await request("download", { fileId });
  if (typeof base64 !== "string" || !base64.length) throw new Error("Archiv neposkytl obsah souboru.");
  return Buffer.from(base64, "base64");
}

async function trashFile(fileId) {
  await request("trash", { fileId });
  return { trashed: true };
}

async function verify() {
  const { rootFolderId } = await request("status");
  return rootFolderId === getConfig().rootFolderId;
}

module.exports = { isRequested, getConfig, uploadFile, downloadFile, trashFile, verify };
