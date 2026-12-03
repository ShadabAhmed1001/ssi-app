// App password lock. Runs before anything else on the page.
// While locked, the rest of index.html is never run: no data is opened, nothing syncs with OneDrive.
// The password itself is not stored anywhere. config.js holds only lockHash = SHA-256 of a PBKDF2 key
// made from the password, so the code on GitHub does not reveal it. A phone that unlocks keeps that key
// for 30 days in localStorage under "gate.v1" (not an "ssi-" key, so it never goes into backups).
// Changing the password (a new lockHash) locks every phone at once.
(function () {
  "use strict";
  var DAYS = 30, KEY = "gate.v1", FAILS = "gate.fails";
  var cfg = (window.SSI_CONFIG || {}), spec = String(cfg.lockHash || "");
  // the code for a new password is made on the phone (Help and About › App password); the password never leaves it
  window.__ssiLockMake = function (pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), it = 600000;
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"])
      .then(function (k) { return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: it }, k, 256); })
      .then(function (bits) { return crypto.subtle.digest("SHA-256", bits); })
      .then(function (h) { return "pbkdf2$" + it + "$" + b64(salt.buffer) + "$" + b64(h); });
  };
  window.__ssiLockOn = false;
  var parts = spec.split("$"); // pbkdf2$iterations$saltBase64$sha256OfKeyBase64
  if (parts.length !== 4 || parts[0] !== "pbkdf2") { window.__ssiLock = null; return; } // no password set: app opens as before
  window.__ssiLockOn = true;

  var iters = +parts[1], salt = parts[2], want = parts[3];
  function b64(buf) { var s = "", a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(t) { var s = atob(t), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function sha(buf) { return crypto.subtle.digest("SHA-256", buf).then(b64); }
  function read(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function write(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function derive(pw) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"])
      .then(function (k) { return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(salt), iterations: iters }, k, 256); });
  }

  window.__ssiLock = function () { write(KEY, null); location.reload(); }; // "Lock the app now"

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
  if (good) return; // unlocked: the page loads normally

  // Locked: stop the rest of the page from running.
  document.write('<plaintext style="display:none">');
  function release() { location.reload(); }

  if (s) write(KEY, null); // expired or from an old password
  show();

  function show() {
    function go() {
      var pt = document.querySelector("plaintext"); if (pt) pt.remove();
      var css = document.createElement("style");
      css.textContent = "html,body{margin:0;height:100%;background:#2b1a10;color:#fbf3ea;font:16px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
        ".gate{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}" +
        ".gate form{width:100%;max-width:340px;background:#3a2416;border:1px solid #5a3a24;border-radius:14px;padding:22px}" +
        ".gate h1{font-size:19px;margin:0 0 4px}.gate p{margin:0 0 16px;color:#d9c3ae;font-size:14px}" +
        ".gate input{width:100%;box-sizing:border-box;font-size:17px;padding:12px;border-radius:10px;border:1px solid #6b4a32;background:#2b1a10;color:inherit}" +
        ".gate label{display:flex;gap:8px;align-items:center;margin:10px 0 14px;font-size:14px;color:#d9c3ae}.gate label input{width:auto}" +
        ".gate button{width:100%;font-size:17px;padding:12px;border:0;border-radius:10px;background:#a0582a;color:#fff;font-weight:600}" +
        ".gate button:disabled{opacity:.6}.gate .msg{min-height:20px;margin-top:12px;font-size:14px;color:#f5b041}";
      document.head.appendChild(css);
      document.title = "SSI Production · locked";
      var box = document.createElement("div");
      box.className = "gate";
      box.innerHTML = '<form autocomplete="on"><h1>SSI Production</h1><p>Enter the app password. This phone then stays open for ' + DAYS + ' days.</p>' +
        '<input type="text" name="username" value="SSI Production" autocomplete="username" hidden>' +
        '<input id="gpw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" required>' +
        '<label><input id="gshow" type="checkbox"> Show password</label>' +
        '<button id="gbtn" type="submit">Open the app</button><div class="msg" id="gmsg" role="alert"></div></form>';
      document.body.innerHTML = ""; document.body.appendChild(box);
      var pw = box.querySelector("#gpw"), btn = box.querySelector("#gbtn"), msg = box.querySelector("#gmsg");
      box.querySelector("#gshow").onchange = function (e) { pw.type = e.target.checked ? "text" : "password"; };
      pw.focus();
      function waitLeft() { var f = read(FAILS); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0; }
      box.querySelector("form").onsubmit = function (e) {
        e.preventDefault();
        var w = waitLeft(); if (w) { msg.textContent = "Too many wrong tries. Wait " + w + " s."; return; }
        btn.disabled = true; msg.textContent = "Checking…";
        derive(pw.value).then(function (bits) {
          return sha(bits).then(function (h) {
            if (h === want) {
              write(FAILS, null);
              write(KEY, { k: b64(bits), h: want, exp: Date.now() + DAYS * 864e5, at: Date.now() });
              msg.textContent = "Opening…"; release(); return;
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
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  }
})();
