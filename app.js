import { compare, itemKey } from "./match.js?v=1c027d47710f";

const $ = (id) => document.getElementById(id);
// Everything typed by a person goes through text nodes, never HTML.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "on") n.addEventListener("click", v);
    else if (k.includes("-")) n.setAttribute(k, v);
    else n[k] = v;
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
const store = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* private window */ } } };
const uuid = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

const utc = (date, o) => new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", ...o }).format(new Date(date + "T00:00:00Z"));
const longDay = (d) => utc(d, { weekday: "long", day: "numeric", month: "long" }), shortDay = (d) => utc(d, { weekday: "short", day: "numeric", month: "short" });
const move = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const melbourne = (at, o) => new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Melbourne", ...o }).format(new Date(at));
const time = (at) => melbourne(at, { hour: "numeric", minute: "2-digit" });
const when = (at) => melbourne(at, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const nameOf = (d) => d === S.today ? "Today" : d === move(S.today, 1) ? "Tomorrow" : shortDay(d);

if (window.top !== window) document.documentElement.hidden = true;   // never inside someone else's page
let S = null, day = null /* null follows today, past midnight too */, tab = "today", area = "", skew = 0, turn = 0, busy = false, updated = null;
const forArea = (a) => !area || !a || a === area;       // unsorted things show for everyone
const now = () => Date.now() + skew;
const buyer = () => S?.buyer_until > now() ? store.get("buyer") : null;

// ---- this device's own key. The browser keeps it and signs with it, but won't hand it over, not even to this page.
// So there is no password or token in storage for another page on the same address to read.
const setting = (name) => document.querySelector(`meta[name="kitchen-${name}"]`).content;
const API = setting("api").replace(/\/$/, ""), REGION = setting("region");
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
async function pair(code) {
  let pairKey;
  try { pairKey = await newKey(); } catch { return { ok: false, code: "no_key", error: "This browser can't set up the app. Update it, or use Safari." }; }
  const { x, y, kty, crv } = await crypto.subtle.exportKey("jwk", pairKey.publicKey);
  const b = await send("/api/pair", JSON.stringify({ code, key: { kty, crv, x, y } }));
  if (!b.ok) return b;
  const mine = { id: b.device, key: pairKey.privateKey };
  try { await keys("readwrite", (s) => s.put(mine, "me")); } catch { return { ok: false, code: "no_store", error: "This browser won't remember the set-up. Turn off private browsing and try again." }; }
  me = mine;
  return b;
}

// ---- talking to the server
let ahead = 0;                                          // how far the server's clock is ahead of this device's
async function send(path, body) {
  const d = await device(), at = Date.now() + ahead, headers = { ...(body ? { "content-type": "application/json" } : {}), ...(REGION ? { "x-region": REGION } : {}) };
  if (d) Object.assign(headers, { "x-device": d.id, "x-at": String(at),
    "x-sig": b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, d.key, new TextEncoder().encode([body ? "POST" : "GET", path, at, body ?? ""].join("\n")))) });
  const r = await fetch(API + path, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(12000), headers, ...(body ? { method: "POST", body } : {}) });
  return r.json();
}
async function call(path, body) {
  const text = body && JSON.stringify(body);
  let b;
  try {
    b = await send(path, text);
    if (b.code === "not_paired" && b.demo && (await pair("")).ok) b = await send(path, text);
    if (b.code === "clock") { ahead = Date.parse(b.now) - Date.now(); b = await send(path, text); }
  } catch { return { ok: false, code: "unsure", error: body ? "We couldn't confirm that was saved. Tap again. It won't be saved twice." : "No connection." }; }
  if (b.code === "not_paired") { $("pair").hidden = false; for (const id of ["main", "tabs", "filter"]) $(id).hidden = true; }
  return b;
}
async function refresh() {
  const mine = ++turn, b = await call("/api/state" + (day ? "?day=" + day : ""));
  if (mine !== turn) return;                            // a newer request is already on its way
  if (b.ok) {
    S = b; skew = Date.parse(b.now) - Date.now(); updated = b.now;
    $("pair").hidden = true;
    for (const id of ["main", "tabs", "filter"]) $(id).hidden = false;
    $("stale").hidden = true;
    render();
  } else if (b.code !== "not_paired") {
    $("stale").textContent = ["no_schedule", "not_ready"].includes(b.code) ? b.error : S ? `Can't refresh. This is how it looked at ${time(updated)}, so it may be out of date.` : "Can't connect. Check the internet, then tap Refresh.";
    $("stale").hidden = false;
    if (S && day && S.day.date !== day) renderDay();    // never show one day's list under another day's name
  }
}
// The same save keeps the same id until the server has answered, so tapping again can't double it.
const waiting = new Map();
async function save(path, body) {
  const key = path + JSON.stringify(body);
  if (!waiting.has(key)) waiting.set(key, uuid());
  busy = true; ++turn;                                  // drop any refresh that left before this save
  const b = await call(path, { op_id: waiting.get(key), ...body });
  busy = false;
  if (b.code !== "unsure") waiting.delete(key);
  if (b.ok || b.code === "changed" || b.code === "buyer_only") await refresh();
  return b;
}

// ---- drawing. Each part is only redrawn when it has changed, so a refresh can't move a button from under a finger.
const drawn = {};
function draw(id, key, make) {
  key = JSON.stringify(key);
  if (drawn[id] === key) return;
  drawn[id] = key;
  $(id).replaceChildren(...[make()].flat().filter(Boolean));
}
const press = (sel, attr, value) => document.querySelectorAll(sel).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[attr] === value)));

function render() {
  $("updated").textContent = "Updated " + time(updated);
  $("demo").hidden = !S.demo;
  $("main").dataset.tab = tab;
  press("#tabs button", "tab", tab); press("#filter button", "area", area);
  renderDay(); renderForm(); renderList();
}

const STATUS = { confirmed: "Confirmed", expected: "Expected", check: "Check", not_coming: "Not coming" };
const AMOUNTS = { confirmed: "Amounts confirmed by the supplier", ordered: "What we ordered. The supplier hasn't confirmed the amounts.",
  usual: "Usual amounts. Not confirmed for this day.", history: "From past invoices. Not an order.", unknown: "Amounts not known" };
const PREFIX = { confirmed: "", ordered: "ordered ", usual: "usually ", history: "past invoices: " };
const count = (l) => [l.qty, l.unit].filter((x) => x != null).join(" ");

function renderDay() {
  const date = day ?? S.today, v = S.day;
  $("dayname").textContent = (date === S.today ? "Today, " : date === move(S.today, 1) ? "Tomorrow, " : "") + longDay(date);
  $("prev").disabled = date <= S.limits.from; $("next").disabled = date >= S.limits.to;
  $("gotoday").hidden = date === S.today;
  Object.assign($("date"), { min: S.limits.from, max: S.limits.to }); if (document.activeElement !== $("date")) $("date").value = date;
  draw("strip", [S.strip, date], () => S.strip.map((d) => el("button", { type: "button", "aria-pressed": String(d.date === date),
      "aria-label": `${longDay(d.date)}, ${d.closed ? "we're closed, " : ""}${d.coming} coming${d.check ? ", something to check" : ""}`, on: () => pick(d.date) },
    utc(d.date, { weekday: "short" }), el("b", {}, utc(d.date, { day: "numeric" })), el("small", {}, d.check ? "check" : d.closed ? "closed" : d.coming ? d.coming + " in" : "–"))));
  draw("unknown", S.not_known, () => [el("summary", {}, "Suppliers without a standing order here"), el("ul", {}, S.not_known.map((n) => el("li", {}, el("b", {}, n.supplier), el("p", { className: "why" }, n.why))))]);
  $("unknown").hidden = !S.not_known.length;
  renderMail();
  if (v.date !== date) return draw("day", ["wait", date], () => el("p", { className: "empty" }, "Waiting for this day's list…"));
  draw("day", [v, area, date < S.today], () => [
    date < S.today && el("p", { className: "note" }, "This day has passed. This is what was due, not what arrived."),
    v.closed && el("p", { className: "note" }, v.closed),
    !v.deliveries.length && el("p", { className: "empty" }, "No standing orders due this day."),
    ...v.deliveries.map(card)]);
}
// When the supplier emails were last read in full, and any that need a person.
function renderMail() {
  const m = S.mail, who = buyer();
  draw("mail", [m, who, S.demo], () => S.demo && !m.last_ok && !m.review.length ? null : [
    el("p", { className: m.stale || m.last_failed ? "warn" : "why" }, !m.last_ok ? "Supplier emails aren't being read automatically yet. Changes sent by email won't show here."
      : `Supplier emails last checked in full: ${when(m.last_ok)}.${m.last_failed ? ` The check at ${time(m.last_failed)} had a problem, so newer changes may be missing.` : m.stale ? " That's a while ago, so newer changes may be missing." : ""}`),
    m.review.length > 0 && el("details", { className: "card", open: $("mail").querySelector("details")?.open ?? false }, el("summary", {}, `Emails to check (${m.review.length})`),
      el("p", { className: "why" }, "These haven't changed anything above. Read them in Gmail."),
      el("ul", {}, m.review.map((r) => el("li", { className: "req" }, el("div", {}, el("p", {}, el("b", {}, r.supplier), `: ${r.subject || "no subject"}`), el("p", {}, r.reason), el("small", {}, "Sent " + when(r.sent_at))),
        who && el("button", { "aria-label": `Done with ${r.supplier}: ${r.subject}`, on: (e) => reviewed(e, r) }, "Done")))),
      !who && el("p", { className: "why" }, "The buyer can clear these after unlocking ordering."))]);
}
async function reviewed(e, r) {
  e.target.disabled = true;
  const b = await call("/api/mail/reviewed", { id: r.id, by: buyer() });
  e.target.disabled = false;
  if (!b.ok) { $("stale").textContent = b.error; $("stale").hidden = false; } else refresh();
}
function lineRow(d, l) {
  const sure = d.amounts === "confirmed" && l.qty != null;
  return el("li", {}, el("div", { className: "line" },
      el("span", {}, l.item, " ", !l.area && el("span", { className: "tag" }, "Not sorted")),
      el("b", sure ? {} : { className: "unsure" }, l.qty == null ? "amount not known" : PREFIX[d.amounts] + count(l))),
    l.extra && el("small", {}, d.history ? "Not on past invoices for this day" : "Not on the usual order"),
    l.usual_qty !== undefined && el("small", {}, l.usual_qty == null ? "Usual amount not known" : `${d.history ? "Past invoices:" : "Usually"} ${count({ qty: l.usual_qty, unit: l.unit })}`));
}
function card(d) {
  const shop = d.lines.filter((l) => l.area === "Shop"), ours = d.lines.filter((l) => l.area !== "Shop"), shown = ours.filter((l) => forArea(l.area)), other = ours.length - shown.length;
  return el("article", { className: "card" },
    el("div", { className: "top" }, el("h3", {}, d.supplier),
      el("span", { className: "pill " + d.status }, d.status === "confirmed" && d.amounts !== "confirmed" ? "Day confirmed" : STATUS[d.status])),
    d.why && el("p", { className: "why" }, d.why),
    d.amounts && el("p", { className: "amounts" + (d.amounts === "confirmed" ? "" : " unsure") }, AMOUNTS[d.amounts]),
    shown.length > 0 && el("ul", {}, shown.map((l) => lineRow(d, l))),
    other > 0 && el("p", { className: "why" }, `${other} more ${other === 1 ? "item" : "items"} for the ${area === "Kitchen" ? "café" : "kitchen"}.`),
    shop.length > 0 && el("details", {}, el("summary", {}, `For the shop: ${shop.length} ${shop.length === 1 ? "item" : "items"}`), el("ul", {}, shop.map((l) => lineRow(d, l)))),
    d.dropped.length > 0 && el("p", { className: "why" }, (d.history ? "On past invoices, but not on this order: " : "Usually comes, but not on this order: ") + d.dropped.join(", ") + "."),
    el("details", {}, el("summary", {}, d.checked_on ? `Checked ${shortDay(d.checked_on)}` : "Not checked with the supplier"), el("p", { className: "why" }, "From: " + d.source)));
}
function pick(d) { day = d === S.today ? null : d; renderDay(); refresh(); }

// ---- asking for something
const open = () => S.requests.filter((r) => r.status === "open");
const asked = (r) => [r.qty, r.note].filter(Boolean).join(", ") || "no amount given";
const options = () => [el("option", { value: "" }, "Not sure"), ...S.suppliers.map((s) => el("option", { value: s }, s))];
let forWho = null;

function renderForm() {
  draw("supplier", S.suppliers, options); draw("e-supplier", S.suppliers, options);
  draw("buyer-name", S.staff, () => [el("option", { value: "" }, "Pick your name"), ...S.staff.map((n) => el("option", { value: n }, n))]);
  renderMatches();
}
function renderMatches() {
  const typed = $("item").value.trim(), ok = !!itemKey(typed);
  $("more").hidden = !ok;
  const hits = (list) => !ok ? [] : list.map((x) => ({ x, m: compare(typed, x.item) })).filter((h) => h.m).sort((a, b) => (a.m === "same" ? 0 : 1) - (b.m === "same" ? 0 : 1));
  const on = hits(open()), coming = hits(S.coming).slice(0, 3), past = hits(S.requests.filter((r) => r.status === "ordered")).slice(0, 2);
  const already = on.find((h) => h.m === "same")?.x;
  const taken = new Set([...on.map((h) => itemKey(h.x.item)), itemKey(typed)]);
  const names = typed.length < 2 ? [] : S.known.filter((k) => k.item.toLowerCase().includes(typed.toLowerCase()) && !taken.has(itemKey(k.item))).slice(0, 5);
  draw("matches", [on, coming, past, names, S.today], () => [
    ...on.slice(0, 3).map(({ x: r }) => el("button", { type: "button", className: "match on", on: () => fill(r) }, el("b", {}, "On the list: " + r.item),
      el("small", {}, `${r.requested_by} asked for ${asked(r)}, ${when(r.requested_at)}`), r.also.map((a) => el("small", {}, `${a.by} also asked: ${asked(a)}`)))),
    ...coming.map(({ x: c }) => el("p", { className: "note" }, el("b", {}, `${c.status === "check" ? "Might come" : "Due"} ${nameOf(c.date).replace(/^T/, "t")}: ${c.item}`), ` from ${c.supplier}, `,
      c.qty == null ? "amount not known" : PREFIX[c.amounts] + count(c), c.area === "Shop" && ", for the shop", c.status === "check" ? ". This delivery needs checking." : c.amounts === "confirmed" ? "." : ". Amount not confirmed.")),
    ...past.map(({ x: r }) => el("p", { className: "note" }, el("b", {}, "Already ordered: " + r.item), `, ${asked(r)}. Marked by ${r.changed_by}, ${when(r.changed_at)}.`)),
    ...names.map((k) => el("button", { type: "button", className: "match", on: () => fill(k) }, k.item, k.supplier && el("small", {}, k.supplier)))]);
  if (!ok) return;
  if (forWho === null) forWho = area;
  draw("area", forWho, () => [el("legend", {}, "Who's it for?"), ...["Kitchen", "Café", ""].map((a) => el("button", { type: "button", "aria-pressed": String(a === forWho), on: () => { forWho = a; renderMatches(); } }, a || "Not sure"))]);
  draw("names", [S.staff, already?.id, already?.requested_by], () => [el("legend", {}, already ? `${already.requested_by} has already asked. Tap your name to put your amount beside theirs.` : "Tap your name to add it"),
    ...S.staff.map((n) => el("button", { type: "button", on: () => add(n) }, n))]);
}
function fill(k) { $("item").value = k.item; if (k.supplier) $("supplier").value = k.supplier; say(""); renderMatches(); }
function say(text, bad) { $("said").textContent = text; $("said").className = bad ? "bad" : ""; }

async function add(by) {
  if (busy) return;
  const names = $("names"); names.disabled = true; say("Saving…");
  const typed = $("item").value;
  const b = await save("/api/requests", { by, item: typed, qty: $("qty").value, note: $("note").value, area: forWho || null, supplier: $("supplier").value || null });
  names.disabled = false;
  if (!b.ok) return say(b.error, true);
  const r = b.request, mine = b.noted && r.also.at(-1);
  say(b.added ? `${r.item} is on the list.`
    : b.noted ? `${r.item} was already on the list. ${r.requested_by} asked for ${asked(r)}. We've put yours beside it: ${asked(mine)}. The buyer will see both.`
    : `${r.item} was already on the list with that amount, so nothing was added.`);
  if ($("item").value === typed) { for (const id of ["item", "qty", "note", "supplier"]) $(id).value = ""; forWho = null; }
  renderMatches();
}

// ---- the list, and the buyer's half of it
function renderList() {
  const who = buyer(), mine = (r) => forArea(r.area) || r.also.some((a) => forArea(a.area));
  const list = open().filter(mine), done = S.requests.filter((r) => r.status === "ordered" && mine(r)).sort((a, b) => b.changed_at.localeCompare(a.changed_at));
  $("count").textContent = open().length ? `(${open().length})` : "";
  draw("lock", [who, list.length > 0 || done.length > 0], () => who
    ? [el("p", {}, `Ordering is unlocked for ${who} until ${time(S.buyer_until)}. This app doesn't send orders. Tick items off after you've ordered them.`), el("button", { on: lock }, "Lock")]
    : [el("p", {}, "Only the buyer can tick off, change or remove items."), el("button", { on: askCode }, "Buyer")]);
  const groups = Map.groupBy ? Map.groupBy(list, (r) => r.supplier ?? "") : list.reduce((m, r) => m.set(r.supplier ?? "", [...(m.get(r.supplier ?? "") ?? []), r]), new Map());
  const order = [...groups.keys()].sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
  draw("list", [list, who, area], () => !list.length ? el("p", { className: "empty" }, area ? `Nothing to order for the ${area.toLowerCase()}.` : "Nothing to order.") : order.map((s) => {
    const rs = groups.get(s);
    return el("article", { className: "card" }, el("div", { className: "top" }, el("h3", {}, s || "No supplier yet"),
        who && rs.length > 1 && el("button", { on: (e) => change(e, "ordered", rs) }, `Mark ${rs.length} ordered`)),
      el("ul", {}, rs.map((r) => el("li", { className: "req" }, el("div", {},
          el("p", {}, el("b", {}, r.item), r.qty && ": " + r.qty, " ", !r.area && el("span", { className: "tag" }, "Not sorted"), r.area && !area && el("span", { className: "tag" }, r.area)),
          r.note && el("p", {}, r.note),
          el("small", {}, `${r.requested_by}, ${when(r.requested_at)}`),
          r.also.map((a) => el("p", { className: "also" }, `${a.by} also asked: ${asked(a)}${a.area && a.area !== r.area ? `, for the ${a.area.toLowerCase()}` : ""}${a.supplier && a.supplier !== r.supplier ? `, from ${a.supplier}` : ""}`))),
        who && el("button", { className: "quiet", "aria-label": "Change " + r.item, on: () => edit(r) }, "Change"),
        who && el("button", { className: "main", "aria-label": `Mark ${r.item} ordered`, on: (e) => change(e, "ordered", [r]) }, "Ordered")))));
  }));
  draw("done", [done, who], () => done.length > 0 && el("details", { open: $("done").querySelector("details")?.open ?? false }, el("summary", {}, `Ordered in the last two weeks (${done.length})`),
    el("ul", {}, done.map((r) => el("li", { className: "req" }, el("div", {}, el("p", {}, el("b", {}, r.item), r.qty && ": " + r.qty), el("small", {}, `Asked by ${r.requested_by}. Marked ordered by ${r.changed_by}, ${when(r.changed_at)}`)),
      who && el("button", { "aria-label": `Put ${r.item} back on the list`, on: (e) => change(e, "undo", [r]) }, "Undo"))))));
}
async function change(e, action, rs) {
  if (busy) return;
  e.target.disabled = true; say("Saving…");
  const b = await save("/api/requests/change", { by: buyer(), action, items: rs.map(({ id, version }) => ({ id, version })) });
  e.target.disabled = false;
  const what = rs.length === 1 ? rs[0].item : `${rs.length} items`;
  say(b.ok ? (action === "ordered" ? `${what} marked as ordered. Nothing was sent to the supplier.` : `${what} back on the list.`) : b.error, !b.ok);
  if (!b.ok) $("said").scrollIntoView({ block: "center" });
}

const errorIn = (form, text) => { form.querySelector(".error").textContent = text; };
function askCode() {
  const f = $("buyer").querySelector("form"); f.reset(); errorIn(f, "");
  $("buyer-hint").textContent = S.demo ? "In this demo the code is: demo" : "Locks again by itself after 15 minutes.";
  $("buyer").showModal();
}
$("buyer").querySelector("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = await call("/api/buyer", { code: $("buyer-code").value });
  if (!b.ok) return errorIn(e.target, b.code === "unsure" ? "No connection. Try again." : b.error);
  store.set("buyer", $("buyer-name").value); $("buyer").close(); refresh();
});
$("buyer-cancel").addEventListener("click", () => $("buyer").close());
async function lock() { store.set("buyer", ""); S.buyer_until = null; renderList(); await call("/api/buyer/lock", {}); refresh(); }

let editing = null;
function edit(r) {
  editing = r;
  const f = $("edit").querySelector("form"); errorIn(f, "");
  f.querySelector("h2").textContent = r.item;
  $("e-qty").value = r.qty ?? ""; $("e-note").value = r.note ?? ""; $("e-supplier").value = r.supplier ?? ""; $("e-area").value = r.area ?? "";
  $("edit").showModal();
}
async function saveEdit(action) {
  if (busy) return;
  const b = await save("/api/requests/change", { by: buyer(), action, items: [{ id: editing.id, version: editing.version }],
    ...(action === "edit" ? { qty: $("e-qty").value, note: $("e-note").value, supplier: $("e-supplier").value || null, area: $("e-area").value || null } : {}) });
  if (!b.ok) return errorIn($("edit"), b.code === "changed" ? "Someone else changed this first. Nothing was saved. Close this and look again." : b.error);
  $("edit").close(); say(action === "remove" ? `${editing.item} is off the list.` : `${editing.item} is updated.`);
}
$("edit").querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); saveEdit("edit"); });
$("e-remove").addEventListener("click", () => saveEdit("remove"));
$("e-cancel").addEventListener("click", () => $("edit").close());

$("pair").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = await pair($("pair-code").value).catch(() => ({ code: "unsure" }));
  if (!b.ok) return errorIn(e.target, b.code === "unsure" ? "No connection. Try again." : b.error);
  e.target.reset(); refresh();
});
$("add").addEventListener("submit", (e) => { e.preventDefault(); $("item").blur(); });   // the Done key closes the keyboard; saving needs a name
$("item").addEventListener("input", () => { say(""); renderMatches(); });
$("refresh").addEventListener("click", refresh);
$("prev").addEventListener("click", () => pick(move(day ?? S.today, -1)));
$("next").addEventListener("click", () => pick(move(day ?? S.today, 1)));
$("gotoday").addEventListener("click", () => pick(S.today));
$("date").addEventListener("change", (e) => { const d = e.target.value; if (d && d >= S.limits.from && d <= S.limits.to) pick(d); });
$("tabs").addEventListener("click", (e) => { const t = e.target.closest("button")?.dataset.tab; if (t) { tab = t; render(); } });
$("filter").addEventListener("click", (e) => { const a = e.target.closest("button")?.dataset.area; if (a !== undefined) { area = a; render(); } });
const visible = () => document.visibilityState === "visible" && !busy;
document.addEventListener("visibilitychange", () => visible() && refresh());
addEventListener("online", refresh);
setInterval(() => visible() && refresh(), 30000);
setInterval(() => { if (S) { renderList(); renderMail(); } }, 5000);            // closes the buyer's half on time, even with no connection
refresh();
