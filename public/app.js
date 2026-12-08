// SSI Attendance app (Dec 2026). Owner: everything. Supervisor: marking only — the server enforces the same.
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rs = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const hm = (m) => { m = Math.round(m || 0); const s = m < 0 ? "−" : ""; m = Math.abs(m); return s + Math.floor(m / 60) + "h " + String(m % 60).padStart(2, "0") + "m"; };
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const addDays = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };
  const nice = (s) => new Date(s + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const niceY = (s) => new Date(s + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  const st = { user: null, tab: "day", day: null, today: null, payType: "weekly", payDate: null, company: "", cache: {} };

  // ---------------------------------------------------------------- talking to the server
  const QKEY = "ssi-att-queue";
  const queue = () => { try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch (e) { return []; } };
  const setQueue = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) { /* full */ } };
  async function api(a, body, params) {
    const url = "api/?a=" + a + (params ? "&" + new URLSearchParams(params) : "");
    const opt = body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "X-SSI": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const r = await fetch(url, opt);
    let j; try { j = await r.json(); } catch (e) { j = { error: "No proper answer from the server (" + r.status + ")" }; }
    if (r.status === 401 && !["login", "password", "setup", "setup_confirm"].includes(a)) { st.user = null; render(); }
    if (!r.ok || j.error) { const e = new Error(j.error || "Error " + r.status); e.status = r.status; throw e; }
    return j;
  }
  // marks and pieces made without signal wait on the phone and go when the connection is back
  async function send(a, body) {
    try { return await api(a, body); }
    catch (e) {
      if (e instanceof TypeError || e.status === undefined) { const q = queue(); q.push({ a, body, at: Date.now(), u: st.user && st.user.id }); setQueue(q); showQueue(); toast("No connection: saved on this phone, will send by itself"); return { queued: true }; }
      throw e;
    }
  }
  let flushing = false;
  async function flush() {
    if (flushing) return; const q = queue(); if (!q.length) return; flushing = true;
    try {
      while (q.length) {
        if (!st.user || q[0].u !== st.user.id) { q.shift(); setQueue(q); continue; }   // only the person who made a change sends it
        try { await api(q[0].a, q[0].body); q.shift(); setQueue(q); }
        catch (e) { if (e instanceof TypeError || e.status === undefined) break; toast("Not sent: " + e.message, true); q.shift(); setQueue(q); }
      }
    } finally { flushing = false; showQueue(); }
    if (!q.length && st.tab === "day") viewDay();
  }
  function showQueue() { const n = queue().length, b = $("#qbar"); if (b) { b.hidden = !n; b.textContent = n ? n + " change" + (n > 1 ? "s" : "") + " waiting for a connection" : ""; } }
  addEventListener("online", flush); setInterval(flush, 30000);

  let toastT;
  function toast(msg, err) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, err ? 6000 : 2500); }
  const main = () => $("#main");
  const busy = (b, on) => { if (b) b.disabled = on; };

  // ---------------------------------------------------------------- start
  async function start() {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    try { const m = await api("me"); st.user = m.user; st.today = m.today; st.day = st.day || m.today; st.payDate = st.payDate || m.today; st.company = m.company; st.setup = m.setup_needed; }
    catch (e) { main().innerHTML = '<div class="card"><b>Cannot reach the server.</b><p class="muted">' + esc(e.message) + '</p><button id="retry">Try again</button></div>'; $("#retry").onclick = start; return; }
    const h = location.hash.match(/day=(\d{4}-\d{2}-\d{2})/); if (h) { st.day = h[1]; st.tab = "day"; }
    render(); flush();
  }
  function render() {
    $("#who").textContent = st.user ? st.user.name + (st.user.role === "owner" ? "" : " · supervisor") : "";
    if (st.company) $("#brand").textContent = st.company + " · Attendance";
    if (!st.user) { $("#nav").hidden = true; return st.setup ? viewSetup() : viewLogin(); }
    const tabs = st.user.role === "owner" ? [["day", "Today"], ["workers", "Workers"], ["pay", "Pay"], ["advances", "Advances"], ["more", "More"]] : [["day", "Today"], ["more", "More"]];
    if (!tabs.some((t) => t[0] === st.tab)) st.tab = "day";
    $("#nav").hidden = false;
    $("#nav").innerHTML = tabs.map((t) => '<button data-tab="' + t[0] + '" class="' + (st.tab === t[0] ? "on" : "") + '">' + t[1] + "</button>").join("");
    ({ day: viewDay, workers: viewWorkers, pay: viewPay, advances: viewAdvances, more: viewMore })[st.tab]();
  }
  document.addEventListener("click", (e) => { const t = e.target.closest("[data-tab]"); if (t) { st.tab = t.dataset.tab; render(); scrollTo(0, 0); } });

  // ---------------------------------------------------------------- first-time setup (owner)
  function viewSetup() {
    main().innerHTML = '<div class="card"><h2>Set up the owner login</h2><p class="muted small">Use the setup code you were given. This is done once.</p>' +
      '<label>Setup code</label><input id="s-code" autocomplete="off">' +
      '<label>Your name</label><input id="s-name" autocomplete="name"><label>User name (for signing in)</label><input id="s-user" autocapitalize="none" autocomplete="username">' +
      '<label>Password (10 or more characters, letters and numbers)</label><input id="s-pw" type="password" autocomplete="new-password">' +
      '<label>Password again</label><input id="s-pw2" type="password" autocomplete="new-password"><p><button id="s-go">Next</button></p></div>';
    $("#s-go").onclick = async (ev) => {
      if ($("#s-pw").value !== $("#s-pw2").value) return toast("The two passwords are different", true);
      busy(ev.target, true);
      try {
        const r = await api("setup", { code: $("#s-code").value, name: $("#s-name").value, username: $("#s-user").value, password: $("#s-pw").value });
        const code = $("#s-code").value; let qr = "";
        try { const q = qrcode(0, "M"); q.addData(r.uri); q.make(); qr = q.createImgTag(5, 8); } catch (x) { qr = ""; }
        main().innerHTML = '<div class="card"><h2>Second step: authenticator app</h2><p>Install <b>Google Authenticator</b> (or Microsoft Authenticator) on your phone. Add an account by scanning this code, or tap the link on this phone.</p>' +
          '<div class="qr">' + qr + '</div><p><a href="' + esc(r.uri) + '">Open in authenticator app</a></p><p class="small muted">Or type this key: <b>' + esc(r.secret.replace(/(.{4})/g, "$1 ")) + "</b></p>" +
          '<label>Type the 6-digit code the app shows</label><input id="s-t" inputmode="numeric" maxlength="6" autocomplete="one-time-code"><p><button id="s-ok">Finish</button></p></div>';
        $("#s-ok").onclick = async (e2) => {
          busy(e2.target, true);
          try {
            const c = await api("setup_confirm", { code, totp: $("#s-t").value });
            main().innerHTML = '<div class="card"><h2>Done. Keep these spare codes safe</h2><p>If your phone is lost, each code below lets you sign in <b>once</b> instead of the 6-digit code. Write them down or print this page and keep it somewhere safe.</p><div class="codes">' +
              c.recovery_codes.map(esc).join("<br>") + '</div><p class="row"><button class="alt" id="s-print">Print</button><button id="s-cont">I have saved them</button></p></div>';
            $("#s-print").onclick = () => print();
            $("#s-cont").onclick = start;
          } catch (x) { toast(x.message, true); busy(e2.target, false); }
        };
      } catch (x) { toast(x.message, true); busy(ev.target, false); }
    };
  }

  // ---------------------------------------------------------------- sign in
  function viewLogin() {
    main().innerHTML = '<div class="card"><h2>Sign in</h2><label>User name</label><input id="l-user" autocapitalize="none" autocomplete="username">' +
      '<label>Password</label><input id="l-pw" type="password" autocomplete="current-password">' +
      '<div id="l-tb" hidden><label>6-digit code from your authenticator app (or a spare code)</label><input id="l-t" inputmode="numeric" autocomplete="one-time-code"></div>' +
      '<p><button id="l-go">Sign in</button></p></div>';
    const go = async () => {
      const b = $("#l-go"); busy(b, true);
      try {
        const body = { username: $("#l-user").value, password: $("#l-pw").value }; if (!$("#l-tb").hidden) body.totp = $("#l-t").value;
        const r = await api("login", body);
        if (r.need_totp) { $("#l-tb").hidden = false; $("#l-t").focus(); busy(b, false); return; }
        start();
      } catch (x) { toast(x.message, true); busy(b, false); }
    };
    $("#l-go").onclick = go; main().addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  }

  // ---------------------------------------------------------------- today: marking
  async function viewDay() {
    const d = st.day;
    let r; try { r = await api("day", undefined, { d }); } catch (e) { main().innerHTML = '<div class="card prob">' + esc(e.message) + "</div>"; return; }
    st.cache.day = r;
    const owner = st.user.role === "owner";
    const unmarked = r.workers.filter((w) => !w.mark).length;
    let h = '<div id="qbar" class="queue" hidden></div><div class="daybar"><button class="alt" data-dd="-1">‹</button><input type="date" id="d-pick" value="' + d + '" max="' + st.today + '"><button class="alt" data-dd="1"' + (d >= st.today ? " disabled" : "") + '>›</button>' + (d !== st.today ? '<button class="lnk" data-dd="0">Today</button>' : "") + "</div>";
    h += "<h2>" + esc(nice(d)) + "</h2>";
    if (r.off) h += '<div class="off">' + (r.holiday ? "Holiday: " + esc(r.holiday) : "Weekly off") + ". Mark only those who came; their hours are paid extra.</div>";
    if (!r.editable) h += '<div class="off">This day is more than a week old. Only the owner can change it.</div>';
    if (r.editable && unmarked && !r.off) h += '<p><button id="d-all">Mark the other ' + unmarked + " present at duty time</button></p>";
    if (!r.workers.length) h += '<div class="card muted">No workers yet.' + (owner ? " Add them under Workers." : "") + "</div>";
    for (const w of r.workers) {
      const m = w.mark || {}; const s = m.status || "";
      const piece = w.pay_type === "piece";
      h += '<div class="card" data-w="' + w.id + '"><div class="row"><span class="wname grow">' + esc(w.name) + (w.dept ? ' <span class="tag">' + esc(w.dept) + "</span>" : "") + (piece ? ' <span class="tag">pieces</span>' : "") + '</span><span class="saved" data-saved></span></div>';
      h += '<div class="row"><span class="seg">' + ["P", "A", "L"].map((x) => '<button data-st="' + x + '" class="' + x + (s === x ? " on" : "") + '"' + (r.editable ? "" : " disabled") + ">" + ({ P: "Present", A: "Absent", L: "Leave" })[x] + "</button>").join("") + "</span></div>";
      if (s === "P" && !piece) {
        h += '<div class="row"><label class="inl">In <input type="time" data-in value="' + esc(m.in_time || "") + '"' + (r.editable ? "" : " disabled") + '></label><label class="inl">Out <input type="time" data-out value="' + esc(m.out_time || "") + '"' + (r.editable ? "" : " disabled") + "></label></div>";
        const mm = (t) => { const x = /^(\d\d):(\d\d)/.exec(t || ""); return x ? +x[1] * 60 + +x[2] : null; };
        const a0 = mm(m.in_time), b0 = mm(m.out_time), ds = mm(w.duty_start || r.duty_start), de = mm(w.duty_end || r.duty_end);
        if (a0 != null && b0 != null) { let span = b0 - a0; if (span < 0) span += 1440; const wk = span >= 300 ? span - r.lunch : span; let duty = de - ds; if (duty <= 0) duty += 1440; duty -= r.lunch; const df = wk - duty;
          h += '<div class="small">' + hm(wk) + " worked" + (r.off ? " · paid extra (day off)" : df > 0 ? ' · <span class="tag ok">' + hm(df) + " extra</span>" : df < 0 ? ' · <span class="tag warn">' + hm(-df) + " short</span>" : " · full duty") + "</div>"; }
        else h += '<div class="small prob">' + (a0 == null ? "In" : "Out") + " time missing</div>";
      }
      if (s) h += '<input data-note placeholder="Note (optional)" value="' + esc(m.note || "") + '"' + (r.editable ? "" : " disabled") + ">";
      if (piece) {
        const ps = r.pieces.filter((p) => p.worker_id === w.id);
        h += '<div class="small">' + ps.map((p) => esc(p.job) + ": <b>" + esc(+p.qty) + "</b>" + (r.editable ? ' <button class="lnk" data-pdel="' + p.id + '">remove</button>' : "")).join("<br>") + "</div>";
        if (r.editable && r.jobs.length) h += '<div class="row"><select data-job class="grow">' + r.jobs.map((j) => '<option value="' + j.id + '">' + esc(j.name) + "</option>").join("") + '</select><input data-qty type="number" min="0" step="1" placeholder="Pieces" class="inl"><button data-padd>Add</button></div>';
        else if (r.editable) h += '<p class="small muted">No jobs set up yet' + (owner ? " (Workers › Jobs)." : ".") + "</p>";
      }
      if (m.marked_by && r.names[m.marked_by]) h += '<div class="small muted">by ' + esc(r.names[m.marked_by]) + "</div>";
      h += "</div>";
    }
    main().innerHTML = h; showQueue();
    $("#d-pick").onchange = (e) => { if (e.target.value) { st.day = e.target.value > st.today ? st.today : e.target.value; viewDay(); } };
    main().querySelectorAll("[data-dd]").forEach((b) => b.onclick = () => { const n = +b.dataset.dd; st.day = n === 0 ? st.today : addDays(st.day, n); if (st.day > st.today) st.day = st.today; viewDay(); });
    const all = $("#d-all"); if (all) all.onclick = async () => { busy(all, true); try { const x = await send("mark_all", { d }); if (!x.queued) toast(x.marked + " marked present"); viewDay(); } catch (e) { toast(e.message, true); busy(all, false); } };
    main().querySelectorAll("[data-w]").forEach((card) => {
      const wid = +card.dataset.w, w = r.workers.find((x) => x.id === wid);
      const save = async (status) => {
        const body = { d, worker_id: wid, status, in_time: card.querySelector("[data-in]") ? card.querySelector("[data-in]").value : "", out_time: card.querySelector("[data-out]") ? card.querySelector("[data-out]").value : "", note: card.querySelector("[data-note]") ? card.querySelector("[data-note]").value : "" };
        if (status === "P" && w.pay_type !== "piece" && !body.in_time && !(w.mark && w.mark.status === "P")) { body.in_time = w.duty_start || r.duty_start; body.out_time = w.duty_end || r.duty_end; }
        try { const x = await send("mark", body); const sv = card.querySelector("[data-saved]"); if (sv) sv.textContent = x.queued ? "waiting to send" : "saved ✓"; return x; } catch (e) { toast(e.message, true); }
      };
      card.querySelectorAll("[data-st]").forEach((b) => b.onclick = async () => { const now = w.mark && w.mark.status; const ns = now === b.dataset.st ? "" : b.dataset.st; await save(ns); viewDay(); });
      card.querySelectorAll("[data-in],[data-out],[data-note]").forEach((i) => i.onchange = () => save((w.mark && w.mark.status) || "P"));
      card.querySelectorAll("[data-pdel]").forEach((b) => b.onclick = async () => { try { await api("piece_del", { id: +b.dataset.pdel }); viewDay(); } catch (e) { toast(e.message, true); } });
      const pa = card.querySelector("[data-padd]");
      if (pa) pa.onclick = async () => { const q = card.querySelector("[data-qty]").value; if (!(+q > 0)) return toast("How many pieces?", true); busy(pa, true); try { await send("piece_add", { d, worker_id: wid, job_id: +card.querySelector("[data-job]").value, qty: +q }); viewDay(); } catch (e) { toast(e.message, true); busy(pa, false); } };
    });
  }

  // ---------------------------------------------------------------- workers (owner)
  async function viewWorkers() {
    let r; try { r = await api("workers"); } catch (e) { main().innerHTML = '<div class="card prob">' + esc(e.message) + "</div>"; return; }
    st.cache.workers = r;
    const owed = {}; r.owed.forEach((o) => { owed[o.worker_id] = +o.owed; });
    let h = '<div class="row"><h2 class="grow">Workers</h2><button id="w-add">+ Add worker</button></div>';
    const pay = (w) => w.pay_type === "monthly" ? rs(w.monthly_salary) + " / month" : w.pay_type === "weekly" ? rs(w.day_wage) + " / day" : "piece rate";
    for (const w of r.workers) h += '<div class="card"><div class="row"><span class="wname grow">' + esc(w.name) + (w.active ? "" : ' <span class="tag bad">left</span>') + '</span><button class="lnk" data-cal="' + w.id + '">Calendar</button><button class="alt" data-edit="' + w.id + '">Edit</button></div><div class="small muted">' + esc([w.dept, pay(w), w.duty_start ? w.duty_start + "–" + w.duty_end : "", w.phone].filter(Boolean).join(" · ")) + (owed[w.id] > 0 ? ' · <span class="tag warn">advance owed ' + rs(owed[w.id]) + "</span>" : "") + "</div></div>";
    h += '<h3>Jobs for piece-rate work</h3><div class="card">' + (r.jobs.length ? r.jobs.map((j) => esc(j.name) + (j.active ? "" : " (not used)")).join(" · ") : '<span class="muted">None yet</span>') + '<div class="row"><input id="j-name" placeholder="New job, e.g. Setting" class="grow"><button id="j-add">Add job</button></div></div>';
    main().innerHTML = h;
    $("#w-add").onclick = () => workerForm(null, r);
    main().querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => workerForm(r.workers.find((w) => w.id === +b.dataset.edit), r));
    main().querySelectorAll("[data-cal]").forEach((b) => b.onclick = () => viewCalendar(+b.dataset.cal, st.today.slice(0, 7)));
    $("#j-add").onclick = async () => { try { await api("job_save", { name: $("#j-name").value }); viewWorkers(); } catch (e) { toast(e.message, true); } };
  }
  function workerForm(w, r) {
    w = w || { pay_type: "weekly", active: 1 };
    const rates = {}; r.rates.filter((x) => x.worker_id === w.id).forEach((x) => { rates[x.job_id] = x.rate; });
    main().innerHTML = '<div class="card"><h2>' + (w.id ? "Edit " + esc(w.name) : "New worker") + '</h2><div class="two"><div><label>Name</label><input id="f-name" value="' + esc(w.name || "") + '"></div><div><label>Phone</label><input id="f-phone" inputmode="tel" value="' + esc(w.phone || "") + '"></div>' +
      '<div><label>Department</label><input id="f-dept" value="' + esc(w.dept || "") + '" placeholder="e.g. Crusting, Finishing, Office"></div><div><label>Paid</label><select id="f-type">' + [["weekly", "Weekly (day wage, paid Saturday)"], ["monthly", "Monthly salary"], ["piece", "Piece rate (paid Saturday)"]].map((o) => '<option value="' + o[0] + '"' + (w.pay_type === o[0] ? " selected" : "") + ">" + o[1] + "</option>").join("") + "</select></div>" +
      '<div data-for="weekly"><label>Day wage (₹)</label><input id="f-wage" type="number" min="0" value="' + esc(w.day_wage || "") + '"></div><div data-for="monthly"><label>Monthly salary (₹)</label><input id="f-sal" type="number" min="0" value="' + esc(w.monthly_salary || "") + '"></div>' +
      '<div data-for="weekly monthly"><label>Own duty time (leave empty for the usual)</label><div class="row"><input id="f-ds" type="time" value="' + esc(w.duty_start || "") + '"> to <input id="f-de" type="time" value="' + esc(w.duty_end || "") + '"></div></div>' +
      '<div><label>Joined on</label><input id="f-join" type="date" value="' + esc(w.joined_on || "") + '"></div><div><label>Left on</label><input id="f-left" type="date" value="' + esc(w.left_on || "") + '"></div></div>' +
      '<div data-for="piece"><label>Rate per piece for each job (₹)</label>' + (r.jobs.length ? r.jobs.map((j) => '<div class="row"><span class="grow">' + esc(j.name) + '</span><input class="inl" type="number" step="0.01" min="0" data-rate="' + j.id + '" value="' + esc(rates[j.id] || "") + '"></div>').join("") : '<p class="muted small">Add jobs first (Workers page, at the bottom).</p>') + "</div>" +
      '<label><input type="checkbox" id="f-act"' + (w.active ? " checked" : "") + "> Still working here</label>" +
      '<p class="row"><button id="f-save">Save</button><button class="alt" id="f-cancel">Cancel</button></p></div>';
    const showFor = () => { const t = $("#f-type").value; main().querySelectorAll("[data-for]").forEach((x) => { x.hidden = !x.dataset.for.split(" ").includes(t); }); };
    $("#f-type").onchange = showFor; showFor();
    $("#f-cancel").onclick = viewWorkers;
    $("#f-save").onclick = async (ev) => {
      const b = { id: w.id || 0, name: $("#f-name").value, phone: $("#f-phone").value, dept: $("#f-dept").value, pay_type: $("#f-type").value, day_wage: $("#f-wage").value || 0, monthly_salary: $("#f-sal").value || 0,
        duty_start: $("#f-ds").value, duty_end: $("#f-de").value, joined_on: $("#f-join").value, left_on: $("#f-left").value, active: $("#f-act").checked ? 1 : 0, rates: {} };
      main().querySelectorAll("[data-rate]").forEach((i) => { if (i.value !== "") b.rates[i.dataset.rate] = +i.value; });
      busy(ev.target, true); try { await api("worker_save", b); toast("Saved"); viewWorkers(); } catch (e) { toast(e.message, true); busy(ev.target, false); }
    };
  }
  async function viewCalendar(id, month) {
    let r; try { r = await api("worker_month", undefined, { id, m: month }); } catch (e) { return toast(e.message, true); }
    const first = new Date(r.from + "T12:00:00"), days = +r.to.slice(8, 10), marks = {}; r.marks.forEach((m) => { marks[m.d] = m; });
    let h = '<div class="row noprint"><button class="alt" id="c-back">‹ Back</button><span class="grow"></span><button class="alt" data-m="-1">‹</button><b>' + first.toLocaleDateString("en-IN", { month: "long", year: "numeric" }) + '</b><button class="alt" data-m="1">›</button></div><h2>' + esc(r.worker.name) + '</h2><div class="cal">' + ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((x) => '<b class="small muted">' + x + "</b>").join("");
    for (let i = 0; i < first.getDay(); i++) h += "<span></span>";
    let p = 0, a = 0, l = 0;
    for (let i = 1; i <= days; i++) {
      const d = month + "-" + String(i).padStart(2, "0"), m = marks[d], off = new Date(d + "T12:00:00").getDay() === r.weekly_off || r.holidays[d];
      if (m) { if (m.status === "P") p++; else if (m.status === "A") a++; else l++; }
      h += '<div class="' + (off ? "o" : "") + '"><b>' + i + "</b>" + (m ? '<span class="' + m.status + '">' + ({ P: "Present", A: "Absent", L: "Leave" })[m.status] + "</span>" + (m.in_time ? "<br>" + esc(m.in_time) + "–" + esc(m.out_time || "?") : "") : off ? '<span class="muted">' + esc(r.holidays[d] || "off") + "</span>" : "") + "</div>";
    }
    h += '</div><p class="small">Present ' + p + " · Absent " + a + " · Leave " + l + "</p>";
    main().innerHTML = h;
    $("#c-back").onclick = () => render();
    main().querySelectorAll("[data-m]").forEach((b) => b.onclick = () => { const d = new Date(r.from + "T12:00:00"); d.setMonth(d.getMonth() + +b.dataset.m); viewCalendar(id, iso(d).slice(0, 7)); });
  }

  // ---------------------------------------------------------------- pay (owner)
  async function viewPay() {
    let r; try { r = await api("pay", undefined, { type: st.payType, d: st.payDate }); } catch (e) { main().innerHTML = '<div class="card prob">' + esc(e.message) + "</div>"; return; }
    const step = st.payType === "weekly" ? 7 : 31;
    let tot = 0, totNet = 0, h = '<div class="row noprint"><span class="seg"><button data-pt="weekly" class="' + (st.payType === "weekly" ? "on x" : "") + '">Weekly & pieces</button><button data-pt="monthly" class="' + (st.payType === "monthly" ? "on x" : "") + '">Monthly</button></span><span class="grow"></span><button class="alt" data-pp="-1">‹</button><button class="alt" data-pp="1">›</button></div>';
    h += "<h2>" + esc(st.company) + " · pay " + esc(niceY(r.from)) + " to " + esc(niceY(r.to)) + '</h2><p class="noprint row"><button class="alt" id="p-print">Print / PDF of this list</button><button class="alt" id="p-slips">Print slips</button></p>';
    for (const s of r.sheets) {
      tot += s.gross; totNet += s.paid ? +s.paid.net : s.net;
      h += '<div class="card slip"><div class="row"><span class="wname grow">' + esc(s.name) + ' <span class="tag">' + esc(s.pay_type) + "</span></span>" + (s.paid ? '<span class="tag ok">Paid ' + rs(s.paid.net) + " · " + esc(s.paid.method) + " · " + esc(nice(s.paid.paid_on)) + "</span>" : "") + "</div>";
      h += '<table><tbody>';
      if (s.pay_type === "piece") { s.pieces.forEach((p) => { h += "<tr><td>" + esc(p.job) + " " + p.qty + " × " + rs(p.rate) + '</td><td class="num">' + rs(p.amount) + "</td></tr>"; }); h += "<tr><td>Days present " + s.days_present + '</td><td class="num"></td></tr>'; }
      else {
        h += "<tr><td>Days present " + s.days_present + (s.days_absent ? " · absent " + s.days_absent : "") + (s.days_leave ? " · leave " + s.days_leave : "") + '</td><td class="num">' + rs(s.base) + "</td></tr>";
        if (s.balance_min > 0) h += "<tr><td>Overtime " + hm(s.balance_min) + " (after short days) at " + rs(s.hourly) + '/h</td><td class="num">' + rs(s.overtime) + "</td></tr>";
        if (s.balance_min < 0) h += "<tr><td>Short time " + hm(-s.balance_min) + " at " + rs(s.hourly) + '/h</td><td class="num">' + rs(s.short_cut) + "</td></tr>";
        if (s.off_extra) h += "<tr><td>Weekly off / holiday worked " + hm(s.off_days_worked_min) + '</td><td class="num">' + rs(s.off_extra) + "</td></tr>";
      }
      h += "<tr><th>Earned</th><th class=\"num\">" + rs(s.gross) + "</th></tr>";
      const cut = s.paid ? +s.paid.advance_cut : s.advance_cut;
      if (cut || s.advance_owed) h += "<tr><td>Advance taken back" + (s.advance_owed ? " (owed " + rs(s.advance_owed) + ")" : "") + '</td><td class="num">' + (s.paid ? "−" + rs(cut) : '<input class="inl noprint" type="number" min="0" data-cut="' + s.worker_id + '" value="' + cut + '"><span class="onlyprint">−' + rs(cut) + "</span>") + "</td></tr>";
      h += "<tr><th>To pay</th><th class=\"num\" data-net=\"" + s.worker_id + "\">" + rs(s.paid ? s.paid.net : s.net) + "</th></tr></tbody></table>";
      if (s.days_to_come) h += '<div class="small muted">' + s.days_to_come + " day" + (s.days_to_come > 1 ? "s" : "") + " of this period still to come</div>";
      if (s.checks && s.checks.length) h += '<div class="small warnc">Check: ' + s.checks.map((x) => esc(x.replace(/^(\d{4}-\d{2}-\d{2})/, (d) => nice(d)))).join("<br>") + "</div>";
      if (s.problems.length) h += '<div class="prob">' + s.problems.map((x) => esc(x.replace(/^(\d{4}-\d{2}-\d{2})/, (d) => nice(d)))).join("<br>") + "</div>";
      h += '<div class="row noprint">' + (s.paid ? '<button class="lnk" data-undo="' + s.paid.id + '">Undo paid</button>' : '<select class="inl" data-meth="' + s.worker_id + '"><option value="cash">Cash</option><option value="bank">Bank</option></select><input class="inl" type="date" data-on="' + s.worker_id + '" value="' + (st.today < r.to ? st.today : r.to) + '"><button data-paid="' + s.worker_id + '"' + (s.problems.length ? ' class="alt"' : "") + ">Mark paid</button>") + "</div></div>";
    }
    if (!r.sheets.length) h += '<div class="card muted">Nobody paid ' + st.payType + " in this period.</div>";
    else h += '<div class="card"><b>Total earned ' + rs(tot) + " · to pay " + rs(totNet) + "</b></div>";
    main().innerHTML = h;
    main().querySelectorAll("[data-pt]").forEach((b) => b.onclick = () => { st.payType = b.dataset.pt; viewPay(); });
    main().querySelectorAll("[data-pp]").forEach((b) => b.onclick = () => { st.payDate = addDays(b.dataset.pp < 0 ? r.from : r.to, +b.dataset.pp * (st.payType === "weekly" ? 1 : 1)); viewPay(); });
    $("#p-print").onclick = () => { document.body.classList.remove("slips"); print(); };
    $("#p-slips").onclick = () => { document.body.classList.add("slips"); print(); document.body.classList.remove("slips"); };
    main().querySelectorAll("[data-cut]").forEach((i) => i.oninput = () => { const s = r.sheets.find((x) => x.worker_id === +i.dataset.cut); const n = main().querySelector('[data-net="' + i.dataset.cut + '"]'); if (n) n.textContent = rs(Math.round(s.gross - (+i.value || 0))); });
    main().querySelectorAll("[data-paid]").forEach((b) => b.onclick = async () => {
      const id = +b.dataset.paid, s = r.sheets.find((x) => x.worker_id === id), ci = main().querySelector('[data-cut="' + id + '"]');
      const body = { worker_id: id, from: r.from, to: r.to, method: main().querySelector('[data-meth="' + id + '"]').value, paid_on: main().querySelector('[data-on="' + id + '"]').value, advance_cut: ci ? +ci.value || 0 : 0 };
      if (s.problems.length) { if (!confirm(s.name + ": " + s.problems.length + " day(s) still need fixing:\n" + s.problems.join("\n") + "\n\nMark paid anyway?")) return; body.ignore_problems = 1; }
      busy(b, true); try { const x = await api("pay_mark", body); toast(s.name + ": paid " + rs(x.net)); viewPay(); } catch (e) { toast(e.message, true); busy(b, false); }
    });
    main().querySelectorAll("[data-undo]").forEach((b) => b.onclick = async () => { if (!confirm("Undo this payment? The days become changeable again.")) return; try { await api("pay_undo", { id: +b.dataset.undo }); viewPay(); } catch (e) { toast(e.message, true); } });
  }

  // ---------------------------------------------------------------- advances (owner)
  async function viewAdvances() {
    let r, w; try { [r, w] = await Promise.all([api("advances"), api("workers")]); } catch (e) { main().innerHTML = '<div class="card prob">' + esc(e.message) + "</div>"; return; }
    const owed = {}; w.owed.forEach((o) => { owed[o.worker_id] = +o.owed; });
    let h = '<h2>Advances</h2><div class="card"><div class="two"><div><label>Worker</label><select id="a-w">' + w.workers.filter((x) => x.active).map((x) => '<option value="' + x.id + '">' + esc(x.name) + (owed[x.id] > 0 ? " (owes " + rs(owed[x.id]) + ")" : "") + "</option>").join("") + '</select></div><div><label>Date</label><input id="a-d" type="date" value="' + st.today + '"></div>' +
      '<div><label>Amount (₹)</label><input id="a-amt" type="number" min="1"></div><div><label>Take back per pay (₹) — empty = all from the next pay</label><input id="a-ins" type="number" min="0"></div></div><label>Note</label><input id="a-note"><p><button id="a-add">Add advance</button></p></div>';
    const list = w.workers.filter((x) => owed[x.id] > 0);
    if (list.length) h += '<h3>Still owed</h3><div class="card">' + list.map((x) => esc(x.name) + ": <b>" + rs(owed[x.id]) + "</b>").join("<br>") + "</div>";
    h += '<h3>Given</h3><div class="card"><table><tbody>' + (r.advances.map((a) => "<tr><td>" + esc(nice(a.d)) + "</td><td>" + esc(a.name) + (a.note ? '<br><span class="small muted">' + esc(a.note) + "</span>" : "") + '</td><td class="num">' + rs(a.amount) + (+a.instalment ? '<br><span class="small muted">' + rs(a.instalment) + "/pay</span>" : "") + '</td><td><button class="lnk" data-adel="' + a.id + '">remove</button></td></tr>').join("") || '<tr><td class="muted">None</td></tr>') + "</tbody></table></div>";
    main().innerHTML = h;
    $("#a-add").onclick = async (ev) => { busy(ev.target, true); try { await api("advance_add", { worker_id: +$("#a-w").value, d: $("#a-d").value, amount: $("#a-amt").value, instalment: $("#a-ins").value, note: $("#a-note").value }); toast("Advance added"); viewAdvances(); } catch (e) { toast(e.message, true); busy(ev.target, false); } };
    main().querySelectorAll("[data-adel]").forEach((b) => b.onclick = async () => { if (!confirm("Remove this advance?")) return; try { await api("advance_del", { id: +b.dataset.adel }); viewAdvances(); } catch (e) { toast(e.message, true); } });
  }

  // ---------------------------------------------------------------- more: settings, people, notifications, password, activity
  async function viewMore() {
    const owner = st.user.role === "owner";
    let h = "<h2>More</h2>";
    if (owner) {
      let s, u; try { [s, u] = await Promise.all([api("settings"), api("users")]); } catch (e) { main().innerHTML = '<div class="card prob">' + esc(e.message) + "</div>"; return; }
      h += '<div class="card"><h3>Phone notifications</h3><p class="small muted">Get an alert on this phone when the supervisor marks someone absent, even with the app closed.</p><p class="row"><button id="n-on">Turn on for this phone</button><button class="alt" id="n-test">Send a test</button></p></div>';
      h += '<div class="card"><h3>Duty time</h3><div class="row"><input id="s-ds" type="time" value="' + esc(s.settings.duty_start) + '"> to <input id="s-de" type="time" value="' + esc(s.settings.duty_end) + '"></div><label>Lunch minutes taken off a day (0 = lunch is part of duty time)</label><input id="s-l" type="number" min="0" max="180" value="' + esc(s.settings.lunch_minutes) + '"><label>Company name</label><input id="s-c" value="' + esc(s.settings.company) + '"><p class="small muted">Weekly off: Sunday.</p><p><button id="s-save">Save</button></p></div>';
      h += '<div class="card"><h3>Holidays</h3>' + (s.holidays.map((x) => '<div class="row"><span class="grow">' + esc(nice(x.d)) + " · " + esc(x.name) + '</span><button class="lnk" data-hdel="' + x.d + '">remove</button></div>').join("") || '<p class="muted small">None this year</p>') + '<div class="row"><input id="h-d" type="date" class="inl"><input id="h-n" placeholder="e.g. Eid" class="grow"><button id="h-add">Add</button></div></div>';
      h += '<div class="card"><h3>People who use the app</h3>' + u.users.map((x) => '<div class="row"><span class="grow">' + esc(x.display_name) + ' <span class="small muted">' + esc(x.username) + " · " + esc(x.role) + (+x.active ? "" : " · switched off") + "</span></span>" + (x.role === "supervisor" ? '<button class="alt" data-uedit="' + x.id + '">Change</button>' : "") + "</div>").join("") +
        '<h3>Add a supervisor</h3><div class="two"><div><label>Name</label><input id="u-n"></div><div><label>User name</label><input id="u-u" autocapitalize="none"></div></div><label>Password (10+ characters, letters and numbers)</label><input id="u-p" type="text" autocomplete="off"><p><button id="u-add">Add supervisor</button></p></div>';
      h += '<div class="card"><h3>Signed-in phones</h3>' + u.sessions.map((x) => '<div class="row small"><span class="grow"><b>' + esc(x.display_name) + "</b> · " + esc((x.device || "").replace(/\(.*?\)/g, "").slice(0, 60)) + "<br>last used " + esc(x.last_seen) + '</span><button class="lnk" data-sout="' + esc(x.sid) + '">sign out</button></div>').join("") + "</div>";
      h += '<div class="card"><h3>Backup</h3><p class="small muted">The office PC saves a full copy to OneDrive every night. You can also download one now.</p><button class="alt" id="b-dl">Download a copy</button></div>';
      h += '<div class="card"><button class="alt" id="act">Activity log</button></div>';
      st.cache.users = u;
    }
    h += '<div class="card"><h3>Change my password</h3><label>Current password</label><input id="p-o" type="password" autocomplete="current-password"><label>New password</label><input id="p-n" type="password" autocomplete="new-password"><p><button id="p-go">Change password</button></p></div>';
    h += '<div class="card"><button class="danger" id="out">Sign out</button></div>';
    main().innerHTML = h;
    $("#out").onclick = async () => { if (queue().length && !confirm(queue().length + " change(s) made without a connection have not been sent yet and will be lost. Sign out anyway?")) return; setQueue([]); try { await api("logout", {}); } catch (e) { /* signed out anyway */ } st.user = null; render(); };
    $("#p-go").onclick = async (ev) => { busy(ev.target, true); try { await api("password", { old: $("#p-o").value, new: $("#p-n").value }); toast("Password changed. Other phones are signed out."); $("#p-o").value = $("#p-n").value = ""; } catch (e) { toast(e.message, true); } busy(ev.target, false); };
    if (!owner) return;
    $("#n-on").onclick = pushOn;
    $("#n-test").onclick = async () => { try { await api("push_test", {}); toast("Test sent"); } catch (e) { toast(e.message, true); } };
    $("#s-save").onclick = async () => { try { await api("settings_save", { duty_start: $("#s-ds").value, duty_end: $("#s-de").value, lunch_minutes: +$("#s-l").value || 0, company: $("#s-c").value }); st.company = $("#s-c").value; toast("Saved"); } catch (e) { toast(e.message, true); } };
    $("#h-add").onclick = async () => { try { await api("holiday_save", { d: $("#h-d").value, name: $("#h-n").value }); viewMore(); } catch (e) { toast(e.message, true); } };
    main().querySelectorAll("[data-hdel]").forEach((b) => b.onclick = async () => { try { await api("holiday_save", { d: b.dataset.hdel, name: "" }); viewMore(); } catch (e) { toast(e.message, true); } });
    $("#u-add").onclick = async () => { try { await api("user_save", { display_name: $("#u-n").value, username: $("#u-u").value, password: $("#u-p").value, active: 1 }); toast("Supervisor added. Give him the user name and password."); viewMore(); } catch (e) { toast(e.message, true); } };
    main().querySelectorAll("[data-uedit]").forEach((b) => b.onclick = () => {
      const x = st.cache.users.users.find((y) => y.id === +b.dataset.uedit);
      const card = b.closest(".row"); card.insertAdjacentHTML("afterend", '<div class="card"><label>Name</label><input id="ue-n" value="' + esc(x.display_name) + '"><label>New password (empty = keep)</label><input id="ue-p" type="text" autocomplete="off"><label><input type="checkbox" id="ue-a"' + (+x.active ? " checked" : "") + '> Can sign in</label><p class="row"><button id="ue-s">Save</button></p></div>');
      $("#ue-s").onclick = async () => { try { await api("user_save", { id: x.id, display_name: $("#ue-n").value, password: $("#ue-p").value, active: $("#ue-a").checked ? 1 : 0 }); toast("Saved"); viewMore(); } catch (e) { toast(e.message, true); } };
    });
    main().querySelectorAll("[data-sout]").forEach((b) => b.onclick = async () => { try { await api("session_end", { sid: b.dataset.sout }); viewMore(); } catch (e) { toast(e.message, true); } });
    $("#b-dl").onclick = async () => { try { const j = await api("backup"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 1)], { type: "application/json" })); a.download = "ssi-attendance-" + st.today + ".json"; a.click(); } catch (e) { toast(e.message, true); } };
    $("#act").onclick = async () => { try { const a = await api("audit"); main().innerHTML = '<div class="row"><button class="alt" id="ab">‹ Back</button></div><h2>Activity log</h2><div class="card"><table><tbody>' + a.rows.map((x) => '<tr><td class="small">' + esc(x.at) + "</td><td>" + esc(x.who || "") + '</td><td class="small">' + esc(x.action) + " " + esc(x.detail) + "</td></tr>").join("") + "</tbody></table></div>"; $("#ab").onclick = viewMore; } catch (e) { toast(e.message, true); } };
  }
  async function pushOn() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("This browser cannot get notifications. On iPhone, add the app to the home screen first.");
      const perm = await Notification.requestPermission(); if (perm !== "granted") throw new Error("Notifications were not allowed. Allow them in the phone settings for this app.");
      const reg = await navigator.serviceWorker.ready; const k = await api("push_key"); if (!k.key) throw new Error("Notifications are not set up on the server yet");
      const key = Uint8Array.from(atob(k.key.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((k.key.length + 3) % 4)), (c) => c.charCodeAt(0));
      let sub = await reg.pushManager.getSubscription(); if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api("push_sub", sub.toJSON()); toast("Notifications on for this phone");
    } catch (e) { toast(e.message, true); }
  }

  start();
})();
