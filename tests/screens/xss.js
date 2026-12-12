const { boot, sleep } = require("./boot.js");
(async () => {
  process.env.APPDB = "/tmp/ssi-xss.b64";
  const { w, errs } = await boot();
  const d = w.document, hits = new Set(), seen = [];
  const check = (where) => { const h = d.querySelectorAll("[data-xss], img[onerror]"); if (h.length || w.__xss) hits.add(where + ": " + h.length + " planted elements" + (w.__xss ? " and script ran" : "")); };
  check("start");
  const text = () => (d.querySelector("main") || d.body).textContent.replace(/\s+/g, " ").slice(0, 120);
  const tabs = [...d.querySelectorAll("nav button, .tabs button, [data-tab]")];
  console.log("tabs", tabs.map((b) => b.textContent.trim().slice(0, 15)));
  for (const t of tabs) {
    t.click(); await sleep(400); check("tab " + t.textContent.trim().slice(0, 15)); seen.push(t.textContent.trim().slice(0, 12) + " → " + text().slice(0, 60));
    const items = [...d.querySelectorAll("#list button.row")].slice(0, 3);
    for (const it of items) { try { it.click(); await sleep(300); check("item in " + t.textContent.trim().slice(0, 12)); for (const b of [...d.querySelectorAll("#detail button")].slice(0, 25)) { if (/delete|void|remove|undo/i.test(b.textContent)) continue; try { b.click(); await sleep(150); check("detail button " + b.textContent.trim().slice(0, 20)); const bk = d.querySelector(".sheet .close, [data-close], button.back"); if (bk) bk.click(); } catch (e) { errs.push("btn " + e.message); } } } catch (e) { errs.push("click " + e.message); } }
  }
  console.log(seen.join("\n")); console.log("HITS", [...hits]); console.log("errs", errs.slice(0, 15));
  process.exit(0);
})();
