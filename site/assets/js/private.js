import { byId } from "./util.js";

const KEY_ID = "freiburg-garmin";

function keyStore(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("freiburg-private", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("keys", mode);
      const request = action(transaction.objectStore("keys"));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}

function bytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function decrypt(payload, privateKey) {
  if (payload.version !== 1) throw new Error("Unsupported snapshot version");
  const raw = await crypto.subtle.decrypt("RSA-OAEP", privateKey, bytes(payload.key));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const report = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(payload.nonce) }, key, bytes(payload.data));
  return JSON.parse(new TextDecoder().decode(report));
}

export function initPrivate(onReport) {
  const field = byId("garmin-key");
  const label = byId("key-label");
  const status = byId("private-status");
  const deviceStatus = byId("device-status");
  const settings = byId("garmin-device");
  const setupLink = byId("garmin-setup-link");
  const forget = byId("lock-stats");
  const refreshInterval = 15 * 60 * 1000;
  let attempt = 0;
  let deviceKey = null;
  let lastSnapshot = null;
  let lastCheck = 0;

  function snapshotMessage() {
    return `Garmin snapshot · ${new Date(lastSnapshot).toLocaleString()}`;
  }

  async function load(key, remember = false) {
    const id = ++attempt;
    lastCheck = Date.now();
    if (!lastSnapshot) status.textContent = "Checking the latest Garmin sync…";
    try {
      const response = await fetch("data/garmin.enc.json", { cache: "no-cache" });
      if (id !== attempt) return;
      if (!response.ok && response.status !== 404) throw new Error("Snapshot is unavailable");
      const data = response.ok ? await decrypt(await response.json(), key) : null;
      if (id !== attempt) return;

      let saved = true;
      if (remember) {
        try { await keyStore("readwrite", (store) => store.put(key, KEY_ID)); } catch { saved = false; }
        if (id !== attempt) return;
      }
      deviceKey = key;
      forget.hidden = false;
      setupLink.hidden = true;
      label.textContent = "Replace dashboard key";
      deviceStatus.textContent = saved ? "This browser is set up. Garmin stats will appear automatically."
        : "Stats are available in this tab. The browser could not save the key.";

      if (!data) {
        status.textContent = lastSnapshot ? snapshotMessage() : "This browser is ready. The first Garmin snapshot is pending.";
        return;
      }
      if (lastSnapshot !== data.updated) onReport(data);
      lastSnapshot = data.updated;
      status.textContent = snapshotMessage();
    } catch {
      if (id !== attempt) return;
      status.textContent = lastSnapshot ? `${snapshotMessage()} · Refresh unavailable` : "Garmin stats could not be loaded.";
      deviceStatus.textContent = "Check your dashboard key or try again when the sync is available.";
    }
  }

  function refreshIfDue() {
    if (deviceKey && document.visibilityState === "visible" && Date.now() - lastCheck >= refreshInterval) {
      load(deviceKey);
    }
  }

  if (location.hash === "#garmin-device") settings.open = true;
  setupLink.addEventListener("click", () => { settings.open = true; });
  field.addEventListener("change", async () => {
    const file = field.files[0];
    field.value = "";
    if (!file) return;
    if (file.size > 20000) {
      deviceStatus.textContent = "Choose the Freiburg dashboard key (.pem).";
      return;
    }
    const id = ++attempt;
    try {
      const pem = await file.text();
      const encoded = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
      const key = await crypto.subtle.importKey(
        "pkcs8", bytes(encoded), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"],
      );
      if (id === attempt) await load(key, true);
    } catch {
      if (id === attempt) deviceStatus.textContent = "This file is not a compatible Freiburg dashboard key.";
    }
  });

  forget.addEventListener("click", async () => {
    ++attempt;
    deviceKey = null;
    lastSnapshot = null;
    onReport(null);
    label.textContent = "Choose dashboard key";
    setupLink.hidden = false;
    forget.hidden = true;
    status.textContent = "Synced stats appear automatically on a configured browser.";
    try {
      await keyStore("readwrite", (store) => store.delete(KEY_ID));
      deviceStatus.textContent = "This browser’s saved key was removed.";
    } catch {
      deviceStatus.textContent = "Stats are hidden. Clear this site’s browser data to remove the saved key.";
    }
  });

  keyStore("readonly", (store) => store.get(KEY_ID)).then((key) => {
    if (key && !attempt) {
      deviceKey = key;
      load(key);
    }
  }).catch(() => {});
  document.addEventListener("visibilitychange", refreshIfDue);
  window.setInterval(refreshIfDue, refreshInterval);
}
