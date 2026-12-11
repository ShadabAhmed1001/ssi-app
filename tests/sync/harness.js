// Phones running the real onedrive.js (in jsdom) against one fake OneDrive held in memory.
const { JSDOM } = require("jsdom");
const { IDBFactory, IDBKeyRange } = require("fake-indexeddb");
const fs = require("fs");
const APP = process.env.APP || require("path").join(__dirname, "../..");
const store = new Map(); let etag = 1;
let fails = 0;
const ok = (n, c, x) => { console.log((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + String(x === undefined ? "" : typeof x === "string" ? x : JSON.stringify(x)).slice(0, 300))); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

async function graph(url, o = {}) {
  const u = new URL(url), m = (o.method || "GET").toUpperCase();
  if (u.host === "dl.test") { const it = store.get(decodeURIComponent(u.pathname.slice(1))); return it ? new Response(it.body) : new Response("", { status: 404 }); }
  const i = u.pathname.indexOf("/root:/"); let p = i >= 0 ? decodeURIComponent(u.pathname.slice(i + 7)) : "";
  const meta = (path, it) => ({ name: path.split("/").pop(), eTag: it.etag, size: it.body.length, file: {}, lastModifiedDateTime: it.at, "@microsoft.graph.downloadUrl": "https://dl.test/" + encodeURIComponent(path) });
  if (p.endsWith(":/children")) { const f = p.slice(0, -10).replace(/\/+$/, "") + "/"; return json({ value: [...store].filter(([k]) => k.startsWith(f) && !k.slice(f.length).includes("/")).map(([k, it]) => meta(k, it)) }); }
  if (p.endsWith(":/content")) {
    p = p.slice(0, -9);
    if (m === "PUT") { const b = o.body == null ? "" : typeof o.body === "string" ? o.body : Buffer.from(await o.body.arrayBuffer()).toString("utf8"); const it = { body: b, etag: '"e' + etag++ + '"', at: new Date().toISOString() }; store.set(p, it); return json({ eTag: it.etag }); }
    const it = store.get(p); return it ? new Response(it.body) : new Response("", { status: 404 });
  }
  if (m === "DELETE") { store.delete(p); return new Response(null, { status: 204 }); }
  const it = store.get(p); return it ? json(meta(p, it)) : json({}, 404);
}

async function phone(name, opts = {}) {
  const dom = new JSDOM("<!doctype html><html><head></head><body><header></header></body></html>", { url: "https://app.test/", runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.indexedDB = opts.idb || new IDBFactory(); w.IDBKeyRange = IDBKeyRange; w.Blob = Blob; w.Response = Response;
  w.__slow = ""; w.__slowMs = 1500; w.__offline = false; w.__fetchLog = [];
  w.fetch = async (url, o = {}) => {
    if (w.__offline) throw new TypeError("Failed to fetch");
    if (w.__slow && (o.method || "GET") === "PUT" && String(url).includes(w.__slow)) await sleep(w.__slowMs);
    w.__fetchLog.push((o.method || "GET") + " " + url);
    if (/graph\.microsoft\.com|dl\.test/.test(url)) return graph(url, o);
    if (opts.fetch) return opts.fetch(url, o);
    return new Response("{}", { status: 404 });
  };
  if (opts.dateOffset) w.eval(`(() => { const D = Date, off = ${opts.dateOffset}; window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + off])); } static now() { return D.now() + off; } }; })()`);
  w.msal = { PublicClientApplication: class { async initialize() {} async handleRedirectPromise() { return null; }
    getAllAccounts() { return [{ name, username: name + "@x.test", idTokenClaims: { oid: name }, localAccountId: name }]; }
    async acquireTokenSilent() { return { accessToken: "t" }; } async loginRedirect() {} } };
  w.__ssiHooks = Object.assign({ ready: () => true, pending: () => 0 }, opts.hooks || {});
  w.eval(fs.readFileSync(APP + "/config.js", "utf8") + (opts.cfg ? ";Object.assign(window.SSI_CONFIG," + JSON.stringify(opts.cfg) + ")" : ""));
  w.eval(fs.readFileSync(APP + "/onedrive.js", "utf8"));
  global.__w = w;
  if (process.env.DBG) setInterval(() => console.log("st:", name, (w.document.querySelector(".odbar .odt") || {}).textContent, w.__fetchLog.slice(-2)), 2000).unref();
  const P = { name, w, dom,
    db: () => w.claude.use("db"),
    set: async (c, id, v) => (await P.db()).collection(c).doc(id).set(v),
    del: async (c, id) => (await P.db()).collection(c).doc(id).delete(),
    get: async (c, id) => { const g = await (await P.db()).collection(c).doc(id).get(); return g.exists ? g.data() : null; },
    dirty: () => Object.keys(w.__ssiSync.state().dirty),
    idle: async () => { await sleep(50); for (let i = 0; i < 600; i++) { const t = (w.__ssiOD && w.__ssiOD.status().text) || ""; if (!/Syncing|Getting|Reading|Starting/.test(t)) return t; await sleep(50); } return "timeout"; },
    sync: async () => { await P.idle(); await w.__ssiSync.sync(); return P.idle(); },
    status: () => w.__ssiOD.status().text,
  };
  await sleep(100); await P.idle();
  return P;
}
const remote = (p) => { const it = store.get("SSI/PRODUCTION/Phone entries/app/" + p); return it ? JSON.parse(it.body) : null; };
module.exports = { phone, remote, store, ok, sleep, fails: () => fails, IDBFactory };
