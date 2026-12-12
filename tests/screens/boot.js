const { JSDOM, ResourceLoader, VirtualConsole } = require("jsdom");
const { IDBFactory, IDBKeyRange } = require("fake-indexeddb");
const fs = require("fs"), path = require("path");
const APP = process.env.APP || path.join(__dirname, "../..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function boot(opts = {}) {
  const errs = []; const vc = new VirtualConsole(); vc.on("jsdomError", (e) => errs.push(String(e.message || e).slice(0, 200))); vc.on("error", (e, ...r) => errs.push("console: " + String(e).slice(0, 200) + " | " + r.map((x) => String(x && x.stack || x).split("\n").slice(0, 3).join(" < ")).join(" ").slice(0, 300)));
  let html = fs.readFileSync(path.join(APP, "index.html"), "utf8");
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, f) => { if (f.includes("msal")) return ""; let c = fs.readFileSync(path.join(APP, f), "utf8"); if (f === "config.js") c += ";window.SSI_CONFIG.lockHash='';"; return "<script>" + c.replace(/<\/script/gi, "<\\/script") + "</script>"; });
  const dom = new JSDOM(html, { url: "https://app.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { if (opts.before) opts.before(w); w.indexedDB = new IDBFactory(); w.IDBKeyRange = IDBKeyRange; w.fetch = async (url) => { const u = new URL(String(url), "https://app.test/"); if (u.host === "app.test") { const f = path.join(APP, decodeURIComponent(u.pathname)); if (u.pathname === "/appdb.txt" && process.env.APPDB) return new Response(fs.readFileSync(process.env.APPDB)); if (fs.existsSync(f) && fs.statSync(f).isFile()) return new Response(fs.readFileSync(f)); } return new Response("{}", { status: 404 }); }; w.Response = Response; w.Blob = Blob;
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }); w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
      w.msal = { PublicClientApplication: class { async initialize() {} async handleRedirectPromise() { return null; } getAllAccounts() { return []; } async acquireTokenSilent() { throw new Error("x"); } async loginRedirect() {} } };
      Object.defineProperty(w.navigator, "serviceWorker", { value: { register: async () => ({ update() {}, addEventListener() {} }), addEventListener() {}, controller: null, ready: new Promise(() => {}) } }); } });
  await new Promise((r) => dom.window.addEventListener("load", r)); await sleep(3000);
  return { dom, w: dom.window, errs };
}
module.exports = { boot, sleep };
if (require.main === module) boot().then(({ w, errs }) => { console.log("title", w.document.title); w.document.querySelectorAll("style,script").forEach(e=>e.remove()); console.log("body", w.document.body.textContent.replace(/\s+/g, " ").slice(0, 600)); console.log("errs", errs.slice(0, 10)); process.exit(0); });
