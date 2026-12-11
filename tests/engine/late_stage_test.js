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
  ok("...the late move is kept in the lot's history", /Soaking/.test(log), log);
  // an ordinary move dated today still moves the lot
  await st("e3", "Finishing", new Date().toISOString().slice(0, 10), now - 1000); await sleep(1500);
  const c3 = H.compact(iso(now + 1000), 1);
  ok("a move dated today still moves the lot", /Finishing/.test(lot(c3.bytes, "SELECT stage FROM lots WHERE lot_no='L0'")), lot(c3.bytes, "SELECT stage FROM lots WHERE lot_no='L0'"));
  console.log("errors", errs.slice(0, 5)); console.log("FAILS " + fails); process.exit(fails ? 1 : 0);
})();
