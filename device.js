// This device's own key, and signed requests to the server. Shared by the kitchen page, the staff Home and pass.js.
// The browser keeps the key and signs with it, but won't hand it over, not even to this page.
// So there is no password or token in storage for another page on the same address to read.
const API = "https://xcolpextsojdtbfscvse.supabase.co/functions/v1/kitchen-app", REGION = "ap-northeast-1";                            // filled in by scripts/build.mjs
const keys = (mode, use) => new Promise((ok, no) => {
  const o = indexedDB.open("kitchen-device", 1);
  o.onupgradeneeded = () => o.result.createObjectStore("device");
  o.onerror = () => no(o.error);
  o.onsuccess = () => {
    const t = o.result.transaction("device", mode), r = use(t.objectStore("device"));
    t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); };
  };
});
let me;
const device = async () => me ??= await keys("readonly", (s) => s.get("me")).catch(() => null) ?? null;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const newKey = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
export async function pair(code, more = {}) {
  let pairKey;
  try { pairKey = await newKey(); } catch { return { ok: false, code: "no_key", error: "This browser can't set up the app. Update it, or use Safari." }; }
  const { x, y, kty, crv } = await crypto.subtle.exportKey("jwk", pairKey.publicKey);
  const b = await send("/api/pair", JSON.stringify({ code, key: { kty, crv, x, y }, ...more }));
  if (!b.ok) return b;
  const mine = { id: b.device, key: pairKey.privateKey };
  try { await keys("readwrite", (s) => s.put(mine, "me")); } catch { return { ok: false, code: "no_store", error: "This browser won't remember the set-up. Turn off private browsing and try again." }; }
  me = mine;
  return b;
}

let ahead = 0;                                          // how far the server's clock is ahead of this device's
async function send(path, body) {
  const d = await device(), at = Date.now() + ahead, headers = { ...(body ? { "content-type": "application/json" } : {}), ...(REGION ? { "x-region": REGION } : {}) };
  if (d) Object.assign(headers, { "x-device": d.id, "x-at": String(at),
    "x-sig": b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, d.key, new TextEncoder().encode([body ? "POST" : "GET", path, at, body ?? ""].join("\n")))) });
  const r = await fetch(API + path, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(12000), headers, ...(body ? { method: "POST", body } : {}) });
  return r.json();
}
// Always answers. "unsure" means nobody knows whether the server got it.
export async function call(path, body) {
  const text = body && JSON.stringify(body);
  try {
    let b = await send(path, text);
    if (b.code === "clock") { ahead = Date.parse(b.now) - Date.now(); b = await send(path, text); }
    return b;
  } catch { return { ok: false, code: "unsure", error: body ? "We couldn't confirm that was saved. Tap again. It won't be saved twice." : "No connection." }; }
}

// ---- what every page may know about the Home this device belongs to. Nothing in it opens anything: the server decides.
const NOTE = "staff_home";
export const note = {
  get: () => { try { return JSON.parse(localStorage.getItem(NOTE)); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem(NOTE, JSON.stringify(v)) : localStorage.removeItem(NOTE); } catch { /* private window */ } },
};
