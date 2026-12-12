// App password lock. Runs before anything else on the page.
// While locked, the rest of index.html is never run: no data is opened, nothing syncs with OneDrive.
// The password itself is not stored anywhere. config.js holds only lockHash = SHA-256 of a PBKDF2 key
// made from the password, so the code on GitHub does not reveal it. A phone that unlocks keeps that key
// for 30 days in localStorage under "gate.v1" (not an "ssi-" key, so it never goes into backups).
// Changing the password (a new lockHash) locks every phone at once.
//
// Forgot password (v271, 11-Dec-2026): the lock screen has "Forgot password?". The owner signs in with the owner's
// Microsoft account (Microsoft always asks for its password, prompt "login"); Microsoft Graph says which account that is,
// and only the account whose e-mail matches config.js ownerKey (SHA-256 of "ssi-owner:" + e-mail, so the e-mail is not
// in the code) may set a new password. The new code goes to OneDrive (<entries folder>/app/app-password.json); every phone
// takes it at its next sync and asks for the new password once. Whichever is newer wins: config.js lockHash (dated by
// lockSet) or the code from OneDrive (kept on the phone under "gate.pw"). Anyone who knows the owner's Microsoft password
// can already open all the data in OneDrive, so this weakens nothing. The sign-in here uses its own copy of the Microsoft
// sign-in (kept in sessionStorage and wiped after), so it never changes which account the app itself syncs with.
//
// Hidelogic (12-Dec-2026): when the app is opened from the Hidelogic address (config.js there sets hub: true), a person
// already signed in to Hidelogic goes straight in, without the app password. The server says who is signed in (/api/?a=me).
// The pass is kept only in this tab (sessionStorage "gate.hub", up to 12 hours) and the server is asked again at every
// opening: once they sign out of Hidelogic or are switched off, the tab locks. "Lock the app now" asks for the password
// in this tab again. On GitHub hub is not set and none of this runs: the password works exactly as before.
(function () {
  "use strict";
  var DAYS = 30, KEY = "gate.v1", FAILS = "gate.fails", PW = "gate.pw", REC = "gate.rec";
  var cfg = (window.SSI_CONFIG || {});
  var HUB = !!cfg.hub, HUBK = "gate.hub", NOHUB = "gate.nohub", HUBH = 12;
  var SPEC = /^pbkdf2\$\d+\$[A-Za-z0-9+\/=]+\$[A-Za-z0-9+\/=]+$/;
  function b64(buf) { var s = "", a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(t) { var s = atob(t), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function sha(buf) { return crypto.subtle.digest("SHA-256", buf).then(b64); }
  function read(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function write(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function makeKey(pw, saltBytes, it) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"])
      .then(function (k) { return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: it }, k, 256); });
  }
  // the code for a new password is made on the phone (Help and About › App password); the password never leaves it
  window.__ssiLockMake = function (pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), it = 600000;
    return makeKey(pw, salt, it).then(function (bits) { return crypto.subtle.digest("SHA-256", bits); })
      .then(function (h) { return "pbkdf2$" + it + "$" + b64(salt.buffer) + "$" + b64(h); });
  };
  // the password in force: config.js's, or a newer one the owner set (from OneDrive or this phone's own reset)
  function active() {
    var base = { h: String(cfg.lockHash || ""), at: Date.parse(cfg.lockSet || "") || 0 }, st = read(PW);
    if (st && SPEC.test(String(st.h || "")) && +st.at > base.at) return { h: st.h, at: +st.at };
    return base;
  }
  // onedrive.js hands over app-password.json at each sync; true when this phone now uses a new password
  window.__ssiLockAdopt = function (spec, setAt) {
    var at = Date.parse(setAt || "") || 0, cur = active();
    if (!SPEC.test(String(spec || "")) || !at || at > Date.now() + 864e5 || at <= cur.at || spec === cur.h) return false;
    write(PW, { h: spec, at: at }); return true;
  };
  window.__ssiLockOn = false;
  var cur = active(), spec = cur.h;
  var parts = spec.split("$"); // pbkdf2$iterations$saltBase64$sha256OfKeyBase64
  if (parts.length !== 4 || parts[0] !== "pbkdf2") { window.__ssiLock = null; return; } // no password set: app opens as before
  window.__ssiLockOn = true;

  var iters = +parts[1], salt = parts[2], want = parts[3];
  function derive(pw) { return makeKey(pw, unb64(salt), iters); }

  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) {} }
  window.__ssiLock = function () { write(KEY, null); if (HUB) { ssSet(HUBK, null); ssSet(NOHUB, "1"); } location.reload(); }; // "Lock the app now"

  // Hidelogic: is this person signed in there? true or false only when the server answered; a failure (no internet,
  // server down, too slow) rejects, and the password is asked as before.
  function hubSignedIn(ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, ms) : 0;
    return fetch("/api/?a=me", { credentials: "same-origin", cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(t); if (!r.ok) throw new Error("hub " + r.status); return r.json(); })
      .then(function (j) { return !!(j && j.user && j.user.status === "active" && j.perms); });
  }
  function hubPass() {
    if (!HUB || ssGet(NOHUB)) return false;
    var p = null; try { p = JSON.parse(ssGet(HUBK) || "null"); } catch (e) {}
    var now = Date.now();
    return !!(p && +p.exp > now && +p.exp <= now + HUBH * 36e5 + 6e4);
  }

  // Small built-in SHA-256, so a saved session is checked before the page goes on (no reload needed).
  function sha256sync(bytes) {
    var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var n = bytes.length, len = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(len), w = new Array(64), i, j;
    m.set(bytes); m[n] = 0x80; var bits = n * 8; m[len - 1] = bits & 255; m[len - 2] = (bits >>> 8) & 255; m[len - 3] = (bits >>> 16) & 255; m[len - 4] = (bits >>> 24) & 255;
    function r(x, c) { return (x >>> c) | (x << (32 - c)); }
    for (i = 0; i < len; i += 64) {
      for (j = 0; j < 16; j++) w[j] = (m[i + 4 * j] << 24) | (m[i + 4 * j + 1] << 16) | (m[i + 4 * j + 2] << 8) | m[i + 4 * j + 3];
      for (j = 16; j < 64; j++) { var s0 = r(w[j - 15], 7) ^ r(w[j - 15], 18) ^ (w[j - 15] >>> 3), s1 = r(w[j - 2], 17) ^ r(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0; }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (j = 0; j < 64; j++) {
        var t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = new Uint8Array(32); for (i = 0; i < 8; i++) { out[4 * i] = H[i] >>> 24; out[4 * i + 1] = (H[i] >>> 16) & 255; out[4 * i + 2] = (H[i] >>> 8) & 255; out[4 * i + 3] = H[i] & 255; }
    return b64(out.buffer);
  }

  var s = read(KEY), now = Date.now();
  var good = false;
  try { good = !!(s && s.k && s.exp > now && s.exp <= now + DAYS * 864e5 + 6e4 && sha256sync(unb64(s.k)) === want); } catch (e) {}
  if (good) { try { sessionStorage.removeItem(REC); } catch (e) {} return; } // unlocked: the page loads normally
  if (hubPass()) {   // signed in to Hidelogic in this tab: the page loads; the server is asked again in the background
    hubSignedIn(8000).then(function (ok) { if (!ok) { ssSet(HUBK, null); location.reload(); } }, function () { /* offline: keep going */ });
    return;
  }

  // Locked: stop the rest of the page from running.
  document.write('<plaintext style="display:none">');
  var changed = !!(s && s.h && s.h !== want); // this phone was open with an older password
  if (s) write(KEY, null); // expired or from an old password

  // ---------- the owner's Microsoft sign-in (Forgot password?) ----------
  var canReset = !!(cfg.clientId && cfg.ownerKey);
  var G = "https://graph.microsoft.com/v1.0";
  function msalLoad() {
    return new Promise(function (ok, bad) {
      if (window.msal) return ok();
      var sc = document.createElement("script"); sc.src = "msal-browser.min.js"; sc.onload = function () { ok(); }; sc.onerror = function () { bad(new Error("load")); };
      document.head.appendChild(sc);
    });
  }
  function pca() {
    var p = new window.msal.PublicClientApplication({
      auth: { clientId: cfg.clientId, authority: cfg.authority || "https://login.microsoftonline.com/common", redirectUri: location.origin + location.pathname },
      cache: { cacheLocation: "sessionStorage" }, // never the app's own sign-in (localStorage)
    });
    return p.initialize().then(function () { return p; });
  }
  function msalWipe() {
    try { for (var i = sessionStorage.length - 1; i >= 0; i--) { var k = sessionStorage.key(i); if (k && (k.indexOf("msal") >= 0 || k.indexOf(cfg.clientId) >= 0 || /login\.(windows|microsoftonline)/.test(k))) sessionStorage.removeItem(k); } } catch (e) {}
    try { sessionStorage.removeItem(REC); } catch (e) {}
  }
  function ownerKeys() { return [].concat(cfg.ownerKey || []).map(String); }
  function isOwner(me) {
    var mails = [me.userPrincipalName, me.mail].concat(me.otherMails || []).filter(Boolean).map(function (m) { return String(m).trim().toLowerCase(); });
    return Promise.all(mails.map(function (m) { return sha(new TextEncoder().encode("ssi-owner:" + m)); }))
      .then(function (hs) { var ks = ownerKeys(); return hs.some(function (h) { return ks.indexOf(h) >= 0; }); });
  }
  function entriesFolder() {
    var o = null; try { o = JSON.parse(localStorage.getItem("ssi-od-settings") || "null"); } catch (e) {}
    return String((o && o.entriesFolder) || cfg.entriesFolder || "SSI/PRODUCTION/Phone entries").replace(/^\/+|\/+$/g, "");
  }
  function pwFileUrl() { return G + "/me/drive/root:/" + (entriesFolder() + "/app/app-password.json").split("/").map(encodeURIComponent).join("/") + ":/content"; }
  var recTok = null; // the owner's Microsoft token, only in memory while the new password is typed

  show();

  function show() {
    function go() {
      var pt = document.querySelector("plaintext"); if (pt) pt.remove();
      var css = document.createElement("style");
      css.textContent = "html,body{margin:0;height:100%;background:#2b1a10;color:#fbf3ea;font:16px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
        ".gate{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}" +
        ".gate form{width:100%;max-width:340px;background:#3a2416;border:1px solid #5a3a24;border-radius:14px;padding:22px}" +
        ".gate h1{font-size:19px;margin:0 0 4px}.gate p{margin:0 0 16px;color:#d9c3ae;font-size:14px}" +
        ".gate input{width:100%;box-sizing:border-box;font-size:17px;padding:12px;border-radius:10px;border:1px solid #6b4a32;background:#2b1a10;color:inherit;margin-bottom:10px}" +
        ".gate label{display:flex;gap:8px;align-items:center;margin:0 0 14px;font-size:14px;color:#d9c3ae}.gate label input{width:auto;margin:0}" +
        ".gate button{width:100%;font-size:17px;padding:12px;border:0;border-radius:10px;background:#a0582a;color:#fff;font-weight:600}" +
        ".gate button.link{background:none;color:#f0c9a5;font-weight:400;font-size:15px;margin-top:12px;text-decoration:underline;padding:8px}" +
        ".gate button:disabled{opacity:.6}.gate .msg{min-height:20px;margin-top:12px;font-size:14px;color:#f5b041}";
      document.head.appendChild(css);
      document.title = "SSI Production · locked";
      var box = document.createElement("div");
      box.className = "gate";
      document.body.innerHTML = ""; document.body.appendChild(box);
      if (sessionStorage.getItem(REC)) recBack(box);
      else if (HUB && !ssGet(NOHUB)) hubCheck(box);
      else lockForm(box);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  }

  // Hidelogic: ask the server first; signed in there means straight in (a reload, so the page starts from the top)
  function hubCheck(box) {
    box.innerHTML = '<form><h1>SSI Production</h1><p>Checking your Hidelogic sign-in…</p></form>';
    hubSignedIn(6000).then(function (ok) {
      if (!ok) return lockForm(box);
      ssSet(HUBK, JSON.stringify({ exp: Date.now() + HUBH * 36e5 }));
      box.querySelector("p").textContent = "Signed in to Hidelogic. Opening…"; location.reload();
    }, function () { lockForm(box); });
  }

  function lockForm(box, note) {
    box.innerHTML = '<form autocomplete="on"><h1>SSI Production</h1><p>' + (note || (changed ? "The app password was changed. Enter the new password." : "Enter the app password.")) + ' This phone then stays open for ' + DAYS + ' days.</p>' +
      '<input type="text" name="username" value="SSI Production" autocomplete="username" hidden>' +
      '<input id="gpw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" required>' +
      '<label><input id="gshow" type="checkbox"> Show password</label>' +
      '<button id="gbtn" type="submit">Open the app</button><div class="msg" id="gmsg" role="alert"></div>' +
      (canReset ? '<button class="link" type="button" id="gforgot">Forgot password?</button>' : '') +
      (HUB ? '<p style="margin:12px 0 0;text-align:center"><a href="/" style="color:#f0c9a5">Sign in to Hidelogic instead</a></p>' : '') + '</form>';
    var pw = box.querySelector("#gpw"), btn = box.querySelector("#gbtn"), msg = box.querySelector("#gmsg");
    box.querySelector("#gshow").onchange = function (e) { pw.type = e.target.checked ? "text" : "password"; };
    if (canReset) box.querySelector("#gforgot").onclick = function () { forgotForm(box); };
    pw.focus();
    function waitLeft() { var f = read(FAILS); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0; }
    box.querySelector("form").onsubmit = function (e) {
      e.preventDefault();
      var w = waitLeft(); if (w) { msg.textContent = "Too many wrong tries. Wait " + w + " s."; return; }
      btn.disabled = true; msg.textContent = "Checking…";
      derive(pw.value).then(function (bits) {
        return sha(bits).then(function (h) {
          if (h === want) {
            write(FAILS, null); ssSet(NOHUB, null);
            write(KEY, { k: b64(bits), h: want, exp: Date.now() + DAYS * 864e5, at: Date.now() });
            msg.textContent = "Opening…"; location.reload(); return;
          }
          var f = read(FAILS) || { n: 0 }; f.n++;
          if (f.n >= 5) f.until = Date.now() + Math.min(3600, 30 * Math.pow(2, f.n - 5)) * 1000; // 30 s, 60 s, 2 min … up to 1 h
          write(FAILS, f);
          pw.value = ""; pw.focus(); btn.disabled = false;
          msg.textContent = "Wrong password." + (f.until ? " Wait " + waitLeft() + " s before the next try." : "");
        });
      }).catch(function () { btn.disabled = false; msg.textContent = "This browser cannot check the password. Use Chrome."; });
    };
  }

  function forgotForm(box, note) {
    box.innerHTML = '<form><h1>Forgot the password?</h1><p>' + (note || "Only the owner can set a new password. Sign in with the owner's Microsoft account, the one that has the company's OneDrive. Microsoft will ask for its password.") + '</p>' +
      '<button id="gms" type="submit">Sign in with Microsoft</button><div class="msg" id="gmsg" role="alert"></div>' +
      '<button class="link" type="button" id="gback">Back</button></form>';
    var btn = box.querySelector("#gms"), msg = box.querySelector("#gmsg");
    box.querySelector("#gback").onclick = function () { lockForm(box); };
    box.querySelector("form").onsubmit = function (e) {
      e.preventDefault();
      if (!navigator.onLine) { msg.textContent = "No internet. Connect and try again."; return; }
      btn.disabled = true; msg.textContent = "Opening Microsoft sign-in…";
      try { sessionStorage.setItem(REC, String(Date.now())); } catch (x) {}
      msalLoad().then(pca).then(function (p) { return p.loginRedirect({ scopes: ["User.Read", "Files.ReadWrite"], prompt: "login" }); })
        .catch(function () { msalWipe(); btn.disabled = false; msg.textContent = "Microsoft sign-in did not open. Check the internet and try again."; });
    };
  }

  // back from Microsoft: who signed in?
  function recBack(box) {
    box.innerHTML = '<form><h1>Forgot the password?</h1><p>Checking the Microsoft sign-in…</p></form>';
    var started = +sessionStorage.getItem(REC) || 0;
    msalLoad().then(pca).then(function (p) { return p.handleRedirectPromise(); }).then(function (res) {
      if (!res || !res.accessToken) { msalWipe(); return forgotForm(box, Date.now() - started > 30 * 6e4 ? null : "The Microsoft sign-in was not finished. Try again."); }
      var c = res.idTokenClaims || {};
      if (c.auth_time && (Date.now() / 1000 - c.auth_time) > 30 * 60) { msalWipe(); return forgotForm(box, "Microsoft did not ask for the password. Try again."); }
      return fetch(G + "/me", { headers: { Authorization: "Bearer " + res.accessToken } })
        .then(function (r) { if (!r.ok) throw new Error("graph " + r.status); return r.json(); })
        .then(function (me) {
          // Microsoft Graph says who signed in; only if it gives no e-mail at all, the sign-in's own e-mail is used
          if (!me.userPrincipalName && !me.mail && !(me.otherMails || []).length) me = { mail: c.email || c.preferred_username || (res.account && res.account.username) || "" };
          return isOwner(me).then(function (ok) {
            msalWipe();
            if (!ok) return notOwner(box);
            recTok = res.accessToken; newPwForm(box);
          });
        });
    }).catch(function () { msalWipe(); forgotForm(box, "Could not check the Microsoft sign-in. Check the internet and try again."); });
  }

  function notOwner(box) {
    box.innerHTML = '<form><h1>Not the owner\'s account</h1><p>Only the owner can set a new app password. Ask the owner, or sign in with the owner\'s Microsoft account.</p>' +
      '<button id="gagain" type="button">Try another account</button><button class="link" type="button" id="gback">Back</button></form>';
    box.querySelector("#gagain").onclick = function () { forgotForm(box); };
    box.querySelector("#gback").onclick = function () { lockForm(box); };
  }

  function newPwForm(box) {
    box.innerHTML = '<form autocomplete="off"><h1>Set a new app password</h1><p>Use at least 10 letters and numbers. Every phone will ask for the new password once.</p>' +
      '<input type="text" name="username" value="SSI Production" autocomplete="username" hidden>' +
      '<input id="gn1" type="password" autocomplete="new-password" placeholder="New password" aria-label="New password">' +
      '<input id="gn2" type="password" autocomplete="new-password" placeholder="Type it again" aria-label="Type it again">' +
      '<label><input id="gshow" type="checkbox"> Show password</label>' +
      '<button id="gsave" type="submit">Save and open the app</button><div class="msg" id="gmsg" role="alert"></div></form>';
    var a = box.querySelector("#gn1"), b = box.querySelector("#gn2"), btn = box.querySelector("#gsave"), msg = box.querySelector("#gmsg");
    box.querySelector("#gshow").onchange = function (e) { a.type = b.type = e.target.checked ? "text" : "password"; };
    a.focus();
    box.querySelector("form").onsubmit = function (e) {
      e.preventDefault();
      var p = a.value;
      if (p.length < 10 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) { msg.textContent = "Use at least 10 characters with letters and numbers."; return; }
      if (p !== b.value) { msg.textContent = "The two passwords are not the same."; return; }
      btn.disabled = true; msg.textContent = "Saving…";
      var sl = crypto.getRandomValues(new Uint8Array(16)), it = 600000, at = Date.now();
      makeKey(p, sl, it).then(function (bits) {
        return sha(bits).then(function (h) {
          var code = "pbkdf2$" + it + "$" + b64(sl.buffer) + "$" + h;
          var body = JSON.stringify({ lockHash: code, setAt: new Date(at).toISOString(), note: "App password code set by the owner from the lock screen. The password itself is not here." });
          return fetch(pwFileUrl(), { method: "PUT", headers: { Authorization: "Bearer " + recTok, "Content-Type": "application/json" }, body: body })
            .then(function (r) {
              if (!r.ok) throw new Error("onedrive " + r.status);
              recTok = null;
              write(PW, { h: code, at: at }); write(FAILS, null);
              write(KEY, { k: b64(bits), h: h, exp: Date.now() + DAYS * 864e5, at: Date.now() });
              msg.textContent = "Saved. Opening…"; location.reload();
            });
        });
      }).catch(function () { btn.disabled = false; msg.textContent = "Could not save to OneDrive. Check the internet and try again."; });
    };
  }
})();
