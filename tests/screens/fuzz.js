const { boot, sleep } = require("./boot.js");
const TYPES = "archive audit chem chem_add chem_adjust chem_alias chem_delete chem_dye chem_edit chem_purchase chem_readjust chem_rename chem_undo chem_void count delivery delivery_void dye lot_balance lot_delete lot_edit lot_move lot_return mach_add mach_delete mach_edit new_lot no_finish order order_close order_edit order_short page_new part_ahead po_delete po_item_delete po_link po_share po_unlink pur_bill purchase purchase_close purchase_decision purchase_delete purchase_edit purchase_merge purchase_split recipe recipe_delete return_sale rework rework_done rework_merge rework_use rework_void route_set skins skins_back stage stage_add tally_delete".split(" ");
const odd = [undefined, null, "", "abc", -5, 1e12, NaN, [], {}, "2026-13-45", "L0", [1, 2], { a: 1 }, true];
let seed = Number(process.env.SEED || 1); const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const FIELDS = ["lot_no", "lot", "pcs", "sqft", "qty", "stage", "to", "from", "date", "day", "chemical", "name", "process", "rows", "cells", "lines", "items", "po", "po_no", "customer", "party", "rate", "amount", "note", "id", "line_id", "purchase_no", "supplier", "before", "after", "data", "status"];
process.on("uncaughtException", (x) => { (global.__errs || []).push("UNCAUGHT " + String(x && x.message) + " @ " + String(x && x.stack || "").split("\n").slice(1, 4).map((s) => s.trim().replace(/https:\/\/app.test\/:/, "line ")).join(" < ")); });
(async () => {
  process.env.APPDB = process.env.APPDB || "/tmp/ssi-xss.b64";
  const { w, errs } = await boot(); global.__errs = errs; const d = w.document; w.addEventListener("error", (ev) => errs.push("WINERR " + (ev.error && ev.error.message) + " @ " + String(ev.error && ev.error.stack || "").split("\n").slice(1, 3).map((s) => s.trim().replace(/https:\/\/app.test\/:/, "line ")).join(" < ")));
  const db = await w.claude.use("db");
  const N = Number(process.env.N || 150);
  for (let i = 0; i < N; i++) {
    const e = { id: "fz" + i, type: pick(TYPES), status: pick(["pending", "applied", "cancelled", undefined, "weird"]), created_at: pick([new Date(Date.now() - rnd() * 9e8).toISOString(), undefined, "garbage", 5]), by: pick(["x", undefined, 7]), _at: new Date().toISOString() };
    const dd = {}; for (const f of FIELDS) if (rnd() < 0.4) dd[f] = pick(odd.concat(["L1", "Liming", "2026-12-01", 3, "Q1"]));
    if (process.env.NODATA ? rnd() < 0.5 : true) e.data = dd;
    try { await db.collection("entries").doc(e.id).set(JSON.parse(JSON.stringify(e))); } catch (x) { errs.push("set " + x.message); }
  }
  for (const c of ["quotes", "invoices", "payments", "people", "runs", "audits"]) for (let i = 0; i < 10; i++) {
    const v = {}; for (const f of FIELDS) if (rnd() < 0.5) v[f] = pick(odd); v._at = new Date().toISOString();
    try { await db.collection(c).doc("fz" + c + i).set(JSON.parse(JSON.stringify(v))); } catch (x) { errs.push("set " + c + " " + x.message); }
  }
  await sleep(4000);
  const tabs = [...d.querySelectorAll("nav button")]; const seen = [];
  for (const t of tabs) { t.click(); await sleep(500); const L = d.querySelector("#list"); seen.push(t.textContent.trim().slice(0, 14) + ": " + (L ? L.textContent.replace(/\s+/g, " ").slice(0, 70) : "NO LIST"));
    for (const it of [...d.querySelectorAll("#list button.row")].slice(0, 5)) { try { it.click(); await sleep(250); } catch (x) { errs.push("click " + x.message); } } }
  // menus: Sales, Settings and the like
  for (const b of [...d.querySelectorAll("header button, .menu button, [data-menu]")].slice(0, 20)) { try { b.click(); await sleep(200); } catch (x) { errs.push("menu " + x.message); } }
  const bt = d.body.textContent; const fatal = (bt.match(/.{0,60}(could not be opened|Something went wrong|Aborted|crash).{0,60}/i) || [""])[0];
  console.log(seen.join("\n")); console.log("FATAL-TEXT", fatal, "ERRS", errs.length); console.log([...new Set(errs)].slice(0, 25).join("\n"));
  process.exit(0);
})();
