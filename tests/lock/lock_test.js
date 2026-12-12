// App password lock (lock.js) in jsdom: the usual address asks for the password as before; on the Hidelogic address
// (config hub: true) a person signed in to Hidelogic goes straight in. Run: NODE_PATH=<dir with jsdom> node tests/lock/lock_test.js
"use strict";
const fs = require("fs"), path = require("path"), { webcrypto } = require("crypto");
const { JSDOM, VirtualConsole } = require("jsdom");
const LOCK = fs.readFileSync(path.join(__dirname, "..", "..", "lock.js"), "utf8");
let fails = 0;
const ok = (name, c) => { console.log((c ? "ok   " : "FAIL ") + name); if (!c) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function spec(pw, it) {   // the same code lock.js makes, with fewer rounds so the test is quick
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const k = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await webcrypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: it }, k, 256);
  const h = Buffer.from(await webcrypto.subtle.digest("SHA-256", bits)).toString("base64");
  return "pbkdf2$" + it + "$" + Buffer.from(salt).toString("base64") + "$" + h;
}

// one opening of the page. store = { local: {}, session: {} } is carried from one opening to the next, like a phone's tab
async function open(cfg, store, server) {
  const calls = [], vc = new VirtualConsole(); let reloads = 0;
  vc.on("jsdomError", (e) => { if (/navigation/i.test(String(e.message))) reloads++; else console.log("  page error:", e.message); });
  const html = '<!doctype html><html><head><script>window.SSI_CONFIG=' + JSON.stringify(cfg) + '</script><script>' + LOCK.replace(/<\/script/gi, "<\\/script") +
    '</script><script>window.APP_RAN = true</script></head><body><div id="app">the app</div></body></html>';
  const dom = new JSDOM(html, { url: "https://hl.example.com/app/", runScripts: "dangerously", virtualConsole: vc, beforeParse(w) {
    Object.defineProperty(w, "crypto", { value: webcrypto });
    w.TextEncoder = TextEncoder;
    for (const [k, v] of Object.entries(store.local)) w.localStorage.setItem(k, v);
    for (const [k, v] of Object.entries(store.session)) w.sessionStorage.setItem(k, v);
    w.fetch = (url, o) => { calls.push(String(url)); return server(String(url), o); };
  } });
  await wait(60); await new Promise((r) => setImmediate(r)); await wait(60);
  const w = dom.window, save = (s) => { const o = {}; for (let i = 0; i < s.length; i++) o[s.key(i)] = s.getItem(s.key(i)); return o; };
  store.local = save(w.localStorage); store.session = save(w.sessionStorage);
  const gate = !!w.document.querySelector(".gate");
  // jsdom still runs the scripts after the lock's <plaintext>, so "the app runs" means: no lock screen was put up
  return { w, calls, reloads: () => reloads, ran: !!w.APP_RAN && !gate, gate, text: w.document.body.textContent, html: w.document.body.innerHTML };
}
const answer = (j, status) => () => Promise.resolve({ ok: (status || 200) < 400, status: status || 200, json: () => Promise.resolve(j) });
const SIGNED = answer({ user: { id: 3, status: "active" }, perms: { sections: {} } });
const NOBODY = answer({ user: null, setup_needed: false });
const WAITING = answer({ user: { id: 4, status: "pending" } });
const DOWN = () => Promise.reject(new TypeError("Failed to fetch"));

async function typePw(p, pw) {
  const d = p.w.document; d.querySelector("#gpw").value = pw;
  d.querySelector("form").dispatchEvent(new p.w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 40 && !p.reloads() && !/Wrong/.test(d.querySelector("#gmsg").textContent); i++) await wait(25);
}

(async () => {
  const lockHash = await spec("brown-hide-2026", 1000);
  const base = { lockHash, lockSet: "2026-12-11T22:30:00+05:30", clientId: "x", ownerKey: "y" };
  const hubCfg = Object.assign({ hub: true }, base);

  // ---- the usual address (GitHub): exactly as before
  let st = { local: {}, session: {} };
  let p = await open(base, st, SIGNED);
  ok("usual address: locked, the app does not run", p.gate && !!p.w.document.querySelector("#gpw"));
  ok("usual address: never asks the Hidelogic server", p.calls.length === 0);
  ok("usual address: no Hidelogic link", !/Hidelogic/.test(p.text));
  ok("usual address: Forgot password? is there", !!p.w.document.querySelector("#gforgot"));
  await typePw(p, "wrong one"); ok("usual address: a wrong password is refused", /Wrong password/.test(p.w.document.querySelector("#gmsg").textContent) && !st.local["gate.v1"]);
  p = await open(base, st, SIGNED); await typePw(p, "brown-hide-2026");
  ok("usual address: the right password opens it", p.reloads() === 1);
  st.local = Object.assign({}, st.local, { "gate.v1": p.w.localStorage.getItem("gate.v1") });
  p = await open(base, st, SIGNED); ok("usual address: opens for 30 days after that", p.ran && p.calls.length === 0);
  st = { local: {}, session: { "gate.hub": JSON.stringify({ exp: Date.now() + 36e5 }) } };
  p = await open(base, st, SIGNED); ok("usual address: a Hidelogic pass means nothing there", p.gate && !!p.w.document.querySelector("#gpw"));

  // ---- Hidelogic address, signed in there: straight in
  st = { local: {}, session: {} };
  p = await open(hubCfg, st, SIGNED);
  ok("Hidelogic, signed in: asks the server who is signed in", p.calls.some((u) => u === "/api/?a=me"));
  ok("Hidelogic, signed in: no password asked, the page opens again", p.reloads() === 1 && !p.w.document.querySelector("#gpw"));
  ok("Hidelogic, signed in: the pass is kept for this tab only", !!st.session["gate.hub"] && !st.local["gate.hub"] && !st.local["gate.v1"]);
  p = await open(hubCfg, st, SIGNED);
  ok("Hidelogic, signed in: the app runs", p.ran && p.reloads() === 0);
  ok("Hidelogic, signed in: the server is asked again at each opening", p.calls.length === 1);

  // signed out of Hidelogic later: the tab locks
  p = await open(hubCfg, st, NOBODY);
  ok("Hidelogic, signed out since: the tab locks again", p.reloads() === 1 && !st.session["gate.hub"]);
  p = await open(hubCfg, st, NOBODY);
  ok("Hidelogic, signed out: the password is asked", p.gate && !!p.w.document.querySelector("#gpw"));
  ok("Hidelogic, signed out: a link to sign in to Hidelogic", !!p.w.document.querySelector('a[href="/"]'));
  ok("Hidelogic, signed out: Forgot password? is still there", !!p.w.document.querySelector("#gforgot"));
  await typePw(p, "brown-hide-2026"); ok("Hidelogic, signed out: the password still opens it", p.reloads() === 1);

  // waiting or switched-off people, and a server that can't be reached
  st = { local: {}, session: {} };
  p = await open(hubCfg, st, WAITING); ok("Hidelogic, waiting for the owner: the password is asked", p.gate && !!p.w.document.querySelector("#gpw") && !st.session["gate.hub"]);
  p = await open(hubCfg, st, answer({ user: { id: 5, status: "blocked" } })); ok("Hidelogic, switched off: the password is asked", !!p.w.document.querySelector("#gpw") && !st.session["gate.hub"]);
  p = await open(hubCfg, st, answer({ user: { id: 6, status: "active" } })); ok("Hidelogic, factory switched off (no perms): the password is asked", !!p.w.document.querySelector("#gpw"));
  p = await open(hubCfg, st, answer({ error: "x" }, 500)); ok("Hidelogic, server error: the password is asked", !!p.w.document.querySelector("#gpw") && !st.session["gate.hub"]);
  p = await open(hubCfg, st, DOWN); ok("Hidelogic, no internet: the password is asked", !!p.w.document.querySelector("#gpw") && !st.session["gate.hub"]);
  st = { local: {}, session: { "gate.hub": JSON.stringify({ exp: Date.now() + 36e5 }) } };
  p = await open(hubCfg, st, DOWN); ok("Hidelogic, pass in this tab and internet drops: the app keeps working", p.ran && p.reloads() === 0);

  // passes that are not real, and Lock the app now
  for (const [name, v] of [["30 days ahead", { exp: Date.now() + 30 * 864e5 }], ["expired", { exp: Date.now() - 1 }], ["not JSON", "x{"]]) {
    st = { local: {}, session: { "gate.hub": typeof v === "string" ? v : JSON.stringify(v) } };
    p = await open(hubCfg, st, NOBODY); ok("Hidelogic, a pass " + name + " is not taken", p.gate);
  }
  st = { local: {}, session: { "gate.hub": JSON.stringify({ exp: Date.now() + 36e5 }) } };
  p = await open(hubCfg, st, SIGNED); p.w.__ssiLock();
  st.local = Object.assign({}, st.local); st.session = { "gate.nohub": p.w.sessionStorage.getItem("gate.nohub") || "" }; if (p.w.sessionStorage.getItem("gate.hub")) st.session["gate.hub"] = p.w.sessionStorage.getItem("gate.hub");
  ok("Hidelogic, Lock the app now: the pass is dropped", !st.session["gate.hub"] && st.session["gate.nohub"] === "1");
  p = await open(hubCfg, st, SIGNED);
  ok("Hidelogic, after Lock the app now: the password is asked in this tab", p.gate && !!p.w.document.querySelector("#gpw") && p.calls.length === 0);
  await typePw(p, "brown-hide-2026");
  ok("Hidelogic, after Lock the app now: the password opens it and the pass works again", p.reloads() === 1 && !p.w.sessionStorage.getItem("gate.nohub"));

  // no password set at all: the app opens as before, nothing asked
  st = { local: {}, session: {} };
  p = await open({ hub: true }, st, SIGNED); ok("no password set: the app opens, nothing asked", p.ran && p.calls.length === 0);

  console.log(fails ? fails + " FAILED" : "all ok"); process.exit(fails ? 1 : 0);
})();
