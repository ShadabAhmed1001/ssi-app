// An entry closed into the records before v273 (stored with no data part) must not read as "changed" after v273, which gives
// such an entry an empty data part as it arrives. Before the fix every such entry was listed as "could not be recorded"
// (289 on the PC, 12-Dec-2026) and the daily tidy-up stopped.
const { boot, sleep } = require("../screens/boot.js");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
let fails = 0; const ok = (n, c, x) => { console.log((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x))); if (!c) fails++; };
const DAY = 864e5, iso = (ms) => new Date(ms).toISOString();
const oldSig = (e) => { const s = JSON.stringify([e.type, e.lot_no, e.data, e.changes, e.to_stage, e.entry_date, e.pcs, e.sqft, e.doc_no, e.note, e.status, e.process, e.after, e.base_version, e.load_cur, e.base_lot, e.lines, e.by_sec]); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
(async () => {
  execFileSync("python3", [path.join(__dirname, "../screens/mkxss.py")]);
  const { w, errs } = await boot({ before: (win) => win.localStorage.setItem("ssi-records", "app") });
  const H = w.__ssiHooks, S = w.__ssi, db = await w.claude.use("db"), now = Date.now();
  execFileSync("python3", ["-c", "import sqlite3,base64;open('/tmp/ssi-fold0.sqlite','wb').write(base64.b64decode(open('/tmp/ssi-xss.b64').read()));c=sqlite3.connect('/tmp/ssi-fold0.sqlite');c.execute(\"INSERT OR REPLACE INTO meta VALUES('built_at','2026-12-01T00:00:00')\");c.commit()"]);
  await H.useBase(new Uint8Array(fs.readFileSync("/tmp/ssi-fold0.sqlite"))); await sleep(500);
  const e1 = { type: "stage", status: "pending", lot_no: "L0", to_stage: "Tanning", entry_date: "2026-12-03", created_at: iso(now - 6 * DAY), entered_by: "t", _at: iso(now) };
  const e2 = { type: "stage", status: "pending", lot_no: "L0", to_stage: "Dyeing", entry_date: "2026-12-04", created_at: iso(now - 5 * DAY), entered_by: "t", _at: iso(now) };
  await db.collection("entries").doc("e1").set(e1); await db.collection("entries").doc("e2").set(e2); await sleep(1500);
  const c1 = H.compact(iso(now - 3 * DAY), 1);
  ok("the tidy-up closes both entries", c1 && c1.n === 2, c1 && c1.n);
  // as a base made before v273: the entries' signatures without the empty data part
  const f = "/tmp/ssi-fold1.sqlite"; fs.writeFileSync(f, Buffer.from(c1.bytes));
  execFileSync("python3", ["-c", "import sqlite3,sys;c=sqlite3.connect(sys.argv[1]);c.execute('UPDATE app_folded SET sig=? WHERE id=?',(sys.argv[2],'e1'));c.execute('UPDATE app_folded SET sig=? WHERE id=?',(sys.argv[3],'e2'));c.commit()", f, oldSig(e1), oldSig(Object.assign({}, e2, { to_stage: "Liming" }))]);
  await H.useBase(new Uint8Array(fs.readFileSync(f))); await sleep(1500);
  const er = S.errs();
  ok("an entry closed before v273 does not read as changed", !er.e1, er);
  ok("...one that really changed still does", /already closed/.test(er.e2 || ""), er);
  console.log("errors", errs.slice(0, 5)); console.log("FAILS " + fails); process.exit(fails ? 1 : 0);
})();
