// Records kept on the Hidelogic server (12-Dec-2026): real phones (the app's own onedrive.js in jsdom) talking to a real local Hidelogic
// server (php -S 127.0.0.1:8801, set up as for tests/api_test.py, dev sign-in on). Run after api_test.py and history_test.py.
// Checks: the switch is the owner's and phones follow it; changes reach other phones; offline entries wait on the phone and go later;
// a lost answer or a resend makes no duplicate; a change made while sending is not lost; two phones changing one record: the newer one
// wins and the other is kept; deletes and the owner bringing a record back reach phones; a change the person may not make goes back to
// the server's copy and is told; records made before the switch go up; switching off goes back to OneDrive.
const { phone, ok, sleep, fails, IDBFactory } = require("./harness");
const { execFileSync } = require("child_process");
const SRV = "http://127.0.0.1:8801";
const R = "t" + Date.now().toString(36);   // this run's record ids

function jar() {
  const c = new Map();
  const f = async (path, o = {}) => {
    const h = Object.assign({}, o.headers || {}); if (c.size) h.Cookie = [...c].map(([k, v]) => k + "=" + v).join("; ");
    const r = await fetch(SRV + path, { method: o.method || "GET", headers: h, body: o.body });
    for (const s of r.headers.getSetCookie ? r.headers.getSetCookie() : []) { const [kv] = s.split(";"); const i = kv.indexOf("="); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    return r;
  };
  f.post = async (a, b) => { const r = await f("/api/?a=" + a, { method: "POST", headers: { "X-HL": "1", "Content-Type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  f.get = async (a) => { const r = await f("/api/?a=" + a); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  return f;
}
// a phone's fetch: Hidelogic calls go to the local server with this phone's cookies; ctl can drop the answer to a push, or slow it
function phoneFetch(J, ctl = {}) {
  return async (url, o = {}) => {
    const u = new URL(url, "https://app.test/");
    if (!u.pathname.startsWith("/api/")) return new Response("{}", { status: 404 });
    const a = u.searchParams.get("a");
    if (ctl.slow === a) await sleep(ctl.slowMs || 800);
    const r = await J(u.pathname + u.search, { method: o.method || "GET", headers: o.headers, body: o.body });
    const body = await r.arrayBuffer();
    if (ctl.drop === a) throw new TypeError("Failed to fetch");   // the server did it, the phone never heard
    return new Response(body, { status: r.status, headers: { "Content-Type": r.headers.get("Content-Type") || "application/json" } });
  };
}
const sql = (q) => execFileSync("mysql", ["-uroot", "hl", "-N", "-e", q], { encoding: "utf8" }).trim();
const E = (lot, stage, extra) => Object.assign({ type: "stage", lot_no: lot, stage, _at: new Date().toISOString() }, extra || {});

(async () => {
  const O = jar(); await O.post("dev_signin", { email: "shadab@example.com", name: "shadab", factory: "ssi" });
  const uid = async (email) => (await O.get("users")).j.users.find((u) => u.email === email).id;
  const staff = async (email, perms) => {
    const J = jar(); const r = await J.post("dev_signin", { email, name: email.split("@")[0], factory: "ssi" }); const id = await uid(email);
    if (r.j.status === "pending") await O.post("user_approve", { id, role: "office" });
    await O.post("user_update", { id, perms }); return { J, id };
  };
  const ALL = { sections: { lots: ["view", "add", "edit", "delete"], dispatch: ["view", "add", "edit", "delete"] }, money: [], tally: [], own_only: false };
  const LOOK = { sections: { lots: ["view"] }, money: [], tally: [], own_only: false };
  await O.post("settings_save", { values: { records_on_server: false } });
  const Aid = await uid("shadab@example.com");
  const { J: JB, id: Bid } = await staff("srv-b@example.com", ALL);
  const { J: JC } = await staff("srv-c@example.com", LOOK);
  const { J: JS } = await staff("srv-s@example.com", ALL);
  const srv = async (id) => ((await O.post("get", { docs: [{ col: "entries", id }] })).j.docs || [])[0] || {};

  // ---------------------------------------------------------------- before the switch: OneDrive, as today
  const sIdb = new IDBFactory();
  let S = await phone("srvS", { cfg: { hub: true }, fetch: phoneFetch(JS), idb: sIdb });
  await S.set("entries", R + "-pre", E("P1", "SOAK"));
  await S.sync();
  ok("switch off: the phone works with OneDrive as before", !/Hidelogic/.test(S.status()) && S.w.__fetchLog.some((x) => /graph\.microsoft/.test(x)) && S.w.__ssiSync.state().hub.onServer === false, S.status());
  ok("switch off: nothing is sent to the server", (await srv(R + "-pre")).rev === 0);

  // ---------------------------------------------------------------- the switch
  ok("staff can't switch it", (await JB.post("settings_save", { values: { records_on_server: true } })).status === 403);
  ok("owner switches it on", (await O.post("settings_save", { values: { records_on_server: true } })).j.values.records_on_server === true);
  const ctlA = {}, ctlB = {};
  const A = await phone("srvA", { cfg: { hub: true }, fetch: phoneFetch(O, ctlA) });
  const bIdb = new IDBFactory();
  let B = await phone("srvB", { cfg: { hub: true }, fetch: phoneFetch(JB, ctlB), idb: bIdb });
  const C = await phone("srvC", { cfg: { hub: true }, fetch: phoneFetch(JC) });
  await A.sync(); await B.sync(); await C.sync();
  ok("phones know the records are on Hidelogic", [A, B, C].every((p) => p.w.__ssiSync.state().hub.onServer === true), A.status());
  ok("...and say so", /records on Hidelogic/.test(A.status()) && /Synced/.test(B.status()), [A.status(), B.status()]);
  ok("...and no longer use OneDrive for records", !A.w.__fetchLog.some((x) => /^PUT .*graph\.microsoft/.test(x)), A.w.__fetchLog.filter((x) => /graph/.test(x)).slice(0, 3));
  ok("entries are signed with the Hidelogic person", A.w.__ssiSync.state().me.id === "hl_" + Aid && B.w.__ssiSync.state().me.id === "hl_" + Bid, A.w.__ssiSync.state().me);
  // a phone that was on OneDrive opens again: it follows the switch, and what it made before goes up
  S = await phone("srvS", { cfg: { hub: true }, fetch: phoneFetch(JS), idb: sIdb });
  await S.sync(); await S.sync();
  ok("the record made before the switch reaches the server", (await srv(R + "-pre")).rev > 0, await srv(R + "-pre"));
  ok("...and nothing is left waiting", S.dirty().length === 0, S.dirty());

  // ---------------------------------------------------------------- changes reach the other phones
  await A.set("entries", R + "-e1", E("L1", "DYE"));
  await A.sync();
  ok("a change goes straight to the server", (await srv(R + "-e1")).data && (await srv(R + "-e1")).data.stage === "DYE");
  ok("...nothing left waiting", A.dirty().length === 0, A.dirty());
  await B.sync(); await C.sync();
  ok("other phones get it", (await B.get("entries", R + "-e1") || {}).stage === "DYE" && (await C.get("entries", R + "-e1") || {}).stage === "DYE");
  ok("A's name reaches the others", ((await B.get("people", "hl_" + Aid)) || {}).name === "Shadab", await B.get("people", "hl_" + Aid));

  // ---------------------------------------------------------------- offline
  B.w.__offline = true;
  for (let i = 1; i <= 3; i++) await B.set("entries", R + "-o" + i, E("L" + (10 + i), "SOAK"));
  await B.sync();
  ok("offline: entries wait on the phone", B.dirty().length === 3 && (await B.get("entries", R + "-o2")).stage === "SOAK", B.dirty());
  ok("offline: the phone says they are safe", /safe on this phone|saved on this phone/.test(B.status()), B.status());
  ok("offline: nothing reached the server", (await srv(R + "-o1")).rev === 0);
  B.w.__offline = false; await B.sync();
  ok("back online: they are sent", B.dirty().length === 0 && (await srv(R + "-o3")).rev > 0, B.dirty());
  await A.sync();
  ok("...and reach the owner's phone", (await A.get("entries", R + "-o1") || {}).stage === "SOAK");
  ok("B's entries carry B's Hidelogic id", (await A.get("entries", R + "-o1"))._by === "hl_" + Bid, (await A.get("entries", R + "-o1"))._by);

  // the phone reopens with no internet: it still knows the records are on Hidelogic and who it is
  B.w.__offline = true;
  B = await phone("srvB", { cfg: { hub: true }, fetch: phoneFetch(JB, ctlB), idb: bIdb });
  B.w.__offline = true;
  // (the harness's new window has its own localStorage; give it what the phone kept)
  ok("reopened phone has its entries", (await B.get("entries", R + "-o1") || {}).stage === "SOAK");
  B.w.__offline = false; await B.sync();

  // ---------------------------------------------------------------- the server did it, the phone never heard: resend makes no duplicate
  ctlB.drop = "push";
  await B.set("entries", R + "-d1", E("L20", "DYE"));
  await B.sync();
  ok("answer lost: the change still waits on the phone", B.dirty().includes("entries/" + R + "-d1"), B.dirty());
  ok("...though the server has it", (await srv(R + "-d1")).rev > 0);
  delete ctlB.drop; await B.sync();
  ok("sent again: nothing waits", B.dirty().length === 0, B.dirty());
  ok("...and the server kept one copy, one version", sql(`SELECT COUNT(*) FROM docs WHERE id='${R}-d1'`) === "1" && sql(`SELECT COUNT(*) FROM doc_hist WHERE doc_id='${R}-d1'`) === "1",
    sql(`SELECT kind FROM doc_hist WHERE doc_id='${R}-d1'`));

  // ---------------------------------------------------------------- changed again while it was being sent
  ctlB.slow = "push"; ctlB.slowMs = 900;
  await B.set("entries", R + "-w1", E("L30", "DYE"));
  const p = B.w.__ssiSync.sync(); await sleep(300);
  await B.set("entries", R + "-w1", E("L30", "FINISH"));
  await p; delete ctlB.slow; await B.sync(); await B.sync();
  ok("a change made while sending is not lost", ((await srv(R + "-w1")).data || {}).stage === "FINISH" && B.dirty().length === 0, [(await srv(R + "-w1")).data, B.dirty()]);

  // ---------------------------------------------------------------- two phones change one record
  await A.sync(); await B.sync();
  B.w.__offline = true; await B.set("entries", R + "-e1", E("L1", "B-OLDER")); await sleep(30);
  await A.set("entries", R + "-e1", E("L1", "A-NEWER")); await A.sync();
  B.w.__offline = false; await B.sync(); await B.sync();
  ok("the newer change wins on both phones", (await B.get("entries", R + "-e1")).stage === "A-NEWER" && (await srv(R + "-e1")).data.stage === "A-NEWER", (await B.get("entries", R + "-e1")).stage);
  ok("the other change is kept on the phone", (B.w.__ssiSync.state().meta.lostEdits || []).some((x) => x.id === R + "-e1" && x.lost.stage === "B-OLDER"));
  ok("...and on the server for the owner", sql(`SELECT COUNT(*) FROM doc_hist WHERE doc_id='${R}-e1' AND kind='lost' AND data LIKE '%B-OLDER%'`) === "1");
  // the other way round: the later change (made offline) wins when it arrives
  A.w.__offline = true; await sleep(30); await A.sync();
  await B.set("entries", R + "-o2", E("L12", "B-FIRST")); await B.sync();
  await sleep(30); await A.set("entries", R + "-o2", E("L12", "A-LATER"));
  A.w.__offline = false; await A.sync(); await B.sync();
  ok("a later offline change wins when it arrives", (await srv(R + "-o2")).data.stage === "A-LATER" && (await B.get("entries", R + "-o2")).stage === "A-LATER", (await srv(R + "-o2")).data);

  // ---------------------------------------------------------------- deletes, and the owner bringing a record back
  await A.del("entries", R + "-o1"); await A.sync(); await B.sync();
  ok("a delete reaches the other phones", (await B.get("entries", R + "-o1")) === null);
  const del = (await O.get("changes&deleted=1")).j.deleted || [];
  const it = del.find((x) => x.id === R + "-o1");
  ok("the owner sees it under deleted records", !!it, del.slice(0, 2));
  const rr = it && await O.post("restore", { hist: it.hist });
  ok("owner brings it back", rr && rr.status === 200, rr && rr.j);
  await B.sync(); await A.sync();
  ok("...and it is back on the phones", (await B.get("entries", R + "-o1") || {}).stage === "SOAK" && (await A.get("entries", R + "-o1") || {}).stage === "SOAK");
  // undo an edit: R-o2 goes back to B-FIRST
  const ch = (await O.get("changes")).j.changes || [];
  const last = ch.find((x) => x.id === R + "-o2" && x.kind === "edit");
  ok("the owner sees the edit, with what changed", last && /A-LATER/.test(JSON.stringify(last.diff || "")), last);
  if (last && last.undo) await O.post("restore", { hist: last.undo });
  await B.sync();
  ok("undo reaches the phones", (await B.get("entries", R + "-o2") || {}).stage === "B-FIRST", await B.get("entries", R + "-o2"));

  // ---------------------------------------------------------------- a change this person may not make
  await C.sync();
  await C.set("entries", R + "-e1", E("L1", "C-TRY"));
  await C.sync();
  ok("a refused change goes back to the server's copy", (await C.get("entries", R + "-e1")).stage === "A-NEWER" && C.dirty().length === 0, [await C.get("entries", R + "-e1"), C.dirty()]);
  ok("...the server kept its copy", (await srv(R + "-e1")).data.stage === "A-NEWER");
  ok("...and the phone says so", /not allowed/.test(C.status()) && (C.w.__ssiSync.state().meta.hubRefused || []).length === 1, C.status());
  ok("the records made before (seen by this person) caused no 'not allowed'", (C.w.__ssiSync.state().meta.hubRefused || []).length === 1);

  // ---------------------------------------------------------------- the switch off: OneDrive again
  await O.post("settings_save", { values: { records_on_server: false } });
  A.w.__fetchLog.length = 0; await A.sync(); await A.sync();
  ok("switched off: the phone goes back to OneDrive", A.w.__ssiSync.state().hub.onServer === false && A.w.__fetchLog.some((x) => /graph\.microsoft/.test(x)) && !/records on Hidelogic/.test(A.status()), [A.status(), A.w.__fetchLog.slice(0, 4)]);

  // ---------------------------------------------------------------- the trial PC (12-Dec-2026): its copy is OneDrive's, the server's may be older
  // Excel changed an entry on OneDrive without a new time stamp, and the server held an older copy stored with {} as []. Switching on must keep
  // the PC's copy and send it up, not take the server's; switching off and on again starts afresh.
  const tIdb = new IDBFactory();
  let T = await phone("srvT", { cfg: { hub: true }, fetch: phoneFetch(O), idb: tIdb });
  await T.set("entries", R + "-x", { type: "recipe", lot_no: "X1", cells: {}, after: { a: {} }, status: "imported", _at: "2026-12-01T10:00:00.000Z", _by: "x" });
  await T.sync();
  const tx = await T.get("entries", R + "-x");
  await O.post("import", { docs: [{ col: "entries", id: R + "-x", data: tx }] });
  const stale = JSON.stringify(Object.assign({}, tx, { cells: [], after: { a: [] }, status: "pending" })).replace(/'/g, "''");
  sql(`UPDATE docs SET data='${stale}' WHERE id='${R}-x'`);
  await O.post("settings_save", { values: { records_on_server: true } });
  T = await phone("srvT", { cfg: { hub: true }, fetch: phoneFetch(O), idb: tIdb });
  await T.sync(); await T.sync();
  const tx2 = await T.get("entries", R + "-x");
  ok("trial PC on the server: it keeps its own copy", T.w.__ssiSync.state().hub.onServer === true && tx2.status === "imported" && JSON.stringify(tx2) === JSON.stringify(tx), [tx2, T.status()]);
  ok("...and the server now has it, {} kept", JSON.stringify((await srv(R + "-x")).data) === JSON.stringify(tx), (await srv(R + "-x")).data);
  ok("...nothing left waiting", T.dirty().length === 0, T.dirty());
  await O.post("settings_save", { values: { records_on_server: false } });
  await T.sync(); await T.sync();
  ok("switched off: the next switch on starts afresh", T.w.__ssiSync.state().hub.onServer === false && !T.w.__ssiSync.state().meta.hubPulled, T.w.__ssiSync.state().meta.hubPulled);
  console.log("FAILS " + fails()); process.exit(fails() ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
