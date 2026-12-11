const { phone, remote, store, ok, sleep, fails } = require("./harness");
(async () => {
  const A = await phone("PhoneA"), B = await phone("PhoneB");
  ok("phones started and synced", /Synced|not found/.test(A.status()), A.status());

  // 1. a record made on A reaches B
  await A.set("quotes", "q1", { party: "Fame", rate: 90 }); await A.sync(); await B.sync();
  ok("a quote made on phone A reaches phone B", ((await B.get("quotes", "q1")) || {}).party === "Fame", await B.get("quotes", "q1"));

  // 2. deletes
  await A.del("quotes", "q1"); await A.sync();
  ok("the delete reached OneDrive", remote("quotes/q1.json") === null);
  await B.sync();
  ok("FINDING-check: a quote deleted on phone A also goes from phone B", (await B.get("quotes", "q1")) === null, "phone B still shows the deleted quote");
  if (await B.get("quotes", "q1")) {
    await B.set("quotes", "q1", { party: "Fame", rate: 91 }); await B.sync(); await A.sync();
    ok("FINDING-check: an edit on phone B does not bring back the quote phone A deleted", (await A.get("quotes", "q1")) === null, "the deleted quote is back on phone A");
  }
  await A.set("payments", "p1", { party: "Fame", amount: 5000 }); await A.sync(); await B.sync();
  await A.del("payments", "p1"); await A.sync(); await B.sync();
  ok("FINDING-check: a payment deleted on phone A also goes from phone B (else ledgers differ)", (await B.get("payments", "p1")) === null, "phone B still counts the deleted payment");

  // 3. an edit made while the same record is being sent
  await A.set("invoices", "i1", { party: "Mohiuddin", v: 1 }); await A.sync();
  A.w.__slow = "invoices/i1.json"; A.w.__slowMs = 1500;
  await A.set("invoices", "i1", { party: "Mohiuddin", v: 2 });
  const run = A.w.__ssiSync.sync(); await sleep(500);                 // v2 is on its way (slow network)
  await A.set("invoices", "i1", { party: "Mohiuddin", v: 3 });        // corrected again meanwhile
  await run; await A.idle(); A.w.__slow = ""; await sleep(3000); await A.sync(); await A.sync();
  ok("phone A shows the newest (v3)", (await A.get("invoices", "i1")).v === 3);
  ok("FINDING-check: an edit made while the same record was uploading still reaches OneDrive", (remote("invoices/i1.json") || {}).v === 3,
     "OneDrive has v" + (remote("invoices/i1.json") || {}).v + "; phone A has v3 and nothing waiting to send: " + JSON.stringify(A.dirty()));
  await B.sync(); ok("...and phone B gets v3", ((await B.get("invoices", "i1")) || {}).v === 3, await B.get("invoices", "i1"));

  // 4. two phones change one record before syncing: one change is dropped silently
  await A.set("quotes", "q2", { party: "Arif", rate: 70 }); await A.sync(); await B.sync();
  A.w.__offline = true; B.w.__offline = true;
  await A.set("quotes", "q2", { party: "Arif", rate: 75, by: "A" }); await sleep(20);
  await B.set("quotes", "q2", { party: "Arif", rate: 72, by: "B", note: "B added a note" });
  A.w.__offline = false; B.w.__offline = false; await A.sync(); await B.sync(); await A.sync();
  const a = await A.get("quotes", "q2"), b = await B.get("quotes", "q2");
  ok("both phones end with the same quote", JSON.stringify(a) === JSON.stringify(b), [a, b]);
  const lost = [].concat(A.w.__ssiSync.state().meta.lostEdits || [], B.w.__ssiSync.state().meta.lostEdits || []).filter((x) => x.id === "q2");
  ok("FINDING-check: when two phones change one record, the losing change is kept or the user is told", lost.some((x) => x.lost && (x.lost.rate === 75 || x.lost.rate === 72)), "kept: " + JSON.stringify({ rate: b.rate, by: b.by }) + "; the other change is gone and nobody was told");

  // 5. a phone whose clock is a day behind
  const C = await phone("PhoneC", { dateOffset: -86400000 });
  await A.set("quotes", "q3", { party: "Z", rate: 1 }); await A.sync(); await C.sync();
  await C.set("quotes", "q3", { party: "Z", rate: 2 }); await C.sync(); await A.sync();
  ok("FINDING-check: a phone whose clock is a day behind still gets its edit to other phones", ((await A.get("quotes", "q3")) || {}).rate === 2,
     "phone A keeps rate " + ((await A.get("quotes", "q3")) || {}).rate + " and phone C now shows " + ((await C.get("quotes", "q3")) || {}).rate);

  // 6. offline for a while, many entries, then back: all arrive, none twice
  A.w.__offline = true; for (let i = 0; i < 60; i++) await A.set("entries", "off" + i, { type: "stage", lot_no: "L" + i, created_at: new Date().toISOString() });
  ok("offline: 60 changes wait on the phone", A.dirty().length >= 60, A.dirty().length);
  A.w.__offline = false; await A.sync(); await B.sync();
  let got = 0; for (let i = 0; i < 60; i++) if (await B.get("entries", "off" + i)) got++;
  ok("all 60 offline entries reach phone B", got === 60, got);
  // the network drops in the middle of sending
  let n = 0; A.w.__offline = false;
  const f0 = A.w.fetch; A.w.fetch = async (u, o) => { if ((o || {}).method === "PUT" && /entries\/mid/.test(u) && ++n === 4) throw new TypeError("Failed to fetch"); return f0(u, o); };
  for (let i = 0; i < 8; i++) await A.set("entries", "mid" + i, { type: "stage", n: i });
  await sleep(3000); await A.idle(); A.w.fetch = f0; await A.sync(); await B.sync();
  got = 0; for (let i = 0; i < 8; i++) if (await B.get("entries", "mid" + i)) got++;
  ok("network drops mid-send: everything still arrives after the next sync", got === 8 && A.dirty().length === 0, got + " arrived, waiting " + A.dirty());

  // 7. the app is closed between saving a record and noting it must be sent
  const { IDBFactory } = require("./harness");
  const idb = new IDBFactory(); const D = await phone("PhoneD", { idb });
  D.w.__offline = true; await D.set("entries", "kill1", { type: "stage", n: 1 });
  ok("saved record is marked to send", D.dirty().includes("entries/kill1"));
  D.dom.window.close(); const D2 = await phone("PhoneD", { idb });
  ok("after the app was closed and opened, the record is still on the phone", !!(await D2.get("entries", "kill1")));
  ok("...and it reaches OneDrive once the phone is online again", !!remote("entries/kill1.json"), D2.dirty());

  // 8. a broken file in OneDrive (half-written by another phone): does the sync stop for everyone?
  store.set("SSI/PRODUCTION/Phone entries/app/entries/broken.json", { body: '{"type":"stage", "lot', etag: '"bad1"', at: new Date().toISOString() });
  await B.set("entries", "after-broken", { type: "stage" }); await B.sync();
  ok("FINDING-check: one broken file in OneDrive does not stop phone B's sync", /Synced|not found/.test(B.status()), B.status());
  await A.set("entries", "after-broken-2", { type: "stage" }); await A.sync(); await B.sync();
  ok("FINDING-check: ...phone B still receives new records after the broken file", !!(await B.get("entries", "after-broken-2")), "phone B gets nothing new while the broken file is there: " + B.status());
  store.delete("SSI/PRODUCTION/Phone entries/app/entries/broken.json");

  console.log("FAILS", fails()); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
