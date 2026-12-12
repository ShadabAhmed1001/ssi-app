// SSI Production, standalone build.
// Replaces the Claude page runtime (window.claude) with:
//  - a store kept on this phone (IndexedDB), so the app works without internet
//  - OneDrive sync: each phone entry is its own small file in "<entries folder>/app/entries",
//    all pending entries are also written as phone-entries-<phone>.csv for Excel's Import from phone,
//    and the Excel workbook + database are read from OneDrive to refresh the app's data.
(function () {
  window.SSI_STANDALONE = true;
  const CFG0 = window.SSI_CONFIG || {};
  const LSK = "ssi-od-settings";
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const cfg = () => Object.assign({}, CFG0, lsGet(LSK, {}));
  const SYNCED = ["entries", "audits", "people", "invoices", "invset", "quotes", "payments", "runs"];

  // ---------- local store ----------
  const DBN = "ssi-standalone", ST = "docs", META = "meta";
  // Android Chrome can drop the phone's database connection while the app sits in the background ("connection lost",
  // "the database connection is closing"); a save then failed with "Not saved. Check the connection". Now it opens again and retries (3-Dec-2026).
  const openDb = () => new Promise((ok, bad) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(ST); r.result.createObjectStore(META); };
    r.onsuccess = () => { const d = r.result; d.onclose = () => { idb = openDb(); }; d.onversionchange = () => { try { d.close(); } catch (e) { /* closed */ } idb = openDb(); }; ok(d); };
    r.onerror = () => bad(r.error);
  });
  let idb = openDb();
  const C = {}, subs = {};
  let meta = {};
  const ready = idb.then((d) => Promise.all([
    new Promise((ok) => { const t = d.transaction(ST).objectStore(ST).openCursor(); t.onsuccess = () => { const cur = t.result; if (!cur) return ok(); const [c, id] = String(cur.key).split("\u0001"); (C[c] = C[c] || {})[id] = cur.value; cur.continue(); }; t.onerror = () => ok(); }),
    new Promise((ok) => { const t = d.transaction(META).objectStore(META).openCursor(); t.onsuccess = () => { const cur = t.result; if (!cur) return ok(); meta[cur.key] = cur.value; cur.continue(); }; t.onerror = () => ok(); }),
  ]));
  const put1 = (store, k, v) => idb.then((d) => new Promise((ok, bad) => { const tx = d.transaction(store, "readwrite"), s = tx.objectStore(store); v === undefined ? s.delete(k) : s.put(v, k); tx.oncomplete = ok; tx.onerror = () => bad(tx.error); tx.onabort = () => bad(tx.error || new Error("saving on the phone was stopped")); }));
  const put = (store, k, v) => put1(store, k, v).catch((e) => { if (e && /quota/i.test(e.name + " " + e.message)) throw e; idb = openDb(); return put1(store, k, v); });
  const setMeta = (k, v) => { if (v === undefined) delete meta[k]; else meta[k] = v; return put(META, k, v); };
  const col = (c) => (C[c] = C[c] || {});
  const snap = (c) => ({ docs: Object.keys(col(c)).map((id) => ({ id, data: () => col(c)[id] })), metadata: { fromCache: false } });
  const fire = (c) => setTimeout(() => (subs[c] || []).forEach((f) => { try { f(snap(c)); } catch (e) { console.error(e); } }), 0);
  let n = 0;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + (n++).toString(36);
  const dirty = () => meta.dirty || {};
  // ---------- Hidelogic (v269, 11-Dec-2026) ----------
  // When this app is served by the Hidelogic server (config.js there sets hub: true), the owner's copy is also sent to the server
  // ("mirror": OneDrive stays the master for the trial; every record and the records base are copied, so the server can be checked
  // against OneDrive before anyone moves). On GitHub Pages hub is not set and none of this runs.
  const HUB = !!CFG0.hub;
  let hubUser = null, hubErr = "";
  const hubApi = (a) => "/api/?a=" + a;
  async function hubMe() {
    const r = await fetch(hubApi("me"), { credentials: "same-origin", cache: "no-store" }); const j = await r.json().catch(() => ({}));
    hubUser = j && j.user && j.user.status === "active" ? j : null;
    if (r.ok) { tkFrom(j); smFrom(j); }
    return j;
  }
  // ---------- each person's ticks (v272, 12-Dec-2026) ----------
  // Only on the Hidelogic server, for a signed-in person who is not the owner, and only when the owner has switched on "The production
  // app follows each person's choices" (Hidelogic setting app_follows_ticks; off until then). Otherwise there are no ticks and nothing
  // below changes anything: on GitHub Pages HUB is false and this never runs. The ticks only tidy the screens and refuse saves the
  // person may not make; the Hidelogic server checks every record it is sent either way.
  // Kept on the phone (hl-ticks) so the app opens the same way without internet; a new answer from the server replaces it, and
  // signing out of Hidelogic keeps it (only the server saying "owner", "not followed" or other ticks changes it).
  const TK_LS = "hl-ticks";
  // which section each kind of phone entry belongs to (the same list as the server's lib/sync.php ENTRY_SECTION)
  const TK_ENTRY = {
    stage: "lots", stage_add: "lots", new_lot: "lots", lot_move: "lots", page_new: "lots", route_set: "lots", archive: "lots", lot_delete: "lots", part_ahead: "lots",
    lot_balance: "lots", lot_return: "lots", lot_edit: "lots", no_finish: "lots", rework: "lots", rework_use: "lots", rework_done: "lots", rework_merge: "lots", rework_void: "lots",
    delivery: "dispatch", delivery_void: "dispatch", return_sale: "dispatch",
    recipe: "recipes", recipe_delete: "recipes", dye: "recipes", mach_add: "recipes", mach_edit: "recipes", mach_delete: "recipes",
    skins: "skins", skins_back: "skins",
    purchase: "purchases", purchase_close: "purchases", purchase_delete: "purchases", purchase_edit: "purchases", purchase_split: "purchases", purchase_merge: "purchases",
    purchase_decision: "purchases", pur_bill: "purchases", sup_party: "purchases", chem_purchase: "purchases",
    chem: "chemicals", chem_adjust: "chemicals", chem_readjust: "chemicals", chem_undo: "chemicals", chem_add: "chemicals", chem_edit: "chemicals", chem_rename: "chemicals",
    chem_delete: "chemicals", chem_void: "chemicals", chem_alias: "chemicals", chem_dye: "chemicals", audit: "chemicals", count: "chemicals",
    order: "orders", order_edit: "orders", order_close: "orders", order_short: "orders", po_link: "orders", po_share: "orders", po_unlink: "orders", po_item_delete: "orders", po_delete: "orders" };
  const TK_TALLY = { tally_delete: "delete" };
  const TK_COL = { invoices: "dispatch", invset: "dispatch", quotes: "dispatch", payments: "dispatch", audits: "chemicals", runs: "lots" };
  const TK_COLMONEY = { payments: "ledgers" };
  const TK_SEC = { home: "Home", orders: "Orders and POs", lots: "Lots and production", skins: "Skins stock", purchases: "Purchases and bills", chemicals: "Chemicals",
    recipes: "Recipes and processes", dispatch: "Dispatch and invoices", attendance: "Attendance", pay: "Wages and pay", reports: "Reports", checks: "Data checks", settings: "Settings", users: "Users and access" };
  const TK_WORD = { view: "see", add: "add", edit: "change", delete: "delete" };
  let tkP = null;
  try { if (HUB) { const c = JSON.parse(localStorage.getItem(TK_LS) || "null"); if (c && c.perms && c.perms.sections) tkP = c.perms; } } catch (e) { tkP = null; }
  function tkFrom(j) {
    const was = JSON.stringify(tkP);
    if (j && j.user && j.user.status === "active" && j.perms && j.settings) tkP = j.settings.app_follows_ticks === true && !j.user.owner && !j.perms.owner ? j.perms : null;
    // signed out, waiting or switched off (the server says nothing about the switch then): keep what this phone last knew
    try { if (tkP) localStorage.setItem(TK_LS, JSON.stringify({ perms: tkP, email: j && j.user ? j.user.email : "", at: new Date().toISOString() })); else localStorage.removeItem(TK_LS); } catch (e) { /* private mode */ }
    if (JSON.stringify(tkP) !== was) { tkPublish(); try { window.dispatchEvent(new Event("ssi-ticks")); } catch (e) { /* old browser */ } }
  }
  const tkCan = (sec, act) => !tkP || ((tkP.sections || {})[sec] || []).includes(act || "view");
  const tkAct = (type, exists, del) => del || /(_delete|_void|_undo)$/.test(type) ? "delete" : exists || /(_edit|_rename|_readjust|_close|_short|_unlink)$/.test(type) ? "edit" : "add";
  // why this person may not make this kind of entry (null: they may)
  function tkEntryWhy(type, exists, del) {
    if (!tkP) return null; type = String(type || "");
    if (TK_TALLY[type]) return (tkP.tally || []).includes(TK_TALLY[type]) ? null : "You may not do this in Tally. Ask the owner.";
    const sec = TK_ENTRY[type]; if (!sec) return "Only the owner can make this kind of entry.";
    const a = tkAct(type, exists, del); return tkCan(sec, a) ? null : "You may not " + TK_WORD[a] + " in " + TK_SEC[sec] + ". Ask the owner.";
  }
  // a save on this phone that the ticks don't allow (the same rules the server uses)
  function tkWriteWhy(c, id, v) {
    if (!tkP || !SYNCED.includes(c)) return null;
    const old = col(c)[id], del = v === undefined;
    if (del && !old) return null;
    if (c === "people") return id === me.id ? null : "Only your own name can be changed.";
    if (c === "entries") {
      for (const d of [del ? null : v, old].filter(Boolean)) { const why = tkEntryWhy(d.type, !!old, del); if (why) return why; }
    } else {
      const sec = TK_COL[c]; if (!sec) return "Only the owner can change this.";
      if (TK_COLMONEY[c] && !(tkP.money || []).includes(TK_COLMONEY[c])) return "You may not change money records. Ask the owner.";
      const a = del ? "delete" : old ? "edit" : "add"; if (!tkCan(sec, a)) return "You may not " + TK_WORD[a] + " in " + TK_SEC[sec] + ". Ask the owner.";
    }
    if (old && tkP.own_only && old._by && old._by !== me.id) return "You can change only the entries you made.";
    return null;
  }
  function tkPublish() {
    window.__ssiTicks = tkP ? { on: true, perms: tkP, can: tkCan, money: (k) => (tkP.money || []).includes(k), tally: (k) => (tkP.tally || []).includes(k),
      ownOnly: !!tkP.own_only, entryWhy: tkEntryWhy, knows: (t) => !!(TK_ENTRY[t] || TK_TALLY[t]), sectionName: (s) => TK_SEC[s] || s } : null;
  }
  tkPublish();
  async function hubPost(a, body, raw) {
    const r = await fetch(hubApi(a), { method: "POST", credentials: "same-origin", headers: { "X-HL": "1", "Content-Type": raw ? "application/octet-stream" : "application/json" }, body: raw ? body : JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j && j.error) || "Hidelogic said " + r.status); return j;
  }
  const fnv = (t) => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + t.length.toString(36); };
  async function hubMirror(H) {
    if (!HUB) return;
    if (!hubUser) await hubMe(); if (!hubUser) { hubErr = "not signed in to Hidelogic"; return; }
    if (!hubUser.user.owner) { hubErr = ""; return; }   // only the owner's phone copies, for now
    // (12-Dec-2026) the records on this phone belong to one company: signed in to another one, nothing is copied there
    const fac = hubUser.factory && hubUser.factory.slug; if (meta.hubFactory && fac && meta.hubFactory !== fac) { hubErr = "this phone holds " + meta.hubFactory + "'s records; nothing copied to " + fac; return; }
    if (fac && !meta.hubFactory) await setMeta("hubFactory", fac);
    // (12-Dec-2026) every record copied once more: the server used to store an empty {} as [], and the next copy puts it right there
    if (meta.hubFmt !== 2) { await setMeta("hubSent", {}); }
    const sent = Object.assign({}, meta.hubSent || {}), todo = [], gone = [];
    for (const cn of SYNCED) for (const [id, v] of Object.entries(col(cn))) { const k = cn + "/" + id, h = fnv(JSON.stringify(v)); if (sent[k] !== h) todo.push({ col: cn, id, data: v, k, h }); }
    for (const k of Object.keys(sent)) { const [cn, id] = [k.slice(0, k.indexOf("/")), k.slice(k.indexOf("/") + 1)]; if (!(id in col(cn))) gone.push({ col: cn, id, deleted: true, k }); }
    // (12-Dec-2026) a phone whose stored records opened only in part would otherwise tell the server to delete everything it is missing:
    // many removals at once are held back and reported instead (OneDrive stays the master; the owner can look before anything goes)
    let warn = ""; const nSent = Object.keys(sent).length;
    if (gone.length > Math.max(20, nSent / 10)) { warn = gone.length + " records missing on this phone were not removed from Hidelogic (too many at once)"; note(warn, "hub"); gone.length = 0; }
    for (let i = 0; i < todo.length; i += 300) {
      const part = todo.slice(i, i + 300), r = await hubPost("import", { docs: part.map((x) => ({ col: x.col, id: x.id, data: x.data })) });
      const bad = new Set((r.skipped || []).map((x) => x.col + "/" + x.id));
      part.forEach((x) => { if (!bad.has(x.k)) sent[x.k] = x.h; }); await setMeta("hubSent", sent);
      if (bad.size) warn = bad.size + " record(s) could not be copied";
    }
    for (let i = 0; i < gone.length; i += 300) {
      const part = gone.slice(i, i + 300), r = await hubPost("push", { docs: part.map((x) => ({ col: x.col, id: x.id, deleted: true })) });
      (r.results || []).forEach((x, j) => { if (x.ok) delete sent[part[j].k]; }); await setMeta("hubSent", sent);
    }
    // the records base (app mode): sent once per base, so the server's copy starts from the same data as the phones
    if (H && recIsOn() && meta.baseName && meta.hubBase !== meta.baseName && H.baseBytes && H.baseBytes()) {
      await hubPost("base_put", H.baseBytes(), true); await setMeta("hubBase", meta.baseName);
    }
    await setMeta("hubAt", new Date().toISOString()); await setMeta("hubN", Object.keys(sent).length); hubErr = warn; if (meta.hubFmt !== 2) await setMeta("hubFmt", 2);
  }
  // ---------- records kept on the Hidelogic server (12-Dec-2026) ----------
  // Only when this app is opened from the Hidelogic server (HUB) and the owner has switched on "Keep the production app's records on this
  // server" (Hidelogic setting records_on_server; off until then). Then every change is sent straight to the server and other people's
  // changes come from it; OneDrive no longer holds the records (a phone still signed in to OneDrive keeps reading Tally's files from it).
  // Without internet everything is saved on this phone as before and sent when the internet is back: each record has its own id made on
  // the phone, so a resend never makes a duplicate. The server keeps every version, so the owner can bring back a changed or deleted record.
  // Off, or on GitHub Pages: nothing below runs and the app works with OneDrive exactly as before.
  const SM_LS = "hl-records";
  let smOn = false, smWho = null, smAsked = 0;   // smWho: the Hidelogic person this phone last knew {id, name, factory}
  try { if (HUB) { const c = JSON.parse(localStorage.getItem(SM_LS) || "null"); smOn = !!(c && c.on); smWho = c && c.who ? c.who : null; } } catch (e) { smOn = false; }
  function smFrom(j) {
    // only an answer that names the person and their settings changes anything; signed out or offline: this phone keeps what it last knew
    if (!(j && j.user && j.user.status === "active" && j.settings && j.factory)) return;
    const was = smOn; smOn = j.settings.records_on_server === true;
    smWho = { id: j.user.id, name: j.user.name || j.user.email || "", factory: j.factory.slug };
    try { localStorage.setItem(SM_LS, JSON.stringify({ on: smOn, who: smWho, at: new Date().toISOString() })); } catch (e) { /* private mode */ }
    smIdentity();
    if (was !== smOn) setTimeout(() => kick(300), 0);
  }
  // with the records on the server, entries are signed with the Hidelogic person (hl_<id>), whatever OneDrive account the phone has
  function smIdentity() { if (smOn && smWho) { me.id = "hl_" + smWho.id; me.name = smWho.name || me.name; } }
  const hubGet = async (a) => { const r = await fetch(hubApi(a), { credentials: "same-origin", cache: "no-store" }); const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error((j && j.error) || "Hidelogic said " + r.status); e.status = r.status; throw e; } return j; };
  const splitK = (k) => [k.slice(0, k.indexOf("/")), k.slice(k.indexOf("/") + 1)];
  // 1. this phone's changes go to the server; each one gets its own answer
  async function smPush() {
    const revs = Object.assign({}, meta.hubRevs || {}), refused = [], quiet = Object.assign({}, meta.hubQuiet || {});
    for (let pass = 0; pass < 3; pass++) {
      const keys = Object.keys(dirty()); if (!keys.length) break;
      let again = false;
      for (let i = 0; i < keys.length; i += 200) {
        const part = keys.slice(i, i + 200), sentAs = {};
        const docs = part.map((k) => { const [cn, id] = splitK(k), v = col(cn)[id], d = { col: cn, id }; sentAs[k] = JSON.stringify(v);
          if (v === undefined) d.deleted = true; else d.data = v; if (Number.isInteger(revs[k])) d.base = revs[k]; return d; });
        const r = await hubPost("push", { docs }), res = r.results || [], done = [];
        for (let j = 0; j < part.length; j++) {
          const k = part[j], x = res[j] || {}, [cn, id] = splitK(k), cur = col(cn)[id];
          if (x.ok) { revs[k] = x.rev; if (JSON.stringify(cur) === sentAs[k]) done.push(k); }   // changed again while it was being sent: it stays waiting
          else if (x.conflict && x.join && x.data && cur) {   // shared invoice settings: joined here, sent again at once
            const v = joinShared(x.data, cur); col(cn)[id] = v; await put(ST, cn + "\u0001" + id, v); revs[k] = x.rev; again = true; fire(cn);
          } else if (x.conflict) {   // another phone's newer copy (or its delete) wins; this phone's copy is kept on the server and here
            revs[k] = x.rev; if (cur !== undefined) lostCopy(cn, id, cur, x.data || null);
            if (JSON.stringify(cur) === sentAs[k]) { await write(cn, id, x.data === null ? undefined : x.data, true); done.push(k); }
          } else if (x.error) { refused.push({ k, col: cn, id, why: x.error, quiet: !!quiet[k] }); done.push(k); }
          delete quiet[k];
        }
        if (done.length) { const d = Object.assign({}, dirty()); done.forEach((k) => delete d[k]); await setMeta("dirty", d); }
        await setMeta("hubRevs", revs); await setMeta("hubQuiet", quiet);
      }
      if (!again) break;
    }
    // a change the server would not take (this person may not make it): the phone goes back to the server's copy, and says so
    if (refused.length) {
      const g = await hubPost("get", { docs: refused.map((x) => ({ col: x.col, id: x.id })) });
      for (const d of g.docs || []) { const k = d.col + "/" + d.id; if (dirty()[k]) continue; revs[k] = d.rev; await write(d.col, d.id, d.data === null ? undefined : d.data, true); }
      await setMeta("hubRevs", revs);
      // the first time on the server, the phone offers what the server didn't send it: a record this person may not see or change is
      // simply left out (it is on the server already, or not theirs to add); only their own new changes are told as "not allowed"
      const told = refused.filter((x) => !x.quiet);
      if (told.length) await setMeta("hubRefused", (meta.hubRefused || []).concat(told.map((x) => ({ k: x.k, why: x.why, at: new Date().toISOString() }))).slice(-20));
      told.forEach((x) => note("sync: the server did not take " + x.k, x.why));
    }
  }
  // 2. other people's changes since this phone last asked (all of them the first time, or when the owner changed this person's ticks)
  async function smPull() {
    const revs = Object.assign({}, meta.hubRevs || {}), first = !meta.hubPulled;
    let since = first ? 0 : (meta.hubRev || 0), full = since === 0, seen = new Set(), j = null, reset = false, up = [];
    for (let n = 0; n < 500; n++) {
      j = await hubGet("pull&since=" + since + "&ak=" + encodeURIComponent(meta.hubAk || ""));
      if (j.reset) { full = true; reset = true; seen = new Set(); }
      for (const d of j.docs || []) {
        const k = d.col + "/" + d.id; if (!SYNCED.includes(d.col)) continue; seen.add(k);
        if (dirty()[k]) continue;   // this phone's own change waits to go up; it keeps the version it was made on
        revs[k] = d.rev; const cur = col(d.col)[d.id];
        // the first time: a record this phone changed later than the server's copy (made before the switch) is sent up, not replaced;
        // so is one stamped at the same time that differs (12-Dec-2026: Excel or an older server copy, this phone's is the one OneDrive has)
        if (first && cur && d.data && String(cur._at || "") >= String(d.data._at || "") && JSON.stringify(cur) !== JSON.stringify(d.data)) { up.push(k); continue; }
        if (d.data === null) { if (cur !== undefined) await write(d.col, d.id, undefined, true); }
        else if (JSON.stringify(cur) !== JSON.stringify(d.data)) await write(d.col, d.id, d.data, true);
      }
      since = j.rev; if (!j.more) break;
    }
    if (full) {
      const missing = []; for (const cn of SYNCED) for (const id of Object.keys(col(cn))) { const k = cn + "/" + id; if (!seen.has(k) && !dirty()[k]) missing.push(k); }
      // the first time: records made on this phone before the switch that the server never had go up. After the owner changed what this
      // person may see: records they may no longer see leave the phone (the server still has them).
      if (first) up.push(...missing);
      else if (reset) for (const k of missing) { const [cn, id] = splitK(k); delete revs[k]; await write(cn, id, undefined, true); }
    }
    if (up.length) { const d = Object.assign({}, dirty()), qu = Object.assign({}, meta.hubQuiet || {}); up.forEach((k) => { d[k] = 1; qu[k] = 1; }); await setMeta("dirty", d); await setMeta("hubQuiet", qu); }
    await setMeta("hubRevs", revs); await setMeta("hubRev", since); await setMeta("hubAk", j ? j.ak : ""); await setMeta("hubPulled", true);
    if (j && j.base !== undefined) await setMeta("hubBaseInfo", j.base);
    return up.length;
  }
  // 3. the records base (app mode): the server's current one; the owner's phone makes the daily tidy-up and sends it
  async function smBase(H) {
    const b = meta.hubBaseInfo;
    if (b && b.name && (b.name !== meta.baseName || (H.baseBad && H.baseBad()))) {
      setStatus("Getting the records from Hidelogic…", "");
      const r = await fetch(hubApi("base_get"), { credentials: "same-origin", cache: "no-store" }); if (!r.ok) throw new Error("Hidelogic could not send the records file (" + r.status + ")");
      const by = new Uint8Array(await r.arrayBuffer()); if (H.bytesBad && H.bytesBad(by)) throw new Error("The records file on Hidelogic is empty or damaged");
      recLocal(true); await H.useBase(by); await tallyBack(H); await setMeta("baseName", b.name); await setMeta("hubBase", b.name); await setMeta("dataTag", undefined);
    } else if (!b && hubUser && hubUser.user.owner && recIsOn() && meta.baseName && H.baseBytes && H.baseBytes()) {
      // no records file on the server yet: the owner's phone sends the one it has (as the copying in the trial did)
      const r = await hubPost("base_put", H.baseBytes(), true); await setMeta("baseName", r.name); await setMeta("hubBase", r.name);
      await setMeta("hubBaseInfo", { name: r.name, sha256: r.sha256, at: "" });
    }
    // once a day: entries older than 3 days are closed into a new base so phones replay less (at least 50); only the owner's phone
    const at = b && b.at ? Date.parse(String(b.at).replace(" ", "T") + "+05:30") : NaN;
    if (b && hubUser && hubUser.user.owner && H.compact && recIsOn() && !(H.baseBad && H.baseBad()) && !isNaN(at) && Date.now() - at > 864e5 && Date.now() - Number(meta.smTidyTry || 0) > 36e5) {
      await setMeta("smTidyTry", Date.now());
      const t = H.compact(new Date(Date.now() - 3 * 864e5).toISOString(), 50);
      if (t) {
        try { const r = await hubPost("base_put&parent=" + encodeURIComponent(b.name), t.bytes, true);
          await setMeta("baseName", r.name); await setMeta("hubBase", r.name); await setMeta("hubBaseInfo", { name: r.name, sha256: r.sha256, at: "" }); await H.useBase(t.bytes); await tallyBack(H);
        } catch (e) { if (!/newer records file/.test(e.message || "")) throw e; }   // another phone sent a newer one first: that one comes next time
      }
    }
  }
  // 4. with OneDrive still signed in: Tally's files, Excel's and the helper's status, the app password and the problem log, as before
  async function smOneDrive(H) {
    const tok = await token(); if (!tok) return;
    const c = cfg(), app = c.entriesFolder + "/app";
    if (H && H.ready()) {
      try { await tallyFill(H); } catch (e) { /* next sync */ }
      try { await lightCheck(tok); } catch (e) { /* not there yet */ }
      if (recIsOn()) { let tj = null; try { tj = await g("GET", itemUrl(app + "/tally-data.json"), null, "", tok); } catch (e) { tj = null; }
        if (tj && tj.eTag !== meta.tjTag) { setStatus("Reading Tally stock and prices…", "");
          const o = JSON.parse((await (await download(tj, tok)).text()).replace(/^\uFEFF/, ""));
          const summary = await H.tallyJson(o); await setMeta("tjTag", tj.eTag); await setMeta("tjObj", o); await setMeta("dataAt", new Date().toISOString()); await setMeta("dataSummary", summary); } }
      try { const xs = await g("GET", itemUrl(c.entriesFolder + "/excel-status.json"), null, "", tok);
        if (xs && xs.eTag !== meta.xsTag) { await setMeta("excelStatus", await (await download(xs, tok)).json()); await setMeta("xsTag", xs.eTag); } } catch (e) { /* not set up */ }
      try { const hs = await g("GET", itemUrl(c.entriesFolder + "/app/helper-out/helper-status.json"), null, "", tok);
        if (hs && hs.eTag !== meta.hsTag) { const o = JSON.parse((await (await download(hs, tok)).text()).replace(/^\uFEFF/, "")); await setMeta("helperSt", { mode: o.mode || "", at: o.at || "", tally: !!o.tally, open: !!o.company_open, warning: o.warning || "" }); await setMeta("hsTag", hs.eTag); } } catch (e) { /* no helper */ }
    }
    try { const pw = await g("GET", itemUrl(app + "/app-password.json"), null, "", tok);
      if (pw && pw.eTag !== meta.pwTag && window.__ssiLockAdopt) { const o = JSON.parse((await (await download(pw, tok)).text()).replace(/^\uFEFF/, "")); window.__ssiLockAdopt(o.lockHash, o.setAt); await setMeta("pwTag", pw.eTag); } } catch (e) { /* next sync */ }
    try { const D = window.__ssiDiag; if (D && D.at() > (meta.diagSent || 0)) { const t = D.text(); if (t) { await upload(app + "/diag-" + String(me.id || "phone").replace(/[^A-Za-z0-9_-]/g, "") + ".txt", t, tok, "text/plain"); await setMeta("diagSent", D.at()); } } } catch (e) { /* next sync */ }
  }
  async function smSync(why) {
    if (syncing) { again = true; return; }
    if (!navigator.onLine) { setStatus("Offline · " + waitingText() + "saved on this phone", "warn"); return; }
    syncing = true; again = false; setStatus("Syncing…", "");
    try {
      try { await hubMe(); } catch (e) { throw new Error("Hidelogic not reachable"); }
      if (!smOn) { syncing = false; return sync(why); }   // the owner switched it off: OneDrive again
      if (!hubUser) { syncing = false; setStatus("Sign in to Hidelogic to send your changes · " + waitingText() + "saved on this phone", "warn", "hub"); return; }
      const fac = hubUser.factory && hubUser.factory.slug;
      if (meta.hubFactory && fac && meta.hubFactory !== fac) throw new Error("this phone holds the records of another company (" + meta.hubFactory + "). Nothing was sent to " + fac + ". Ask for help before using it.");
      if (fac && !meta.hubFactory) await setMeta("hubFactory", fac);
      await smPush();
      if (await smPull()) await smPush();   // first time on the server: what this phone had that the server didn't goes up now
      if (me.id !== "local" && (col("people")[me.id] || {}).name !== me.name) { await write("people", me.id, { name: me.name, _at: new Date().toISOString() }); await smPush(); }
      const H = window.__ssiHooks;
      if (H && H.ready() && H.useBase) await smBase(H);
      if (configured() && account && !needLogin) { try { await smOneDrive(H); } catch (e) { note("sync: OneDrive files", String(e && e.message || e)); } }
      await setMeta("syncAt", new Date().toISOString()); lastErr = ""; hubErr = "";
      const bad = (meta.hubRefused || []).filter((x) => Date.now() - Date.parse(x.at) < 864e5).length;
      setStatus("Synced " + hhmm(meta.syncAt) + " · " + waitingText() + "records on Hidelogic" + (recIsOn() ? " · Tally stock " + (meta.dataAt ? hhmm(meta.dataAt) : "not read yet") : "") + (bad ? " · " + bad + " change" + (bad > 1 ? "s" : "") + " not allowed (see Settings)" : ""), bad ? "warn" : "ok");
    } catch (e) {
      lastErr = e && e.message ? e.message : String(e); hubErr = lastErr;
      setStatus("Sync problem: " + lastErr + " · entries are safe on this phone", "bad", "retry");
    }
    syncing = false;
    if (again) kick(500);
  }
  // shared invoice settings from two phones: every party and item either phone knows, the newer value for each, the higher last number
  function joinShared(a, b) {
    const n = String(a._at || "") >= String(b._at || "") ? a : b, o = n === a ? b : a, mapJ = (x, y) => Object.assign({}, y || {}, x || {});
    // transporters: each one the newer of the two copies (a delete is a {del, at} mark, so it wins only if it is newer); 25-Nov-2026
    const ta = a.transporters || {}, tb = b.transporters || {}, tr = {};
    [...new Set(Object.keys(ta).concat(Object.keys(tb)))].forEach((k) => { const x = ta[k], y = tb[k]; tr[k] = !x ? y : !y ? x : String(x.at || "") >= String(y.at || "") ? x : y; });
    return Object.assign({}, o, n, { parties: mapJ(n.parties, o.parties), items: mapJ(n.items, o.items), transporters: tr, lastNo: Math.max(Number(a.lastNo) || 0, Number(b.lastNo) || 0) });
  }
  async function write(c, id, v, fromRemote) {
    if (!fromRemote && tkP) { const why = tkWriteWhy(c, id, v); if (why) { const e = new Error(why); e.code = "not_allowed"; throw e; } }
    if (v === undefined) delete col(c)[id]; else col(c)[id] = v;
    await put(ST, c + "\u0001" + id, v);
    if (!fromRemote && SYNCED.includes(c)) { const d = Object.assign({}, dirty()); d[c + "/" + id] = 1; await setMeta("dirty", d); kick(); }
    fire(c);
  }
  const stamp = (o) => Object.assign(o, { _at: new Date().toISOString(), _by: me.id });
  const ref = (c, id) => ({ id,
    set: async (b) => write(c, id, stamp(JSON.parse(JSON.stringify(b)))),
    update: async (b) => write(c, id, stamp(Object.assign({}, col(c)[id] || {}, JSON.parse(JSON.stringify(b))))),
    delete: async () => write(c, id, undefined),
    get: async () => ({ exists: id in col(c), data: () => col(c)[id] }) });
  const dbApi = {
    collection: (c) => ({ doc: (id) => ref(c, id || newId()), onSnapshot: (f) => { (subs[c] = subs[c] || []).push(f); ready.then(() => f(snap(c))); return () => {}; } }),
    doc: (p) => { const i = p.lastIndexOf("/"); return ref(p.slice(0, i), p.slice(i + 1)); },
    put: async (c, id, v) => write(c, id, Object.assign({ _at: new Date().toISOString(), _by: me.id }, JSON.parse(JSON.stringify(v)))),
  };

  // ---------- who is using it ----------
  const me = { id: lsGet("ssi-me", { id: "local" }).id, name: lsGet("ssi-me", { name: "" }).name || cfg().userName || "" };
  const userApi = {
    id: async () => me.id, me: async () => ({ id: me.id, name: me.name }),
    can: async () => true, canEdit: async () => !tkP, isOwner: () => !tkP,   // with ticks followed (Hidelogic, staff), not the owner
    profiles: async (ids) => Object.fromEntries([].concat(ids).map((i) => [i, { name: (col("people")[i] || {}).name || (i === me.id ? me.name : "") }])),
  };

  // ---------- saving files on the phone ----------
  // Share sheet first (so the file can go straight to OneDrive). Android refuses some types (.xml), so the same file is
  // offered as .txt (Excel's Invoices > Tally reads tally-sales-*.xml.txt too). If the phone says the tap is too old to share,
  // a "Share" button is shown and the user's tap opens the share sheet. Download is the last resort.
  const declined = () => { const err = new Error("declined"); err.code = "declined"; return err; };
  const tryShare = async (file) => { if (!(navigator.canShare && navigator.canShare({ files: [file] }))) return "no"; try { await navigator.share({ files: [file], title: file.name }); return "ok"; } catch (e) { return e && e.name === "AbortError" ? "abort" : e && e.name === "NotAllowedError" ? "tap" : "no"; } };
  const tapToShare = (file) => new Promise((res) => {
    const box = document.createElement("div");
    box.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:16px");
    box.innerHTML = '<div style="background:var(--surface,#fff);color:var(--ink,#111);border-radius:14px;padding:16px;max-width:420px;width:100%;font:15px system-ui"><b style="display:block;margin-bottom:6px">File ready</b><span style="display:block;word-break:break-all;margin-bottom:12px">' + file.name.replace(/[<>&]/g, "") + '</span><button data-a="share" style="width:100%;padding:12px;border:0;border-radius:10px;background:var(--accent,#1b6ef3);color:var(--accent-ink,#fff);font-weight:600;font-size:16px">Share to OneDrive…</button><button data-a="dl" style="width:100%;margin-top:8px;padding:10px;border:1px solid var(--line,#ccc);border-radius:10px;background:transparent;color:inherit">Download instead</button><button data-a="x" style="width:100%;margin-top:8px;padding:10px;border:0;background:transparent;color:inherit">Cancel</button></div>';
    document.body.appendChild(box);
    box.addEventListener("click", async (e) => { const a = (e.target.closest("button") || {}).dataset; if (!a || !a.a) return;
      if (a.a === "share") { const r = await tryShare(file); if (r === "ok") { box.remove(); res("ok"); } else if (r === "abort") { /* stay open */ } else { box.remove(); res("dl"); } }
      else { box.remove(); res(a.a); } });
  });
  const dlFile = (file) => { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); };
  // a PDF goes straight into the PDF folder in OneDrive (settings); then the phone can still share it (WhatsApp, mail)
  const pdfBox = (file, said, ok) => new Promise((res) => {
    const box = document.createElement("div"), e = (t) => String(t).replace(/[<>&]/g, "");
    box.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:16px");
    box.innerHTML = '<div class="pdfbox" style="background:var(--surface,#fff);color:var(--ink,#111);border-radius:14px;padding:16px;max-width:420px;width:100%;font:15px system-ui"><b style="display:block;margin-bottom:6px">' + (ok ? "Saved to OneDrive" : "Not saved to OneDrive") + '</b><span style="display:block;word-break:break-all;margin-bottom:12px;' + (ok ? "" : "color:#b45309") + '">' + e(said) + '</span><button data-a="share" style="width:100%;padding:12px;border:0;border-radius:10px;background:' + (ok ? "transparent;border:1px solid var(--line,#ccc);color:inherit" : "var(--accent,#1b6ef3);color:var(--accent-ink,#fff)") + ';font-weight:600;font-size:16px">Share…</button>' + (ok ? "" : '<button data-a="dl" style="width:100%;margin-top:8px;padding:10px;border:1px solid var(--line,#ccc);border-radius:10px;background:transparent;color:inherit">Download</button>') + '<button data-a="x" style="width:100%;margin-top:8px;padding:12px;border:0;border-radius:10px;' + (ok ? "background:var(--accent,#1b6ef3);color:var(--accent-ink,#fff);font-weight:600" : "background:transparent;color:inherit") + '">Done</button></div>';
    document.body.appendChild(box);
    box.addEventListener("click", async (ev) => { const a = (ev.target.closest("button") || {}).dataset; if (!a || !a.a) return;
      if (a.a === "share") { const r = await tryShare(file); if (r === "abort") return; if (r !== "ok") dlFile(file); }
      else if (a.a === "dl") dlFile(file);
      box.remove(); res(a.a); });
  });
  const pdfFolder = () => String(cfg().pdfFolder || cfg().dataFolder || "").replace(/^\/+|\/+$/g, "");
  const TALLY_DIR0 = "SSI/Accountancy/tally data/SSI/XML DATA";
  const tallyFolder = () => String(cfg().tallyFolder || TALLY_DIR0).replace(/^\/+|\/+$/g, "");
  const invFolder = () => String(cfg().invoiceFolder || "").replace(/^\/+|\/+$/g, "") || pdfFolder();
  async function pdfToOneDrive(file, kind) {
    const folder = kind === "invoice" ? invFolder() : pdfFolder(); if (!folder) return { ok: false, said: "No PDF folder is set (OneDrive settings)." };
    if (!account) return { ok: false, said: "Not signed in to OneDrive." };
    if (!navigator.onLine) return { ok: false, said: "No internet just now." };
    try { const tok = await token(); if (!tok) return { ok: false, said: "Sign in to OneDrive again." };
      await upload(folder + "/" + file.name.replace(/[\\/:*?"<>|#%]+/g, "-"), await file.arrayBuffer(), tok, "application/pdf");
      return { ok: true, said: folder.replace(/\//g, " › ") + " › " + file.name };
    } catch (e) { return { ok: false, said: "Could not upload: " + (e.message || e) }; }
  }
  // a PDF first shows a box: the name can be changed, then Save to OneDrive and / or Share (WhatsApp, mail) or Download
  const pdfAsk = (data, filename, kind) => new Promise((res) => {
    const e = (t) => String(t).replace(/[<>&"]/g, ""), folder = kind === "invoice" ? invFolder() : pdfFolder(), base = filename.replace(/\.pdf$/i, "");
    const box = document.createElement("div"); let saved = false;
    box.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:16px");
    const btn = (a, t, main) => '<button data-a="' + a + '" style="width:100%;margin-top:8px;padding:12px;border-radius:10px;font-size:16px;' + (main ? "border:0;background:var(--accent,#1b6ef3);color:var(--accent-ink,#fff);font-weight:600" : "border:1px solid var(--line,#ccc);background:transparent;color:inherit") + '">' + t + "</button>";
    box.innerHTML = '<div class="pdfbox" style="background:var(--surface,#fff);color:var(--ink,#111);border-radius:14px;padding:16px;max-width:440px;width:100%;font:15px system-ui"><b style="display:block;margin-bottom:8px">PDF ready</b>' +
      '<label style="display:block;font-size:13px;color:var(--muted,#666)">File name<input id="pdfname" value="' + e(base) + '" autocomplete="off" style="display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px;font-size:16px;border:1px solid var(--line,#ccc);border-radius:8px;background:var(--bg,#fff);color:inherit"></label>' +
      '<span id="pdfsaid" style="display:block;font-size:13px;margin:8px 0 2px;color:var(--muted,#666);word-break:break-all">' + (folder ? "OneDrive folder: " + e(folder.replace(/\//g, " › ")) : "No OneDrive PDF folder is set (OneDrive settings).") + "</span>" +
      btn("pv", "Preview") + btn("od", "Save to OneDrive", true) + btn("share", "Share PDF…") + btn("dl", "Download") + '<button data-a="x" style="width:100%;margin-top:8px;padding:10px;border:0;background:transparent;color:inherit">Close</button></div>';
    document.body.appendChild(box);
    const said = box.querySelector("#pdfsaid"), nameIn = box.querySelector("#pdfname");
    const file = () => { const n = (nameIn.value.trim() || base).replace(/[\\/:*?"<>|#%]+/g, "-").replace(/\.pdf$/i, ""); return new File([data], n + ".pdf", { type: "application/pdf" }); };
    box.addEventListener("click", async (ev) => { const b = ev.target.closest("button"), a = b && b.dataset.a; if (!a) return;
      if (a === "x") { box.remove(); res(saved); return; }
      if (a === "dl") { dlFile(file()); return; }
      if (a === "pv") { if (window.__ssiPreview) window.__ssiPreview(data, file().name, []); return; } // look at it without saving (22-Nov-2026)
      if (a === "share") { const r = await tryShare(file()); if (r !== "ok" && r !== "abort") dlFile(file()); return; }
      if (a === "od") { b.disabled = true; said.style.color = "var(--muted,#666)"; said.textContent = "Saving…"; const r = await pdfToOneDrive(file(), kind); b.disabled = false;
        said.textContent = r.ok ? "Saved: " + r.said : r.said; said.style.color = r.ok ? "var(--ok,#1d7a46)" : "#b45309"; if (r.ok) { saved = true; b.textContent = "Saved ✓ (save again)"; } } });
  });
  // a Tally invoice file goes straight into Excel's XML DATA folder as .xml.txt; Excel's automatic import enters it in Tally
  const tallyBox = (file, said, ok) => new Promise((res) => {
    const box = document.createElement("div"), e = (t) => String(t).replace(/[<>&]/g, "");
    box.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:16px");
    box.innerHTML = '<div class="pdfbox" style="background:var(--surface,#fff);color:var(--ink,#111);border-radius:14px;padding:16px;max-width:440px;width:100%;font:15px system-ui"><b style="display:block;margin-bottom:6px">' + (ok ? "Sent to Excel for Tally" : "Not saved to OneDrive") + '</b><span style="display:block;word-break:break-all;margin-bottom:8px;' + (ok ? "" : "color:#b45309") + '">' + e(said) + "</span>" + (ok ? '<span style="display:block;font-size:13px;color:var(--muted,#666);margin-bottom:8px">Excel enters it in Tally within about a minute while Excel and Tally are open on the PC. The invoice shows In Tally after that.</span>' : "") +
      '<button data-a="share" style="width:100%;margin-top:4px;padding:12px;border-radius:10px;font-size:16px;border:1px solid var(--line,#ccc);background:transparent;color:inherit">Share the file…</button><button data-a="x" style="width:100%;margin-top:8px;padding:12px;border:0;border-radius:10px;background:var(--accent,#1b6ef3);color:var(--accent-ink,#fff);font-weight:600;font-size:16px">Done</button></div>';
    document.body.appendChild(box);
    box.addEventListener("click", async (ev) => { const b = ev.target.closest("button"), a = b && b.dataset.a; if (!a) return;
      if (a === "share") { const r = await tryShare(file); if (r !== "ok" && r !== "abort") dlFile(file); return; }
      box.remove(); res(ok); });
  });
  async function tallyToOneDrive(file) {
    if (!account) return { ok: false, said: "Not signed in to OneDrive." };
    if (!navigator.onLine) return { ok: false, said: "No internet just now." };
    try { const tok = await token(); if (!tok) return { ok: false, said: "Sign in to OneDrive again." };
      await upload(tallyFolder() + "/" + file.name.replace(/[\\/:*?"<>|#%]+/g, "-"), await file.arrayBuffer(), tok, "text/plain");
      return { ok: true, said: tallyFolder().replace(/\//g, " › ") + " › " + file.name };
    } catch (e) { return { ok: false, said: "Could not upload: " + (e.message || e) }; }
  }
  const downloadsApi = { save: async ({ filename, data, kind }) => {
    if (tkP && /^tally-(sales|update)-.*\.xml$/i.test(filename) && !(tkP.tally || []).includes(/^tally-update/i.test(filename) ? "invoice_edit" : "invoice")) { const e = new Error("You may not send invoices to Tally. Ask the owner."); e.code = "not_allowed"; throw e; }
    if (/^tally-(sales|update)-.*\.xml$/i.test(filename)) {
      const file = new File([data], filename + ".txt", { type: "text/plain" }), r = await tallyToOneDrive(file);
      await tallyBox(file, r.said, r.ok); return { status: "saved", onedrive: r.ok };
    }
    if (/\.pdf$/i.test(filename) && cfg().pdfAuto !== "off") { const r = await pdfAsk(data, filename, kind); return { status: "saved", onedrive: r }; }
    const type = /\.csv$/i.test(filename) ? "text/csv" : /\.pdf$/i.test(filename) ? "application/pdf" : /\.xml$/i.test(filename) ? "text/xml" : /\.json$/i.test(filename) ? "application/json" : "application/octet-stream";
    let file = new File([data], filename, { type });
    let r = await tryShare(file);
    if (r === "no" && /\.(xml|json)$/i.test(filename)) { file = new File([data], filename + ".txt", { type: "text/plain" }); r = await tryShare(file); }
    if (r === "abort") throw declined();
    if (r === "tap") { r = await tapToShare(file); if (r === "x") throw declined(); }
    if (r !== "ok") dlFile(file);
    return { status: "saved" };
  } };

  window.claude = { use: async (name) => { await ready; return name === "db" ? dbApi : name === "user" ? userApi : name === "downloads" ? downloadsApi : null; } };

  // ---------- Microsoft sign-in ----------
  const SCOPES = ["Files.ReadWrite", "User.Read"];
  const INTERACT = /interaction_required|login_required|consent_required|no_tokens_found|monitor_window_timeout|invalid_grant|refresh_token_expired|AADSTS700084|AADSTS50173|AADSTS70008|token_expired/i;
  let msalApp = null, account = null;
  const configured = () => !!cfg().clientId && !!window.msal;
  async function initAuth() {
    if (!configured()) return;
    msalApp = new window.msal.PublicClientApplication({
      auth: { clientId: cfg().clientId, authority: cfg().authority || "https://login.microsoftonline.com/common", redirectUri: location.origin + location.pathname },
      cache: { cacheLocation: "localStorage" },
    });
    await msalApp.initialize();
    const res = await msalApp.handleRedirectPromise().catch((e) => { if (INTERACT.test((e && e.errorCode || "") + (e && e.message || ""))) { needLogin = true; return null; } setStatus("Sign-in failed: " + (e.errorMessage || e.message || e), "bad"); return null; });
    account = (res && res.account) || msalApp.getAllAccounts()[0] || null;
    // Microsoft ends a web app's sign-in after 24 hours (an SPA refresh token cannot be renewed past that). When the app opens and the
    // silent renewal is refused, ask Microsoft once for a fresh token with no screen (prompt "none"): if the Microsoft session is still
    // alive this signs back in by itself; if not, the normal "Sign in again" button shows. At most once every 30 minutes, so no loop.
    if (account && !res) {
      try { await msalApp.acquireTokenSilent({ scopes: SCOPES, account }); }
      catch (e) {
        if (INTERACT.test((e && e.errorCode || "") + (e && e.message || ""))) {
          const last = Number(lsGet("ssi-od-quiet") || 0);
          if (Date.now() - last > 30 * 6e4) { lsSet("ssi-od-quiet", Date.now()); try { await msalApp.acquireTokenRedirect({ scopes: SCOPES, account, prompt: "none" }); return; } catch (e2) { /* falls to sign-in button */ } }
          needLogin = true;
        }
      }
    }
    if (account) {
      const claims = account.idTokenClaims || {};
      me.id = "ms_" + (claims.oid || account.localAccountId || account.homeAccountId);
      me.name = account.name || account.username || "";
      lsSet("ssi-me", { id: me.id, name: me.name });
    }
  }
  const signIn = () => msalApp && msalApp.loginRedirect({ scopes: SCOPES, prompt: "select_account" });
  const signOut = () => msalApp && account && msalApp.logoutRedirect({ account });
  async function token() {
    if (!msalApp || !account) return null;
    try { return (await msalApp.acquireTokenSilent({ scopes: SCOPES, account })).accessToken; }
    catch (e) {
      if (e && INTERACT.test((e.errorCode || "") + (e.message || ""))) { needLogin = true; return null; }
      throw e;
    }
  }
  let needLogin = false;

  // ---------- OneDrive (Microsoft Graph) ----------
  const G = "https://graph.microsoft.com/v1.0";
  const enc = (p) => String(p).replace(/^\/+|\/+$/g, "").split("/").map(encodeURIComponent).join("/");
  const itemUrl = (p) => G + "/me/drive/root:/" + enc(p);
  async function g(method, url, body, ctype, tok) {
    const h = { Authorization: "Bearer " + tok };
    if (ctype) h["Content-Type"] = ctype;
    const r = await fetch(url, { method, headers: h, body });
    if (r.status === 404) return null;
    if (r.status === 401) { needLogin = true; throw new Error("OneDrive sign-in expired"); }
    if (!r.ok) throw new Error("OneDrive " + method + " " + r.status);
    return r.status === 204 ? {} : (ctype === null ? r : r.json().catch(() => ({})));
  }
  async function listFolder(path, tok, nullIfMissing) {
    let url = itemUrl(path) + ":/children?$top=999&select=name,eTag,size,lastModifiedDateTime,file,@microsoft.graph.downloadUrl", out = [];
    while (url) { const j = await g("GET", url, null, "", tok); if (!j) return nullIfMissing && !out.length ? null : out; out = out.concat(j.value || []); url = j["@odata.nextLink"]; }
    return out;
  }
  async function download(item, tok) {
    const u = item["@microsoft.graph.downloadUrl"];
    const r = u ? await fetch(u) : await fetch(itemUrl(item.path) + ":/content", { headers: { Authorization: "Bearer " + tok } });
    if (!r.ok) throw new Error("Download failed " + r.status);
    return r;
  }

  // ---------- backups in OneDrive ----------
  const slug = (t) => String(t || "").normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "phone";
  const snapName = (day) => day + "_" + device + "_" + slug(me.name) + ".json";
  const snapParse = (n) => { const m = /^(\d{4}-\d{2}-\d{2})_([a-z0-9]+)_(.*)\.json$/i.exec(n); return m ? { day: m[1], device: m[2], who: m[3].replace(/-/g, " ") } : null; };
  // files over 4 MB need an upload session; small ones go in one PUT
  async function upload(path, text, tok, type) {
    const blob = new Blob([text], { type: type || "application/json" });
    if (blob.size < 3.9e6) return g("PUT", itemUrl(path) + ":/content", blob, type || "application/json", tok);
    const ses = await g("POST", itemUrl(path) + ":/createUploadSession", JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }), "application/json", tok);
    const step = 320 * 1024 * 10;
    for (let i = 0; i < blob.size; i += step) {
      const part = blob.slice(i, Math.min(blob.size, i + step));
      const r = await fetch(ses.uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${i}-${i + part.size - 1}/${blob.size}` }, body: part });
      if (!r.ok) throw new Error("OneDrive upload " + r.status);
    }
  }
  // ---------- who keeps the records ----------
  // <entries folder>/app/records.json says it for every phone: {mode: "app" | "excel", base, since, by}. In app mode every phone
  // starts from the same base file (app/base/<name>.sqlite, Excel's data when the app took over) and writes the entries itself;
  // Excel's files only bring Tally's chemical stock and prices. Giving the records back lets Excel import every entry since.
  const recLocal = (on) => { try { if (on) localStorage.setItem("ssi-records", "app"); else localStorage.removeItem("ssi-records"); } catch (e) {} };
  const recIsOn = () => { try { return localStorage.getItem("ssi-records") === "app"; } catch (e) { return false; } };
  async function readRecords(tok) {
    const it = await g("GET", itemUrl(cfg().entriesFolder + "/app/records.json"), null, "", tok);
    if (!it) return null;
    if (it.eTag === meta.recTag && meta.records) return meta.records;
    const r = await (await download(it, tok)).json(); await setMeta("records", r); await setMeta("recTag", it.eTag); return r;
  }
  async function records(to) {
    const H = window.__ssiHooks, tok = await token(); if (!tok) throw new Error("Sign in to OneDrive first.");
    if (!H || !H.ready()) throw new Error("The app is still loading. Try again in a moment.");
    const app = cfg().entriesFolder + "/app", by = me.name || me.id, since = new Date().toISOString();
    if (to === "app") {
      await sync("records"); while (syncing) await new Promise((r) => setTimeout(r, 300));
      // only when Excel is up to date: nothing waiting, Excel's import running and clean, its data the latest one (22-Nov-2026)
      const stop = H.switchCheck ? H.switchCheck() : [], xs = meta.excelStatus || null;
      if (lastErr) stop.push("The last sync had a problem: " + lastErr);
      if (!xs || !xs.at) stop.push("Excel hasn't reported its automatic import yet. Open the production workbook on the PC.");
      else { const at = new Date(String(xs.at).replace(" ", "T")), age = (Date.now() - at.getTime()) / 60000, lim = (Number(xs.every) || 5) * 3 + 35;
        if (!(age < lim)) stop.push("Excel last looked for phone entries at " + at.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + ". If the workbook is already open on the PC, its automatic import has stopped: close the workbook and open it again (that restarts it), then wait 5 minutes and try again.");
        const m = /Not imported:\s*(\d+)/.exec(String(xs.report || "")); if (m && Number(m[1]) > 0) stop.push("Excel couldn't import " + m[1] + " entr" + (m[1] === "1" ? "y" : "ies") + " last time. Sort " + (m[1] === "1" ? "it" : "them") + " out first (Phone entries waiting)."); }
      if (stop.length) throw new Error("Not switched yet. Excel must be up to date first:\n• " + stop.join("\n• "));
      // entries still waiting for Excel are simply written by the app from now on (Excel never marks them imported in app mode)
      const bytes = H.baseBytes(); if (!bytes) throw new Error("Excel's data is not loaded yet.");
      const name = "base-" + since.replace(/[-:]/g, "").slice(0, 15) + ".sqlite";
      await upload(app + "/base/" + name, bytes, tok, "application/octet-stream");
      await g("PUT", itemUrl(app + "/records.json") + ":/content", JSON.stringify({ mode: "app", base: name, since, by }), "application/json", tok);
      await setMeta("baseName", name); await setMeta("recTag", undefined); recLocal(true);
      await H.useBase(bytes); setStatus("The app keeps the records", "ok");
      return "Done. From now on the app keeps the records. Other phones switch at their next sync.";
    }
    await g("PUT", itemUrl(app + "/records.json") + ":/content", JSON.stringify({ mode: "excel", since, by }), "application/json", tok);
    recLocal(false); await setMeta("baseName", undefined); await setMeta("dataTag", undefined); await setMeta("recTag", undefined);
    kick(300);
    return "Done. Excel keeps the records again and will import the entries made since the app took over.";
  }
  window.__ssiOD = {
    // the app calls this when its records have opened: Tally's parts that are missing come back from this phone's stored copy (6-Dec-2026)
    tallyFill: () => tallyFill(window.__ssiHooks).catch(() => {}),
    records,
    settings: (part) => settings(typeof part === "string" ? part : undefined),
    cfg: () => cfg(),
    status: () => ({ text: lastSt.text, tone: lastSt.tone, line: lastLine(), signedIn: !!account, name: me.name || "", excel: meta.excelStatus || null }),
    ready: () => configured() && !!account && !needLogin,
    // Excel's database as it is in OneDrive now, for the Excel backup vs app check (5-Dec-2026)
    readExcelDb: async () => {
      if (!account) throw new Error("Not signed in to OneDrive.");
      if (!navigator.onLine) throw new Error("No internet just now.");
      const c = cfg(), tok = await token(), it = await g("GET", itemUrl(c.dataFolder + "/" + c.db), null, "", tok);
      if (!it) throw new Error("Excel's database " + c.db + " is not in OneDrive/" + c.dataFolder + ".");
      return { bytes: new Uint8Array(await (await download(it, tok)).arrayBuffer()), at: it.lastModifiedDateTime || "" };
    },
    // a text file from the phone entries folder, e.g. Excel's automation-log.txt (5-Dec-2026)
    readText: async (name) => {
      if (!account) throw new Error("Not signed in to OneDrive.");
      if (!navigator.onLine) throw new Error("No internet just now.");
      const tok = await token(), it = await g("GET", itemUrl(cfg().entriesFolder + "/" + name), null, "", tok);
      if (!it) return null;
      return { text: await (await download(it, tok)).text(), at: it.lastModifiedDateTime || "" };
    },
    syncNow: async () => { await sync("restore"); while (syncing) await new Promise((r) => setTimeout(r, 300)); },
    // "Sync with Excel and Tally now": this phone's entries go up first, then excel-now.txt asks Excel to run its import at once (21-Nov-2026)
    askExcel: async (what) => {
      if (!account) throw new Error("Not signed in to OneDrive.");
      if (!navigator.onLine) throw new Error("No internet just now.");
      // only the small request file is waited for; this phone's entries go up in the background straight after (Excel looks once a minute)
      const tok = await token(); if (!tok) throw new Error("Sign in to OneDrive again.");
      await g("PUT", itemUrl(cfg().entriesFolder + "/excel-now.txt") + ":/content", new Date().toISOString() + " " + device + " " + (me.name || "") + (what ? " " + what : ""), "text/plain", tok);
      kick(50); [75, 120, 180, 270].forEach((s2) => setTimeout(() => sync("change"), s2 * 1000));
      // Excel's answer and Tally's sales are two small files: look every 10 s for 4 minutes, without waiting for Excel's whole data
      const t0 = Date.now(), poll = async () => { try { const t = await token(); if (t) await lightCheck(t); } catch (e) { /* next time */ } if (Date.now() - t0 < 240000 && !lightDone) setTimeout(poll, 10000); };
      lightDone = false; askedAt = new Date().toISOString(); setTimeout(poll, 15000);
      return true;
    },
    list: async () => {
      const tok = await token(); if (!tok) throw new Error("Sign in to OneDrive again.");
      const items = await listFolder(cfg().entriesFolder + "/app/backups", tok);
      return items.filter((it) => it.file && snapParse(it.name)).map((it) => Object.assign(snapParse(it.name), { name: it.name, at: it.lastModifiedDateTime, size: it.size, mine: snapParse(it.name).device === device }))
        .sort((a, b) => b.name.slice(0, 10).localeCompare(a.name.slice(0, 10)) || String(b.at).localeCompare(String(a.at)));
    },
    get: async (name) => {
      const tok = await token(); if (!tok) throw new Error("Sign in to OneDrive again.");
      const it = await g("GET", itemUrl(cfg().entriesFolder + "/app/backups/" + name), null, "", tok);
      if (!it) throw new Error("That backup is no longer in OneDrive.");
      return (await download(it, tok)).json();
    },
  };

  // ---------- small files from Excel (21-Nov-2026) ----------
  // app/tally-sales.json (Tally's sale vouchers) and app/excel-now-done.json (what Excel did when asked); tags kept in memory so a restart reads them again
  let tsTag = "", doneTag = "", tlTag = "", lightDone = true, askedAt = "";
  async function lightCheck(tok) {
    const H = window.__ssiHooks; if (!H || !H.ready() || !H.tallySales) return;
    const app = cfg().entriesFolder + "/app", rd = async (it) => JSON.parse((await (await download(it, tok)).text()).replace(/^\uFEFF/, ""));
    const [ts, dn, tl] = await Promise.all([g("GET", itemUrl(app + "/tally-sales.json"), null, "", tok).catch(() => null), g("GET", itemUrl(app + "/excel-now-done.json"), null, "", tok).catch(() => null), H.tallyLedgers ? g("GET", itemUrl(app + "/tally-ledgers.json"), null, "", tok).catch(() => null) : null]);
    // each file on its own: one that can't be read no longer stops the others (6-Dec-2026)
    if (ts && ts.eTag !== tsTag) { try { const o = await rd(ts); H.tallySales(o); tsTag = ts.eTag; setMeta("tsObj", o).catch(() => {}); } catch (e) { /* next time */ } }
    if (tl && tl.eTag !== tlTag) { try { const o = await rd(tl); H.tallyLedgers(o); tlTag = tl.eTag; setMeta("tlObj", o).catch(() => {}); } catch (e) { /* next time */ } } // party ledgers (22-Nov-2026)
    if (dn && dn.eTag !== doneTag) { const o = await rd(dn); doneTag = dn.eTag; if (H.excelDone) H.excelDone(o); if (askedAt && new Date(String(o.at).replace(" ", "T")) >= new Date(new Date(askedAt).getTime() - 60000)) lightDone = true; }
  }
  // a new records base (from another phone's daily tidy-up) may not carry Tally's tables: put back the last Tally files this phone read,
  // and read tally-data.json again next time. Also at start, so Sales and reports work with no internet (3-Dec-2026).
  async function tallyBack(H) {
    try { if (meta.tjObj) await H.tallyJson(meta.tjObj); else await setMeta("tjTag", undefined); } catch (e) { await setMeta("tjTag", undefined); }
    try { if (meta.tsObj) H.tallySales(meta.tsObj); } catch (e) { /* next sync */ }
    try { if (meta.tlObj && H.tallyLedgers) H.tallyLedgers(meta.tlObj); } catch (e) { /* next sync */ }
    tsTag = ""; tlTag = "";
  }
  // (6-Dec-2026) the app keeps the records and this phone's data lacks Tally's purchases, sales or party ledgers: put back the last
  // files this phone read (they stay in its storage), so the pages show them with their date instead of "not read yet".
  // Asks the app first (tallyGaps): nothing is done on the empty starting data. With no stored copy, tally-data.json is read again.
  let fillTried = ""; // the stored Tally copy is merged once per records base and Tally file, not at every sync
  async function tallyFill(H) {
    await ready; if (!H || !H.tallyGaps || !recIsOn()) return; const g = H.tallyGaps(); if (!g) return;
    if (g.pur && fillTried !== meta.tjTag + "|" + meta.baseName) { fillTried = meta.tjTag + "|" + meta.baseName; try { if (meta.tjObj) await H.tallyJson(meta.tjObj); else await setMeta("tjTag", undefined); } catch (e) { await setMeta("tjTag", undefined); } }
    if (g.sales && meta.tsObj) { try { H.tallySales(meta.tsObj); } catch (e) { tsTag = ""; } }
    if (g.led && meta.tlObj && H.tallyLedgers) { try { H.tallyLedgers(meta.tlObj); } catch (e) { tlTag = ""; } }
    const g2 = H.tallyGaps(); if (g2) { if (g2.pur) await setMeta("tjTag", undefined); if (g2.sales) tsTag = ""; if (g2.led) tlTag = ""; }
  }
  // (3-Dec-2026) the start-up re-apply of Tally's files was removed: it ran on the empty starting data before this phone's
  // records had loaded and saved that as the phone's data. Tally's files are put back only after a real records base is in place.
  // ---------- sync ----------
  // (12-Dec-2026) the problem log, and a copy of an edit that lost to another phone's newer one (kept on this phone, last 50)
  const note = (w, i) => { try { if (window.__ssiDiag && window.__ssiDiag.note) window.__ssiDiag.note(w, i); } catch (e) { /* no log */ } };
  function lostCopy(cn, id, lost, kept) {   // two phones changed one record before syncing: the copy that lost is kept here, not dropped unseen
    const l = (meta.lostEdits || []).concat([{ col: cn, id, at: new Date().toISOString(), lost, kept_at: kept && kept._at, kept_by: kept && kept._by }]).slice(-50);
    setMeta("lostEdits", l).catch(() => {}); note("sync: " + cn + "/" + id + " was changed on two phones; the newer change was kept, the other is kept aside", ((lost && lost._by) || "") + " / " + ((kept && kept._by) || ""));
  }
  let syncing = false, again = false, kickT = null, lastErr = "";
  function kick(ms) { clearTimeout(kickT); kickT = setTimeout(() => sync("change"), ms == null ? 2500 : ms); }
  const device = (() => { let d = lsGet("ssi-device", ""); if (!d) { d = Math.random().toString(36).slice(2, 8); lsSet("ssi-device", d); } return d; })();

  // the file Excel's Import from phone reads (phone-entries-<phone>.csv). Written right after this phone's changes are sent too (v262, 10-Dec-2026):
  // a bill saved just before the app was closed reached OneDrive but not this file, because the rest of the sync never ran (Chemgems 4605)
  async function csvOut(tok, H, rec, fresh) {
    const c = cfg(), app = c.entriesFolder + "/app", appMode = !!rec && rec.mode === "app";
    // app mode: Excel is the backup copy, so every entry since the switch that Excel hasn't taken goes in the file (app/excel-mirror.json lists what it took)
    let mirror = null;
    if (appMode && H.mirrorBehind) {
      if (fresh) { try { const mi = await g("GET", itemUrl(app + "/excel-mirror.json"), null, "", tok);
        if (mi && mi.eTag !== meta.mirTag) { const o = JSON.parse((await (await download(mi, tok)).text()).replace(/^\uFEFF/, "")); await setMeta("mirDone", o.done || []); await setMeta("mirAt", o.at || ""); await setMeta("mirTag", mi.eTag); } } catch (e) { /* not written yet */ } }
      mirror = { since: rec.since || "", done: new Set(meta.mirDone || []) };
      if (H.mirrorSet) H.mirrorSet(mirror);
      await setMeta("mirBehind", H.mirrorBehind(mirror));
    }
    const nP = mirror ? H.mirrorBehind(mirror).n : H.pending(), name = c.entriesFolder + "/phone-entries-" + device + ".csv";
    if (nP > 0) {
      const text = await H.exportCsv(mirror || undefined);
      // put it back if Excel's Import from phone moved it to Done but some entries are still waiting
      const there = text === meta.lastCsv ? await g("GET", itemUrl(name), null, "", tok) : null;
      if (text !== meta.lastCsv || !there) { await g("PUT", itemUrl(name) + ":/content", text, "text/csv", tok); await setMeta("lastCsv", text); }
    } else if (meta.lastCsv && fresh) { await g("DELETE", itemUrl(name), null, "", tok); await setMeta("lastCsv", undefined); }
  }
  async function sync(why) {
    if (HUB && smOn) return smSync(why);   // records kept on the Hidelogic server (off unless the owner switched it on there)
    // a phone still using OneDrive asks Hidelogic now and then whether the owner has switched the records over
    if (HUB && !syncing && Date.now() - smAsked > 6e4) { smAsked = Date.now(); try { await hubMe(); } catch (e) { /* offline: next time */ } if (smOn) return smSync(why); }
    // (12-Dec-2026) back on OneDrive: the next switch to the server starts afresh, so this phone's copy (OneDrive's, the latest) is
    // matched against the server's record by record again, as the first time
    if (HUB && !syncing && meta.hubPulled) { await setMeta("hubPulled", false); await setMeta("hubRev", 0); await setMeta("hubRevs", {}); }
    if (syncing) { again = true; return; }
    if (!configured()) { setStatus("Saved on this phone · send entries with Send to Excel · get Excel data with Update from Excel", ""); return; }
    if (!account || needLogin) { setStatus(needLogin ? "Sign in again to sync with OneDrive" : "Sign in to sync with OneDrive", "warn", "signin"); return; }
    if (!navigator.onLine) { setStatus("Offline · " + waitingText() + "saved on this phone", "warn"); return; }
    syncing = true; again = false; setStatus("Syncing…", "");
    try {
      const tok = await token(); if (!tok) { syncing = false; return sync(why); }
      const c = cfg(), app = c.entriesFolder + "/app";
      // 1. send this phone's changes; a file another phone changed since this phone last saw it is read first, and the newer one wins
      //    (shared settings such as invset are joined, not replaced) — four phones at once (23-Nov-2026)
      const tags0 = meta.etags || {}, sent = Object.keys(dirty()).some((k) => k.startsWith("entries/"));
      for (const k of Object.keys(dirty())) {
        const [cn, id] = k.split("/"); let v = col(cn)[id], skip = false;
        const path = app + "/" + cn + "/" + id + ".json";
        if (v !== undefined && tags0[k]) { try { const it = await g("GET", itemUrl(path), null, "", tok);
          if (it && it.eTag && it.eTag !== tags0[k]) { const rv = await (await download(it, tok)).json();
            if (cn === "invset") { v = joinShared(rv, v); col(cn)[id] = v; await put(ST, cn + "\u0001" + id, v); }
            else if (String(rv._at || "") > String(v._at || "")) { lostCopy(cn, id, v, rv); await write(cn, id, rv, true); skip = true; }
            else lostCopy(cn, id, rv, v); } } catch (e) { /* send ours */ } }
        if (skip) { /* the other phone's newer copy stays */ }
        else if (v === undefined) { await g("DELETE", itemUrl(path), null, "", tok); delete tags0[k]; }
        else { const r = await g("PUT", itemUrl(path) + ":/content", JSON.stringify(v), "application/json", tok); if (r && r.eTag) { tags0[k] = r.eTag; } }
        // (fix 12-Dec-2026) changed again while it was being sent: keep it waiting, so the newer copy goes next time
        if (!skip && JSON.stringify(col(cn)[id]) !== JSON.stringify(v)) continue;
        const d = Object.assign({}, dirty()); delete d[k]; await setMeta("dirty", d);
      }
      await setMeta("etags", tags0);
      // the Excel file at once when entries were just sent: the app may be closed before the rest of the sync runs
      if (sent) { try { const H0 = window.__ssiHooks; if (H0 && H0.ready()) await csvOut(tok, H0, await readRecords(tok), false); } catch (e) { /* the full step below tries again */ } }
      if (me.id !== "local" && (col("people")[me.id] || {}).name !== me.name) await write("people", me.id, { name: me.name, _at: new Date().toISOString() });
      // 2. get other phones' changes
      const tags = meta.etags || {};
      for (const cn of SYNCED) {
        const items0 = await listFolder(app + "/" + cn, tok, true), items = items0 || [], there = new Set();
        for (const it of items) {
          if (!it.file || !/\.json$/.test(it.name)) continue;
          const id = it.name.slice(0, -5), key = cn + "/" + id; there.add(key);
          if (tags[key] === it.eTag || dirty()[key]) continue;
          // (fix 12-Dec-2026) one broken file (half written, edited by hand) is skipped and noted; it no longer stops every phone's sync
          let v; try { v = await (await download(it, tok)).json(); if (!v || typeof v !== "object") throw new Error("not a record"); }
          catch (e) { if (tags[key] !== "bad:" + it.eTag) note("sync: unreadable file " + cn + "/" + it.name, String(e && e.message || e)); tags[key] = "bad:" + it.eTag; continue; }
          if (dirty()[key]) continue;   // changed here while it was being read: this phone's copy goes up next
          const cur = col(cn)[id];
          if (cn === "invset" && cur) { const j = joinShared(v, cur); if (JSON.stringify(j) !== JSON.stringify(v)) await write(cn, id, Object.assign(j, { _at: new Date().toISOString(), _by: me.id })); else await write(cn, id, v, true); }
          // (fix 12-Dec-2026) the file changed since this phone last saw it and this phone has nothing waiting for it: the file is newer, whatever the
          // phones' clocks say (a phone whose clock was behind left the phones disagreeing for good)
          else if (!cur || tags[key] || String(v._at || "") >= String(cur._at || "")) await write(cn, id, v, true);
          tags[key] = it.eTag;
        }
        // (fix 12-Dec-2026) a file this phone had seen in OneDrive and that is gone now was deleted by another phone (a quote, a payment):
        // remove it here too. Not when the folder came back empty or most of it is missing (a moved folder must never empty the phone).
        const gone = Object.keys(tags).filter((k) => k.startsWith(cn + "/") && !there.has(k) && !dirty()[k] && k.slice(cn.length + 1) in col(cn));
        const seen = Object.keys(tags).filter((k) => k.startsWith(cn + "/")).length;
        if (gone.length && items0 && gone.length <= Math.max(20, seen / 10)) {
          for (const k of gone) { const id = k.slice(cn.length + 1); await write(cn, id, undefined, true); delete tags[k]; }
        } else if (gone.length) note("sync: " + gone.length + " " + cn + " missing in OneDrive, kept on this phone", "");
      }
      await setMeta("etags", tags);
      // a new app password the owner set from the lock screen's "Forgot password?" (v271): this phone asks for it at its next start
      try { const pw = await g("GET", itemUrl(app + "/app-password.json"), null, "", tok);
        if (pw && pw.eTag !== meta.pwTag && window.__ssiLockAdopt) { const o = JSON.parse((await (await download(pw, tok)).text()).replace(/^\uFEFF/, "")); window.__ssiLockAdopt(o.lockHash, o.setAt); await setMeta("pwTag", pw.eTag); } } catch (e) { /* next sync */ }
      // the phone's small problem log (6-Dec-2026): copied to app/diag-<phone>.txt when it has new lines, so a problem can be traced from the PC
      try { const D = window.__ssiDiag; if (D && D.at() > (meta.diagSent || 0)) { const t = D.text(); if (t) { await upload(cfg().entriesFolder + "/app/diag-" + String(me.id || "phone").replace(/[^A-Za-z0-9_-]/g, "") + ".txt", t, tok, "text/plain"); await setMeta("diagSent", D.at()); } } } catch (e) { /* next sync */ }
      // 3. who keeps the records, then fresh data from Excel
      const H = window.__ssiHooks;
      if (H && H.ready()) {
        try { await tallyFill(H); } catch (e) { /* next sync */ }
        try { await lightCheck(tok); } catch (e) { /* not there yet */ }
        const rec = await readRecords(tok), appMode = !!rec && rec.mode === "app";
        if (appMode && rec.base && (rec.base !== meta.baseName || (H.baseBad && H.baseBad()))) {
          setStatus("Getting the app's records from OneDrive…", "");
          // newest good base: the one records.json names, else the newest earlier one that has lots in it (3-Dec-2026)
          const names = [rec.base].concat(((await listFolder(app + "/base", tok).catch(() => [])) || []).filter((it) => it.file && /^base-.*\.sqlite$/.test(it.name) && it.name !== rec.base).map((it) => it.name).sort().reverse());
          let got = null, gotName = "";
          for (const nm of names) { const bi = await g("GET", itemUrl(app + "/base/" + nm), null, "", tok).catch(() => null); if (!bi) continue;
            const by = new Uint8Array(await (await download(bi, tok)).arrayBuffer()); if (H.bytesBad && H.bytesBad(by)) continue; got = by; gotName = nm; break; }
          if (!got) throw new Error("No good records file found in OneDrive (" + rec.base + ")");
          if (gotName !== rec.base) { await setMeta("recTag", undefined); const again = await readRecords(tok);
            if (again && again.mode === "app") await g("PUT", itemUrl(app + "/records.json") + ":/content", JSON.stringify(Object.assign({}, again, { base: gotName, repaired_at: new Date().toISOString(), repaired_from: rec.base })), "application/json", tok);
            await setMeta("recTag", undefined); }
          recLocal(true); await H.useBase(got); await tallyBack(H); rec.base = gotName;
          await setMeta("baseName", rec.base); await setMeta("dataTag", undefined);
        } else if (!appMode && recIsOn()) { recLocal(false); await setMeta("baseName", undefined); await setMeta("dataTag", undefined); }
        // app keeps the records: Tally's figures come from Excel's small file app/tally-data.json; the workbook is never downloaded (22-Nov-2026)
        let tj = null; if (appMode) { try { tj = await g("GET", itemUrl(app + "/tally-data.json"), null, "", tok); } catch (e) { tj = null; } }
        if (tj) {
          if (tj.eTag !== meta.tjTag) { setStatus("Reading Tally stock and prices…", "");
            const o = JSON.parse((await (await download(tj, tok)).text()).replace(/^\uFEFF/, ""));
            const summary = await H.tallyJson(o); await setMeta("tjTag", tj.eTag); await setMeta("tjObj", o); await setMeta("dataAt", new Date().toISOString()); await setMeta("dataSummary", summary); }
        } else {
        const [xi, di] = await Promise.all([g("GET", itemUrl(c.dataFolder + "/" + c.xlsm), null, "", tok), g("GET", itemUrl(c.dataFolder + "/" + c.db), null, "", tok)]);
        if (!xi || !di) setStatus("Excel files not found in OneDrive/" + c.dataFolder, "bad");
        else if (xi.eTag + "|" + di.eTag !== meta.dataTag) {
          setStatus(appMode ? "Reading Tally stock and prices from Excel…" : "Reading Excel data from OneDrive…", "");
          const [xb, dbb] = await Promise.all([(await download(xi, tok)).arrayBuffer(), (await download(di, tok)).arrayBuffer()]);
          const summary = appMode ? await H.tallyMerge(xb, dbb) : await H.autoUpdate(xb, dbb);
          await setMeta("dataTag", xi.eTag + "|" + di.eTag);
          await setMeta("dataAt", new Date().toISOString());
          await setMeta("dataSummary", summary);
        }
        }
        // 3b. app mode: once a day, close entries older than 3 days into a new base so phones replay less (at least 50)
        if (appMode && H.compact && !(H.baseBad && H.baseBad()) && Date.now() - Date.parse(rec.compacted_at || rec.since || 0) > 864e5) {
          const r = H.compact(new Date(Date.now() - 3 * 864e5).toISOString(), 50);
          if (r) {
            const now = new Date().toISOString(), name = "base-" + now.replace(/[-:]/g, "").slice(0, 15) + ".sqlite";
            await upload(app + "/base/" + name, r.bytes, tok, "application/octet-stream");
            await setMeta("recTag", undefined); const again = await readRecords(tok);
            if (again && again.mode === "app" && again.base === rec.base) {
              await g("PUT", itemUrl(app + "/records.json") + ":/content", JSON.stringify(Object.assign({}, again, { base: name, compacted_at: now, compacted_by: me.name || me.id, folded: (again.folded || 0) + r.n })), "application/json", tok);
              await setMeta("recTag", undefined); await setMeta("baseName", name); await H.useBase(r.bytes); await tallyBack(H);
              // keep the last three bases in OneDrive
              const olds = (await listFolder(app + "/base", tok)).filter((it) => it.file && /^base-.*\.sqlite$/.test(it.name)).sort((x, y) => y.name.localeCompare(x.name));
              for (const it of olds.slice(3)) await g("DELETE", itemUrl(app + "/base/" + it.name), null, "", tok);
            } else await g("DELETE", itemUrl(app + "/base/" + name), null, "", tok);
          }
        }
        // 4. pending entries as a file for Excel's Import from phone
        await csvOut(tok, H, rec, true);
        // what Excel's automatic import last did (excel-status.json, written by the workbook)
        try { const xs = await g("GET", itemUrl(c.entriesFolder + "/excel-status.json"), null, "", tok);
          if (xs && xs.eTag !== meta.xsTag) { await setMeta("excelStatus", await (await download(xs, tok)).json()); await setMeta("xsTag", xs.eTag); } } catch (e) { /* not set up yet */ }
        // the Tally helper on the PC (v264): once it posts in place of Excel ("live"), its last run is what matters, not Excel's
        try { const hs = await g("GET", itemUrl(c.entriesFolder + "/app/helper-out/helper-status.json"), null, "", tok);
          if (hs && hs.eTag !== meta.hsTag) { const o = JSON.parse((await (await download(hs, tok)).text()).replace(/^\uFEFF/, "")); await setMeta("helperSt", { mode: o.mode || "", at: o.at || "", tally: !!o.tally, open: !!o.company_open, warning: o.warning || "" }); await setMeta("hsTag", hs.eTag); } } catch (e) { /* no helper yet */ }
      }
      // 5. this phone's daily backup: <entries folder>/app/backups/<day>_<phone>_<name>.json, the last 30 kept per phone
      if (H && H.backupBody) {
        const day = new Date().toLocaleDateString("en-CA");
        if (meta.snapDay !== day) {
          const body = Object.assign(await H.backupBody(), { device, who: me.name || "" }), txt = JSON.stringify(body);
          await upload(app + "/backups/" + snapName(day), txt, tok);
          await setMeta("snapDay", day);
          try { localStorage.setItem("ssi-last-backup", body.made_at); } catch (e) {}
          const mine = (await listFolder(app + "/backups", tok)).filter((it) => it.file && snapParse(it.name) && snapParse(it.name).device === device).sort((a, b) => b.name.localeCompare(a.name));
          for (const it of mine.slice(30)) await g("DELETE", itemUrl(app + "/backups/" + it.name), null, "", tok);
        }
      }
      // 6. Hidelogic: copy to the server (owner, mirror mode); a problem there never stops the OneDrive sync
      if (HUB) { try { await hubMirror(H); } catch (e) { hubErr = e && e.message ? e.message : String(e); } }
      await setMeta("syncAt", new Date().toISOString());
      lastErr = "";
      setStatus("Synced " + hhmm(meta.syncAt) + " · " + waitingText() + (recIsOn() ? "records kept by the app · Tally stock " + (meta.dataAt ? hhmm(meta.dataAt) : "not read yet") + (meta.mirBehind ? " · Excel backup " + (meta.mirBehind.old ? meta.mirBehind.old + " entr" + (meta.mirBehind.old === 1 ? "y" : "ies") + " behind" : "up to date") : "") : "Excel data " + (meta.dataAt ? hhmm(meta.dataAt) : "not loaded yet") + xsText()), "ok");
      // Excel's 5-minute import stopped (24-Nov-2026 16:40 to 25-Nov 11:48: invoices waited for Tally): say it loudly, and tell the app
      const hl = meta.helperSt && meta.helperSt.mode === "live";
      if (hl) { const at = new Date(String(meta.helperSt.at).replace(" ", "T")), stale = !isNaN(at) && Date.now() - at > 30 * 60000;
        if (stale) setStatus("The Tally helper on the PC last ran at " + hhmm(at) + ": invoices and bills are not reaching Tally. Check that the office PC is on and awake.", "warn");
        else if (meta.helperSt.warning) setStatus(meta.helperSt.warning, "warn");
        if (H && H.excelStale) H.excelStale(stale ? at.toISOString() : "", "helper"); }
      else { const x = meta.excelStatus, at = x && x.at ? new Date(String(x.at).replace(" ", "T")) : null, stale = at && !isNaN(at) && x.on !== false && Date.now() - at > Math.max(30, 3 * (x.every || 5)) * 60000;
        if (stale) setStatus("Excel on the PC stopped at " + hhmm(at) + ": invoices and bills are not reaching Tally. On the PC close the production workbook and open it again.", "warn");
        if (H && H.excelStale) H.excelStale(stale ? at.toISOString() : ""); }
    } catch (e) {
      lastErr = e && e.message ? e.message : String(e);
      setStatus("Sync problem: " + lastErr + " · entries are safe on this phone", "bad", needLogin ? "signin" : "retry");
    }
    syncing = false;
    if (again) kick(500);
  }
  const xsText = () => { const x = meta.excelStatus; if (!x || !x.at) return ""; const old = Date.now() - new Date(x.at) > Math.max(30, 3 * (x.every || 5)) * 60000;
    return " · Excel " + (x.on === false ? "auto import off" : old ? "not checking (open since " + hhmm(x.at) + "?)" : "checked " + hhmm(x.at)); };
  const waitingText = () => { const k = Object.keys(dirty()).length; return k ? k + " change" + (k > 1 ? "s" : "") + " waiting · " : ""; };
  const hhmm = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); };

  // ---------- small status bar + settings ----------
  let bar = null;
  let lastSt = { text: "Starting…", tone: "" };
  // the last finished sync (good or not) stays visible under "Syncing…" and the other in-progress lines (22-Nov-2026)
  let lastDone = (() => { try { return JSON.parse(localStorage.getItem("ssi-od-lastdone") || "null"); } catch (e) { return null; } })();
  const lastLine = () => (lastSt.tone === "" && lastDone ? "Last sync: " + lastDone.text : "");
  function setStatus(text, tone, action) {
    lastSt = { text, tone: tone || "" };
    if (tone === "ok" || tone === "bad") { lastDone = { text, tone, at: new Date().toISOString() }; try { localStorage.setItem("ssi-od-lastdone", JSON.stringify(lastDone)); } catch (e) {} }
    const ss = document.querySelector(".odset .odst"); if (ss) { ss.className = "odst odbar " + (tone || ""); ss.querySelector(".odt").textContent = text; const l = ss.querySelector(".odl"); if (l) l.textContent = lastLine(); }
    if (!bar) return;
    bar.className = "odbar " + (tone || "");
    bar.querySelector(".odt").textContent = text;
    { const l = bar.querySelector(".odl"); if (l) l.textContent = lastLine(); }
    const b = bar.querySelector(".oda");
    b.hidden = (syncing && !action) || (!configured() && !action);
    b.textContent = action === "signin" || action === "hub" ? "Sign in" : action === "retry" ? "Try again" : HUB && smOn ? "Sync now" : configured() ? (account ? "Sync now" : "Sign in") : "Set up";
    b.dataset.act = action || (HUB && smOn ? "sync" : configured() ? (account ? "sync" : "signin") : "settings");
    if (HUB && smOn) b.hidden = syncing && !action;
    // OneDrive lives in Menu > Settings > OneDrive (21-Nov-2026); the line under the top bar shows only when the user has to sign in or set up
    bar.hidden = !(b.dataset.act === "signin" || b.dataset.act === "settings" || b.dataset.act === "hub");
  }
  function ui() {
    const css = document.createElement("style");
    css.textContent = `.odbar{display:flex;gap:8px;align-items:center;justify-content:space-between;font-size:12px;line-height:1.3;padding:6px 0 0;margin-top:6px;border-top:1px solid var(--line,#d5dde2);color:var(--muted,#5b6b74)}
.odbar.ok .odt::before{content:"● ";color:#2e9d4a}.odbar.warn .odt::before{content:"● ";color:#b26a00}.odbar.bad .odt::before{content:"● ";color:#c62828}
.odbar .odb{display:flex;gap:6px;flex:none}.odl{display:block;font-size:11px;opacity:.8;margin-top:2px}.odl:empty{display:none}
.odbar button{font:inherit;font-weight:600;border:1px solid var(--line,#c9d3d9);background:var(--surface,#fff);color:var(--ink,#15232b);border-radius:8px;padding:4px 10px}
.odset{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center;z-index:9999}.odset form{background:var(--surface,#fff);color:var(--ink,#15232b);width:100%;max-width:520px;border-radius:14px 14px 0 0;padding:16px;padding-bottom:calc(16px + env(safe-area-inset-bottom,0px));display:grid;gap:10px;font-size:14px;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;box-sizing:border-box}.pdfbox{max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box}
.odset label{display:grid;gap:4px}.odset input{font:inherit;padding:8px;background:var(--bg,#fff);color:var(--ink,#15232b);border:1px solid var(--line,#c9d3d9);border-radius:8px}.odset .row2{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;position:sticky;bottom:-16px;margin:0 -16px -16px;padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px));background:var(--surface,#fff);border-top:1px solid var(--line,#c9d3d9)}
.odup{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9998;display:flex;gap:10px;align-items:center;justify-content:space-between;background:#0f3b4c;color:#fff;border-radius:12px;padding:10px 14px;font-size:14px}.odup button{font:inherit;font-weight:700;border:0;border-radius:8px;padding:6px 12px}`;
    document.head.appendChild(css);
    bar = document.createElement("div"); bar.className = "odbar"; bar.setAttribute("role", "status");
    bar.innerHTML = `<span><span class="odt">Starting…</span><span class="odl"></span></span><span class="odb"><button class="oda" type="button"></button><button class="ods" type="button" aria-label="OneDrive settings">⚙</button></span>`;
    const head = document.querySelector("header") || document.body.firstElementChild;
    head ? head.appendChild(bar) : document.body.prepend(bar);
    bar.querySelector(".oda").onclick = (e) => { const a = e.target.dataset.act; if (a === "hub") location.assign("/"); else if (a === "signin") signIn(); else if (a === "settings") settings(); else sync("button"); };
    bar.querySelector(".ods").onclick = settings;
  }
  // settings(only): the whole form, or one part of it ("account", "files", "docs", "tally") when opened from the app's Settings pages (1-Dec-2026)
  function settings(only) {
    const c = cfg(), G = (g, h) => (!only || only === g ? h : ""), w = document.createElement("div"); w.className = "odset";
    const f = (k, label, hint) => `<label>${label}<input name="${k}" value="${String(c[k] || "").replace(/"/g, "&quot;")}"${hint ? ` placeholder="${hint}"` : ""}></label>`;
    const act = bar ? bar.querySelector(".oda").dataset.act : "";
    w.innerHTML = `<form><span style="font-size:12px;color:var(--muted,#567)">${window.__ssiVersion ? window.__ssiVersion().replace(/</g, "&lt;") : ""}</span><strong>${({ files: "Excel files and phone entries", docs: "PDF folders", tally: "Tally files folder", account: "OneDrive sign-in" })[only] || "OneDrive"}</strong>
      ${G("account", `<div class="odst odbar ${lastSt.tone}" style="margin:0;padding:0;border:0"><span><span class="odt">${String(lastSt.text).replace(/</g, "&lt;")}</span><span class="odl">${lastLine().replace(/</g, "&lt;")}</span></span>${configured() ? `<button type="button" data-x="act">${act === "signin" ? "Sign in" : account ? "Sync now" : "Sign in"}</button>` : ""}</div>`)}
      ${G("account", account ? `<span>Signed in as ${(me.name || "").replace(/</g, "&lt;")}</span>` : "")}
      ${G("account", HUB && !smOn ? `<span style="font-size:13px">Hidelogic: ${hubUser ? "signed in as " + String(hubUser.user.name || hubUser.user.email).replace(/</g, "&lt;") + (hubUser.user.owner ? " · " + (meta.hubAt ? (meta.hubN || 0) + " records copied " + hhmm(meta.hubAt) : "not copied yet") : " (only the owner's phone copies for now)") : `<a href="/">sign in to Hidelogic</a>`}${hubErr ? ` · <span style="color:#b45309">${String(hubErr).replace(/</g, "&lt;")}</span>` : ""}</span>` : "")}
      ${G("account", HUB && smOn ? `<span style="font-size:13px">Records are kept on Hidelogic${hubUser ? " · signed in as " + String(hubUser.user.name || hubUser.user.email).replace(/</g, "&lt;") : ` · <a href="/">sign in to Hidelogic</a>`}${Object.keys(dirty()).length ? " · " + Object.keys(dirty()).length + " change(s) waiting to be sent" : " · nothing waiting"}${(meta.hubRefused || []).length ? "<br>Not allowed by the owner's choices (the phone went back to the server's copy):<br>" + meta.hubRefused.slice(-5).reverse().map((x) => "· " + hhmm(x.at) + " " + String(x.why).replace(/&/g, "&amp;").replace(/</g, "&lt;")).join("<br>") : ""}${hubErr ? `<br><span style="color:#b45309">${String(hubErr).replace(/</g, "&lt;")}</span>` : ""}</span>` : "")}
      ${G("account", f("userName", "Your name (shown on entries)"))}
      ${G("files", f("dataFolder", "Folder with the Excel workbook and database", "SSI/PRODUCTION/Leather/PROCESSES/2025-26") + f("xlsm", "Workbook file name") + f("db", "Database file name"))}
      ${G("files", f("entriesFolder", "Phone entries folder (the app puts entries here; Excel imports them on its own)", "SSI/PRODUCTION/Phone entries"))}
      ${G("docs", f("pdfFolder", "PDF folder (every PDF made in the app is saved here)", c.dataFolder || "SSI/PRODUCTION/Leather/PROCESSES/2025-26") + f("invoiceFolder", "Invoice PDF folder (empty = the PDF folder above)", ""))}
      ${G("tally", f("tallyFolder", "Tally files folder (Excel's XML DATA; Excel sends files from here to Tally)", TALLY_DIR0))}
      ${G("docs", `<label style="display:flex;flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="pdfAutoOn" ${c.pdfAuto === "off" ? "" : "checked"} style="width:auto"> For PDFs, show the PDF box</label>
      <span style="font-size:12px;color:var(--muted,#567);margin-top:-6px">Ticked: every PDF button opens a box where you can <b>Preview</b> the PDF without saving, change its name, save it to OneDrive, share or download it. Unticked: the PDF goes straight to Share, with no box and no preview.</span>`)}
      ${G("account", f("syncMinutes", "Check OneDrive every (minutes, while the app is open)", "2"))}
      ${G("account", (() => { const x = meta.excelStatus; if (!x || !x.at) return `<span style="font-size:12px;color:var(--muted,#567)">Excel's automatic import has not reported yet.</span>`;
        const e = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
        return `<span style="font-size:12px;color:var(--muted,#567)">Excel automatic import: ${x.on === false ? "off" : "every " + e(x.every) + " min"} · last look ${e(hhmm(x.at))}${x.imported ? " · imported " + e(x.imported) : ""}${x.report ? "<br>" + e(x.report).replace(/\n/g, "<br>") : ""}</span>`; })())}
      ${G("account", `<details><summary>Advanced</summary>${f("clientId", "App (client) ID")}${f("authority", "Sign-in authority")}</details>`)}
      <span class="row2">${G("account", `<button type="button" data-x="upd">Check for updates</button>${account ? `<button type="button" data-x="out">Sign out</button>` : ""}`)}<button type="button" data-x="cancel">Cancel</button><button type="submit">Save</button></span></form>`;
    document.body.appendChild(w);
    w.onclick = (e) => { const x = e.target.dataset && e.target.dataset.x; if (e.target === w || x === "cancel") w.remove(); if (x === "out") signOut(); if (x === "act") { if (account && !needLogin) sync("button"); else { w.remove(); signIn(); } } if (x === "upd" && window.__ssiCheckUpdate) { e.target.disabled = true; e.target.textContent = "Checking…"; window.__ssiCheckUpdate().then((r) => { e.target.textContent = r; }); } };
    w.querySelector("form").onsubmit = (e) => {
      e.preventDefault(); const o = only ? Object.assign({}, lsGet(LSK, {})) : {};
      if (only) { new FormData(e.target).forEach((v, k) => { delete o[k]; }); if (e.target.pdfAutoOn) delete o.pdfAuto; } // a part of the form only changes its own settings
      new FormData(e.target).forEach((v, k) => { if (k === "pdfAutoOn") return; v = String(v).trim(); if (v !== String(CFG0[k] || "")) o[k] = v; });
      if (e.target.pdfAutoOn && !e.target.pdfAutoOn.checked) o.pdfAuto = "off";
      const save = () => { lsSet(LSK, o); w.remove(); setMeta("dataTag", undefined).then(() => location.reload()); };
      const trim = (x) => String(x || "").replace(/^\/+|\/+$/g, "");
      // a new phone entries folder: check it is there and that Excel looks in it, or entries would wait unseen; a new PDF folder: check it is there
      const nf = trim(o.entriesFolder ?? CFG0.entriesFolder), pf = trim(o.pdfFolder ?? CFG0.pdfFolder ?? ""), vf = trim(o.invoiceFolder ?? CFG0.invoiceFolder ?? "");
      if (o.entriesFolder !== undefined) o.entriesFolder = nf;
      if (o.pdfFolder !== undefined) o.pdfFolder = pf;
      if (o.invoiceFolder !== undefined) o.invoiceFolder = vf;
      if (vf === "" && cfg().invoiceFolder) o.invoiceFolder = "";
      const chkE = nf !== trim(cfg().entriesFolder), chkP = !!pf && pf !== trim(cfg().pdfFolder), chkV = !!vf && vf !== trim(cfg().invoiceFolder);
      if (!account || (!chkE && !chkP && !chkV)) return save();
      const say = w.querySelector(".odfolder") || w.querySelector("form").appendChild(Object.assign(document.createElement("span"), { className: "odfolder" }));
      say.style.cssText = "font-size:13px;color:#b45309"; say.textContent = "Checking the folder in OneDrive…";
      (async () => {
        let msg = "";
        try { const tok = await token(); if (!tok) throw new Error("Sign in to OneDrive first.");
          if (chkE) { if (!nf || !(await g("GET", itemUrl(nf), null, "", tok))) msg = "There is no folder '" + nf + "' in your OneDrive.";
            else if (!(await g("GET", itemUrl(nf + "/excel-status.json"), null, "", tok))) msg = "Excel has not looked in '" + nf + "' yet. In Excel run SetPhoneEntriesFolder and pick the same folder, or entries will wait there unseen."; }
          if (!msg && chkP && !(await g("GET", itemUrl(pf), null, "", tok))) msg = "There is no folder '" + pf + "' in your OneDrive for the PDFs (it will be made when the first PDF is saved).";
          if (!msg && chkV && !(await g("GET", itemUrl(vf), null, "", tok))) msg = "There is no folder '" + vf + "' in your OneDrive for the invoices (it will be made when the first invoice is saved).";
        } catch (x) { msg = "Could not check the folder: " + (x.message || x); }
        if (!msg) return save();
        const key = nf + "|" + pf + "|" + vf; if (say.dataset.sure === key) return save();
        say.dataset.sure = key; say.textContent = msg + " Tap Save again to use it anyway.";
      })();
    };
  }

  // ---------- app updates ----------
  function updates() {
    if (!("serviceWorker" in navigator)) return;
    window.__ssiCheckUpdate = async () => {
      if (!navigator.onLine) return "No internet. Try again when online.";
      try {
        const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return "Could not check.";
        await reg.update();
        const wk = reg.waiting || reg.installing;
        if (!wk) return "You have the latest version.";
        if (wk.state !== "installed") await new Promise((ok) => { const f = () => { if (wk.state === "installed" || wk.state === "redundant") { wk.removeEventListener("statechange", f); ok(); } }; wk.addEventListener("statechange", f); setTimeout(ok, 20000); });
        if (reg.waiting) { wk.postMessage("skip"); return "New version found. Updating…"; }
        return "You have the latest version.";
      } catch (e) { return "Could not check: " + (e.message || e); }
    };
    navigator.serviceWorker.register("sw.js").then((reg) => {
      const offer = (wk) => {
        if (document.querySelector(".odup")) return;
        const d = document.createElement("div"); d.className = "odup"; d.setAttribute("role", "status");
        d.innerHTML = `<span>A new version of the app is ready.</span><button type="button">Update</button>`;
        d.querySelector("button").onclick = () => { wk.postMessage("skip"); d.querySelector("button").disabled = true; };
        document.body.appendChild(d);
      };
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener("updatefound", () => { const wk = reg.installing; wk && wk.addEventListener("statechange", () => { if (wk.state === "installed" && navigator.serviceWorker.controller) offer(wk); }); });
      setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }

  // ---------- start ----------
  updates();
  window.__ssiSync = { sync: () => sync("manual"), state: () => ({ meta, dirty: dirty(), account: !!account, me, hub: HUB ? { user: hubUser, err: hubErr, onServer: smOn } : null }), hubMirror: () => hubMirror(window.__ssiHooks) };
  document.addEventListener("DOMContentLoaded", async () => {
    ui();
    await ready;
    try { await initAuth(); } catch (e) { setStatus("Sign-in could not start: " + (e.message || e), "bad"); }
    smIdentity();   // records on Hidelogic: entries are signed with the Hidelogic person, also when the phone opens without internet
    if (HUB) { try { await hubMe(); } catch (e) { hubErr = "Hidelogic not reachable"; } }
    const waitApp = () => new Promise((ok) => { const t0 = Date.now(), tick = () => (window.__ssiHooks && window.__ssiHooks.ready()) || Date.now() - t0 > 15000 ? ok() : setTimeout(tick, 200); tick(); });
    await waitApp();
    sync("start");
    window.addEventListener("online", () => kick(300));
    window.addEventListener("offline", () => sync("offline"));
    // leaving the app (home button, screen off): send what is waiting at once, before the phone pauses the app
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(300); else if (Object.keys(dirty()).length) { clearTimeout(kickT); sync("leave"); } });
    const every = Math.min(60, Math.max(1, Number(cfg().syncMinutes) || 2));
    setInterval(() => { if (document.visibilityState === "visible") sync("timer"); }, every * 60 * 1000);
  });
})();
