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
  const lock = byId("lock-stats");
  let attempt = 0;

  async function load(key) {
    const id = ++attempt;
    status.textContent = "Checking the latest Garmin sync…";
    lock.hidden = false;
    try {
      const response = await fetch("data/garmin.enc.json", { cache: "no-cache" });
      if (id !== attempt) return;
      if (response.status === 404) {
        status.textContent = "Your key is ready. The first Garmin snapshot is still pending.";
        return;
      }
      if (!response.ok) throw new Error("Snapshot is unavailable");
      const data = await decrypt(await response.json(), key);
      if (id !== attempt) return;
      onReport(data);
      status.textContent = `Unlocked on this device · Garmin snapshot ${new Date(data.updated).toLocaleString()}`;
      label.textContent = "Replace key";
    } catch {
      if (id !== attempt) return;
      onReport(null);
      status.textContent = "Could not unlock the snapshot. Check that you selected your Freiburg dashboard key.";
    }
  }

  field.addEventListener("change", async () => {
    const file = field.files[0];
    field.value = "";
    if (!file) return;
    if (file.size > 20000) {
      status.textContent = "Select the Freiburg dashboard key (.pem).";
      return;
    }
    try {
      const pem = await file.text();
      const encoded = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
      const key = await crypto.subtle.importKey(
        "pkcs8", bytes(encoded), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"],
      );
      try { await keyStore("readwrite", (store) => store.put(key, KEY_ID)); } catch {}
      await load(key);
    } catch {
      status.textContent = "This file is not a compatible Freiburg dashboard key.";
    }
  });

  lock.addEventListener("click", async () => {
    ++attempt;
    onReport(null);
    label.textContent = "Unlock Garmin data";
    lock.hidden = true;
    try {
      await keyStore("readwrite", (store) => store.delete(KEY_ID));
      status.textContent = "Garmin stats are locked on this device.";
    } catch {
      status.textContent = "Stats are hidden. Clear this site’s browser data to remove the saved key.";
    }
  });

  keyStore("readonly", (store) => store.get(KEY_ID)).then((key) => {
    if (key && !attempt) load(key);
  }).catch(() => {});
}
