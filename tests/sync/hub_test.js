// The owner's phone copying records to the Hidelogic server (hub: true): a phone that suddenly lacks many records
// must not tell the server to delete them all; a few real deletions still go.
const { phone, ok, sleep, fails } = require("./harness");
(async () => {
  const server = new Map(); const calls = []; const q = () => [...server.keys()].filter((k) => k.startsWith("quotes/")).length;
  const fetch = async (url, o = {}) => {
    const u = new URL(url, "https://app.test/"), a = u.searchParams.get("a");
    if (a === "me") return new Response(JSON.stringify({ user: { status: "active", owner: true } }));
    const b = JSON.parse(o.body || "{}"); calls.push(a);
    if (a === "import") { b.docs.forEach((d) => server.set(d.col + "/" + d.id, d.data)); return new Response(JSON.stringify({ ok: true, skipped: [] })); }
    if (a === "push") return new Response(JSON.stringify({ results: b.docs.map((d) => { server.delete(d.col + "/" + d.id); return { col: d.col, id: d.id, ok: true }; }) }));
    return new Response("{}", { status: 404 });
  };
  const A = await phone("hubA", { cfg: { hub: true }, fetch });
  for (let i = 0; i < 40; i++) await A.set("quotes", "q" + i, { n: i, _at: new Date().toISOString() });
  await A.sync(); await A.w.__ssiSync.hubMirror(); await A.idle();
  ok("40 records copied to the server", q() === 40, q());
  for (let i = 0; i < 3; i++) await A.del("quotes", "q" + i);
  await A.sync(); await A.w.__ssiSync.hubMirror(); await A.idle();
  ok("3 real deletions reach the server", q() === 37, q());
  calls.length = 0;
  for (let i = 3; i < 33; i++) await A.del("quotes", "q" + i);
  await A.sync(); await A.w.__ssiSync.hubMirror(); await A.idle();
  ok("30 records missing at once are not deleted on the server", q() === 37 && !calls.includes("push"), { size: q(), calls });
  ok("...and the phone says so", /not removed from Hidelogic/.test(A.w.__ssiSync.state().hub.err), A.w.__ssiSync.state().hub);
  console.log("FAILS " + fails()); process.exit(fails() ? 1 : 0);
})();
