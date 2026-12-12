// A phone offline for days sends an old stage move after the daily tidy-up has closed newer moves into the records.
// The late move must go into the lot's history without moving the lot back to an old stage.
const { boot, sleep } = require("../screens/boot.js");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
let fails = 0; const ok = (n, c, x) => { console.log((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x))); if (!c) fails++; };
const DAY = 864e5, iso = (ms) => new Date(ms).toISOString();
function lot(bytes, sql) { const f = "/tmp/ssi-late.sqlite"; fs.writeFileSync(f, Buffer.from(bytes)); return execFileSync("python3", ["-c", "import sqlite3,sys,json;c=sqlite3.connect(sys.argv[1]);print(json.dumps(c.execute(sys.argv[2]).fetchall()))", f, sql]).toString(); }
(async () => {
  execFileSync("python3", [path.join(__dirname, "../screens/mkxss.py")]);   // a starting database with lots L0..L2 at stage Liming
  const { w, errs } = await boot({ before: (win) => win.localStorage.setItem("ssi-records", "app") });
  const H = w.__ssiHooks, db = await w.claude.use("db"), now = Date.now();
  execFileSync("python3", ["-c", "import sqlite3,base64;open('/tmp/ssi-late0.sqlite','wb').write(base64.b64decode(open('/tmp/ssi-xss.b64').read()));c=sqlite3.connect('/tmp/ssi-late0.sqlite');c.execute(\"INSERT OR REPLACE INTO meta VALUES('built_at','2026-12-01T00:00:00')\");c.commit()"]);
  const b0 = new Uint8Array(fs.readFileSync("/tmp/ssi-late0.sqlite"));
  await H.useBase(b0); await sleep(500);
  const st = (id, to, day, made) => db.collection("entries").doc(id).set({ type: "stage", status: "pending", lot_no: "L0", to_stage: to, entry_date: day, created_at: iso(made), entered_by: "t", _at: iso(now) });
  await st("e1", "Tanning", "2026-12-03", now - 6 * DAY); await st("e2", "Dyeing", "2026-12-05", now - 5 * DAY); await sleep(1500);
  const c1 = H.compact(iso(now - 3 * DAY), 1);
  ok("the daily tidy-up closes the two moves", c1 && c1.n === 2, c1 && c1.n);
  await H.useBase(c1.bytes); await sleep(800);
  ok("after the tidy-up the lot is at Dyeing", /Dyeing/.test(lot(c1.bytes, "SELECT stage FROM lots WHERE lot_no='L0'")));
  await st("e0", "Soaking", "2026-12-02", now - 7 * DAY); await sleep(1500);   // the offline phone's move, made before both
  const c2 = H.compact(iso(now), 1);
  const s = lot(c2.bytes, "SELECT stage, stage_since FROM lots WHERE lot_no='L0'"), log = lot(c2.bytes, "SELECT to_stage, moved_on, note FROM lot_stage_log WHERE lot_no='L0' ORDER BY id");
  ok("FINDING-check: a late move does not put the lot back to an old stage", /Dyeing/.test(s), s);
  ok("...the late move is kept in the lot's history, waiting for a decision", /Soaking/.test(log) && /Late move, waiting for a decision/.test(log), log);
  // v274 (Shadab: ask on the phone): the lot page asks; Keep leaves the lot, and the question goes away on every phone
  await H.useBase(c2.bytes); await sleep(800);
  const tab = w.document.querySelector('[data-tab="lots"]'); if (tab) tab.click(); await sleep(400);
  const it = w.document.querySelector('[data-k="L0"]'); ok("the lot is listed", !!it); if (it) it.click(); await sleep(500);
  const keep = w.document.querySelector('#detail [data-late="keep"]'), back = w.document.querySelector('#detail [data-late="back"]');
  ok("the lot page asks: keep or go back", keep && back && /Dyeing/.test(keep.textContent) && /Soaking/.test(back.textContent), w.document.querySelector('#detail') && w.document.querySelector('#detail').textContent.slice(0, 300));
  if (keep) keep.click(); await sleep(1500);
  ok("after Keep the question is gone", !w.document.querySelector('#detail [data-late]'));
  const all = Object.values(await new Promise((r) => db.collection("entries").onSnapshot((sn) => r(Object.fromEntries(sn.docs.map((d) => [d.id, d.data()]))))));
  ok("a late_move entry (keep) was saved", all.some((e) => e.type === "late_move" && e.data && e.data.choice === "keep" && e.data.to === "Soaking"), all.filter((e) => e.type === "late_move"));
  await sleep(50); const c2b = H.compact(iso(Date.now()), 1);
  ok("after the tidy-up: still at Dyeing, the history says kept", /Dyeing/.test(lot(c2b.bytes, "SELECT stage FROM lots WHERE lot_no='L0'")) && /lot kept where it was/.test(lot(c2b.bytes, "SELECT note FROM lot_stage_log WHERE lot_no='L0' AND to_stage='Soaking'")), lot(c2b.bytes, "SELECT note FROM lot_stage_log WHERE lot_no='L0'"));
  // Go back on another lot: a new stage move today puts it there
  const st1 = (id, to, day, made) => db.collection("entries").doc(id).set({ type: "stage", status: "pending", lot_no: "L1", to_stage: to, entry_date: day, created_at: iso(made), entered_by: "t", _at: iso(now) });
  await st1("f1", "Dyeing", "2026-12-05", now - 5 * DAY); await sleep(800); await st1("f0", "Tanning", "2026-12-02", now - 4 * DAY); await sleep(1200);
  const it1 = w.document.querySelector('[data-k="L1"]'); if (it1) it1.click(); await sleep(500);
  const back1 = w.document.querySelector('#detail [data-late="back"]'); ok("L1 asks too", !!back1);
  w.confirm = () => true; if (back1) back1.click(); await sleep(1500);
  await sleep(50); const c2c = H.compact(iso(Date.now()), 1);
  ok("Go back: L1 is at Tanning, history says went back", /Tanning/.test(lot(c2c.bytes, "SELECT stage FROM lots WHERE lot_no='L1'")) && /went back to it/.test(lot(c2c.bytes, "SELECT note FROM lot_stage_log WHERE lot_no='L1' AND to_stage='Tanning' AND note LIKE 'Late%'")), lot(c2c.bytes, "SELECT stage, stage_since FROM lots WHERE lot_no='L1'") + lot(c2c.bytes, "SELECT to_stage, note FROM lot_stage_log WHERE lot_no='L1'"));
  await H.useBase(c2c.bytes); await sleep(800);
  // an ordinary move dated today still moves the lot
  await st("e3", "Finishing", new Date().toISOString().slice(0, 10), now - 1000); await sleep(1500);
  await sleep(50); const c3 = H.compact(iso(Date.now()), 1);   // (after the decisions above)
  ok("a move dated today still moves the lot", /Finishing/.test(lot(c3.bytes, "SELECT stage FROM lots WHERE lot_no='L0'")), lot(c3.bytes, "SELECT stage FROM lots WHERE lot_no='L0'"));
  console.log("errors", errs.slice(0, 5)); console.log("FAILS " + fails); process.exit(fails ? 1 : 0);
})();
