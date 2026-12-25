// The staff Home. It holds nothing worth stealing: the server decides what this device may open, and each app checks again.
import { call, pair, note } from "../device.js?v=3fc594a4c315";

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k === "on" ? n.addEventListener("click", v) : k.includes("-") ? n.setAttribute(k, v) : n[k] = v;
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
const draw = (...ds) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
  for (const d of ds) { const p = document.createElementNS(s.namespaceURI, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
};
const SHOP = "../../poppies-receive/", KITCHEN = "../";
const AREAS = [
  { id: "grocer", app: "shop", name: "Grocer", at: SHOP + "#area=grocer", about: "Deliveries, shelf tags, stock and notes", icon: ["M4 9h16l-1.5 11h-13z", "M8 9l3-6M16 9l-3-6", "M9.5 13v3.5M14.5 13v3.5"] },
  { id: "cafe", app: "kitchen", name: "Café", at: KITCHEN + "#area=cafe", icon: ["M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z", "M17 10h1.5a2.5 2.5 0 0 1 0 5H17", "M8 3v2.5M12.5 3v2.5"] },
  { id: "kitchen", app: "kitchen", name: "Kitchen", at: KITCHEN + "#area=kitchen", icon: ["M7 14v6h10v-6", "M7 14a4 4 0 1 1 .8-7.9 4.5 4.5 0 0 1 8.4 0A4 4 0 1 1 17 14", "M7 17h10"] },
  { id: "garden", app: "shop", name: "Garden and Gift", at: SHOP + "#area=garden", about: "Finding pots and gifts. Shares its lists with Grocer", icon: ["M12 21v-9", "M12 12C12 8 9 6 4 6c0 4 3 6 8 6z", "M12 14c0-3.5 2.5-5.5 8-5.5 0 4-3 5.5-8 5.5z"] },
];
const melbourne = (at, o) => new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Melbourne", ...o }).format(new Date(at));
const say = (text) => { $("message").textContent = text ?? ""; $("message").hidden = !text; };
const only = (id) => { for (const x of ["areas", "unlock", "setup"]) $(x).hidden = x !== id; $("lock").hidden = $("settings").hidden = id !== "areas"; };
const wrong = (form, text) => { $(form).querySelector(".error").textContent = text; };
const forget = () => { try { sessionStorage.removeItem("staff_pass"); sessionStorage.removeItem("buyer"); } catch { /* private window */ } };

let S = null, turn = 0, opening = location.search === "?open", busy = false;
if (location.search) history.replaceState(null, "", location.pathname);   // only a fresh start opens this device's own area

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function about(a) {
  if (a.about) return a.about;
  const k = S.kitchen?.[a.id];
  if (!k) return "Deliveries coming in, and what to order";
  const bits = [k.due && plural(k.due, "delivery due today", "deliveries due today"), k.check && plural(k.check, "delivery to check", "deliveries to check"), k.to_order && `${k.to_order} to order`].filter(Boolean);
  return bits.join(", ") || (S.kitchen.closed ? "Closed today" : "Nothing due today");
}
function show() {
  const now = S.now ?? Date.now(), hour = Number(melbourne(now, { hour: "numeric", hourCycle: "h23" }));
  $("hello").textContent = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  $("date").textContent = melbourne(now, { weekday: "long", day: "numeric", month: "long" });
  $("demo").hidden = !S.demo;
  $("where").textContent = S.device?.name ?? "";
  if (S.locked) { $("locked-name").textContent = S.device?.name ?? ""; if ($("unlock").hidden) $("unlock").reset(); wrong("unlock", ""); only("unlock"); return $("pin").focus(); }
  $("areas").replaceChildren(...AREAS.filter((a) => S.device.apps.includes(a.app)).map((a) =>
    el("button", { className: "area" + (a.id === S.device.opens ? " mine" : ""), on: () => open(a) }, el("i", {}, draw(...a.icon)), el("b", {}, a.name), el("span", {}, about(a)))));
  only("areas");
}

// replace, not a new page in the history: Back can't return to a screen the last person had open
async function open(a) {
  if (busy) return;
  busy = true;
  try { if (!(await fetch(a.at.split("#")[0], { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(6000) })).ok) throw 0; say(); location.replace(a.at); return true; }
  catch { say(`Can't open ${a.name}. Check the internet, then try again.`); }
  finally { busy = false; }
}

async function refresh() {
  const was = note.get(), mine = ++turn;
  // a lock tapped while offline is finished first, before anything else can be shown
  if (was?.locked === "waiting") {
    const b = await call("/api/home/lock", {});
    if (b.ok) note.set({ ...was, locked: true });
    else if (b.code !== "not_paired") { S = { locked: true, device: was }; show(); return say("Locked. This device is offline, so it can't be unlocked until the internet is back."); }
  }
  let b = await call("/api/home");
  if (busy || mine !== turn) return;                    // a lock or a tap got in first
  if (b.code === "not_paired") { note.set(null); forget(); S = null; return setUp(); }
  if (!b.ok) {
    const last = note.get();
    if (last) { S = { ...(S ?? {}), now: null, device: last, locked: !!last.locked, kitchen: null }; if ($("setup").hidden) show(); }
    return say(b.code === "unsure" ? "No connection. Check the internet, then try again." : b.error);
  }
  say();
  if (!b.device.name) { S = null; return setUp(); }     // set up from the kitchen page before Home existed
  if (b.buyer_until) await call("/api/buyer/lock", {}); // coming Home always closes ordering
  try { sessionStorage.removeItem("buyer"); } catch { /* private window */ }
  if (b.locked) forget();
  S = b; note.set({ ...b.device, locked: b.locked });
  const own = AREAS.find((a) => a.id === b.device.opens);
  if (opening && own && !b.locked) { opening = false; if (await open(own)) return; }
  opening = false;
  if ($("setup").hidden || b.locked) show();
}

$("lock").addEventListener("click", async () => {
  if (busy) return;
  busy = true; ++turn; $("lock").disabled = true;
  forget(); note.set({ ...note.get(), locked: "waiting" });   // this device shuts at once, even if the server can't be reached
  S = { ...S, locked: true }; show();
  const b = await call("/api/home/lock", {});
  busy = false; $("lock").disabled = false;
  if (b.ok) note.set({ ...note.get(), locked: true });
  else if (b.code === "no_pin") { note.set({ ...note.get(), locked: false }); S.locked = false; show(); say(b.error); }
  else say("Locked. This device is offline, so it can't be unlocked until the internet is back.");
});
$("unlock").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (note.get()?.locked === "waiting") await refresh();
  if (note.get()?.locked === "waiting") return;
  const b = await call("/api/home/unlock", { pin: $("pin").value });
  $("pin").value = "";
  if (!b.ok) { wrong("unlock", b.code === "unsure" ? "No connection. Try again." : b.error); return $("pin").focus(); }
  opening = true;                                       // the next person starts in this device's own area
  refresh();
});

// ---- setting up, and changing it later. Both need the device code.
function choices() {
  const apps = [...$("s-apps").querySelectorAll("input:checked")].map((i) => i.value), was = $("s-opens").value;
  $("s-opens").replaceChildren(...AREAS.filter((a) => apps.includes(a.app)).map((a) => el("option", { value: a.id }, a.name)), el("option", { value: "home" }, "Home, for a shared device"));
  $("s-opens").value = [...$("s-opens").options].some((o) => o.value === was) ? was : "home";
  return apps;
}
function setUp() {
  if (!$("setup").hidden) return;
  const d = S?.device;
  $("setup").reset(); wrong("setup", ""); $("devices").replaceChildren();
  let owner = false; try { owner = localStorage.getItem("pd_owner") !== null; } catch { /* private window */ }
  if (d) for (const i of $("s-apps").querySelectorAll("input")) i.checked = d.apps.includes(i.value);
  $("s-name").value = d?.name ?? ""; choices(); $("s-opens").value = d?.opens ?? "home";
  $("setup-title").textContent = d ? "Settings for this device" : "Set up this device";
  $("setup-hint").hidden = !!d; $("s-cancel").hidden = $("others").hidden = !d;
  $("s-pin").required = !d; $("s-pin-label").textContent = d ? "New PIN, or leave blank to keep this one" : "PIN for the lock, 4 to 8 numbers";
  $("s-save").textContent = d ? "Save" : "Set up"; $("s-save").disabled = owner;
  // Josh's own key opens owner screens in the shop app, so a staff device must never be set up in the same place
  if (owner) wrong("setup", "This browser is set up as Josh's own. Use a different device, or add this page to the Home Screen and set it up from there.");
  only("setup");
}
$("s-apps").addEventListener("change", choices);
$("settings").addEventListener("click", setUp);
$("s-cancel").addEventListener("click", () => { show(); });
$("setup").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("s-code").value, to = { name: $("s-name").value, opens: $("s-opens").value, apps: choices(), pin: $("s-pin").value || null };
  $("s-save").disabled = true; wrong("setup", "");
  let b = await call("/api/home/device", { code, ...to });
  if (b.code === "not_paired") b = await pair(code, { home: to }).catch(() => ({ code: "unsure" }));
  $("s-save").disabled = false;
  if (!b.ok) return wrong("setup", b.code === "unsure" ? "No connection. Try again." : b.error);
  forget(); only("areas"); refresh();
});
async function list(off) {
  const b = await call("/api/home/devices", { code: $("s-code").value, ...(off ? { off } : {}) });
  if (!b.ok) return wrong("setup", b.code === "unsure" ? "No connection. Try again." : b.error);
  wrong("setup", "");
  $("devices").replaceChildren(...b.devices.map((d) => el("li", {}, el("div", {}, d.name ?? "Kitchen page only", d.this && " (this one)", el("small", {}, `Last used ${melbourne(d.last_seen, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}${d.locked ? ", locked" : ""}`)),
    !d.this && el("button", { type: "button", "aria-label": `Turn off ${d.name ?? "device"}`, on: () => confirm(`Turn off ${d.name ?? "this device"}? It will need the device code to be used again.`) && list(d.id) }, "Turn off"))));
}
$("s-list").addEventListener("click", () => list());

const look = () => document.visibilityState === "visible" && !busy && refresh();
document.addEventListener("visibilitychange", look); addEventListener("online", look); addEventListener("pageshow", (e) => e.persisted && look());
setInterval(look, 60000);
if (window.top !== window) document.documentElement.hidden = true;   // never inside someone else's page
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { /* Home still works online */ });
refresh();
