/* One installer interface for three back ends (window.BACK):
   local.js  - installer/run.py on this computer: downloads the release and flashes with adb / fastboot;
   webusb.js - the page talks to the phone itself over WebUSB;
   demo.js   - the try-out with an invented phone. */
"use strict";
(() => {
  const B = window.BACK, R = document.documentElement, qs = new URLSearchParams(location.search), $ = s => document.querySelector(s);
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  let LANG = (qs.get("lang") || get("lang") || navigator.language || "ru").toLowerCase().startsWith("ru") ? "ru" : "en";
  const LOOKS = { aurora: "linear-gradient(135deg,var(--c1),var(--c2))", graphite: "#3b3f4a", oled: "#000", light: "#fff" };
  let LOOK = qs.get("theme") === "light" ? "light" : LOOKS[get("look")] ? get("look") : "aurora";
  const T = (ru, en) => LANG === "ru" ? ru : en, L = (o, k) => o[`${k}_${LANG}`] || o[`${k}_en`] || "";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const P = {
    usb: "M12 3v13M12 3l-2.500 3.500h5zM12 13l-4-2.500V8.500M12 11l4-2.500V6.500M10 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0", ok: "M5 12.500l4.500 4.500L19 7.500", warn: "M12 4.500L21 19.500H3zM12 10v4.500M12 17h.01", down: "M12 4v11M7 10.500l5 5 5-5M5 20h14", file: "M7 3.500h7l4 4v13H7zM14 3.500v4h4", parts: "M4 7.500l8-4 8 4-8 4zM4 12l8 4 8-4M4 16.500l8 4 8-4",
    phone: "M7.500 3h9v18h-9zM11 18.200h2", up: "M12 20V6M6.500 11.500L12 6l5.500 5.500", clean: "M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13", chip: "M7 7h10v10H7zM10 3.500V7M14 3.500V7M10 17v3.500M14 17v3.500M3.500 10H7M3.500 14H7M17 10h3.500M17 14h3.500", shield: "M12 3.500l7.500 3v5.500c0 4.500-3 7.300-7.500 8.500-4.500-1.200-7.500-4-7.500-8.500V6.500z", x: "M7 7l10 10M17 7L7 17", play: "M8 5.500v13l10.500-6.500z", info: "M12 11v5.500M12 7.800h.01M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0"
  };
  const I = (k, c = "") => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[k]}"/></svg>`;
  const mb = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} ${T("ГБ", "GB")}` : n >= 1e6 ? `${Math.round(n / 1e6)} ${T("МБ", "MB")}` : `${Math.max(1, Math.round(n / 1e3))} ${T("КБ", "KB")}`;

  let CFG, REL = null, PHONE = null, ST = { stage: "idle", pct: 0, log: [], step: "", step_en: "", error: "" };
  let step = "connect", mode = "", src = "auto", files = [], path = "", gb = 64, sure = false, shown = "", upl = null, timer = 0;
  const web = B.kind === "web", local = B.kind === "local";
  const cur = () => CFG.modes.find(m => m.key === mode) || CFG.modes[0], wantsFiles = () => cur().files !== false, isDl = () => mode === "download_only";
  const order = () => ["connect", "mode", ...(wantsFiles() ? ["files"] : []), "review", "work"];
  const names = { connect: ["Подключение", "Connect"], mode: ["Что сделать", "What to do"], files: ["Файлы", "Files"], review: ["Проверка", "Review"], work: ["Установка", "Install"] };
  const go = d => { const o = order(); step = o[o.indexOf(step) + d]; sure = false; draw(); };

  /* files ---------------------------------------------------------------- */
  const rx = k => new RegExp(CFG[k] || "$^", "i"), partRe = () => rx("part_re"), fileRe = () => rx("file_re");
  const needRec = () => mode === "recovery_and_rom", isRec = f => /^recovery.*\.img$/i.test(f.name);
  function check() {   // -> { list, error }
    const main = files.filter(f => !(needRec() && isRec(f)) && !/SHA256SUMS/i.test(f.name)), parts = main.filter(f => partRe().test(f.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })), whole = main.filter(f => !partRe().test(f.name));
    const rec = files.find(isRec);
    if (needRec() && src !== "auto" && !rec || needRec() && web && !rec) return { error: T("Добавьте ещё recovery.img из релиза.", "Also add recovery.img from the release.") };
    if (parts.length && whole.length) return { error: T("Выберите либо части, либо готовый файл, но не всё сразу.", "Pick either the parts or the joined file, not both.") };
    if (whole.length > 1) return { error: T("Нужен только один готовый файл.", "Only one file is needed.") };
    if (parts.length) {
      const no = parts.map(f => Number(f.name.match(/(\d+)$/)[1])), base = new Set(parts.map(f => f.name.replace(/\.part[-_]?\d+$/i, "")));
      if (base.size > 1) return { error: T("Части от разных архивов. Нужны все части одного релиза.", "These parts belong to different archives. Use all parts of one release.") };
      const first = Math.min(...no), holes = no.some((n, i) => n !== first + i);
      const total = REL?.assets?.filter(a => a.name.startsWith([...base][0] + ".part")).length || 0;
      if (first !== 0 || holes || (total ? parts.length < total : parts.length < 2)) return { error: T(`Не хватает частей: выбрано ${parts.length}${total ? ` из ${total}` : ""}.`, `Some parts are missing: ${parts.length}${total ? ` of ${total}` : ""} selected.`) };
      return { list: parts, rec };
    }
    if (whole.length) return fileRe().test(whole[0].name) ? { list: whole, rec } : { error: T(`Файл «${whole[0].name}» сюда не подходит.`, `“${whole[0].name}” does not fit here.`) };
    return { error: "" };
  }
  const filesReady = () => src === "auto" && !web || src === "file" && path.trim() || !!check().list;
  const expected = () => (REL?.assets || []).filter(a => partRe().test(a.name) || CFG.kind !== "rom" && fileRe().test(a.name) || needRec() && a.name === "recovery.img");
  function add(list) { for (const f of list) if (!files.some(x => x.name === f.name && x.size === f.size)) files.push(f); draw(); }

  /* the phone on the right ------------------------------------------------ */
  function phone() {
    const s = $("#scr"), p = PHONE, on = p?.connected && p.ok_device !== false; s.classList.toggle("lit", on || step === "work"); let h;
    if (step === "work" && ST.stage === "done") h = `<span class="pulse">${I("ok")}</span><b>${T("Готово", "Done")}</b>`;
    else if (step === "work" && ST.stage === "failed") h = `<span class="pulse">${I("warn")}</span><b>${T("Остановлено", "Stopped")}</b>`;
    else if (step === "work") h = `<div class="ring" style="--p:${ST.pct}">${ST.pct}%</div><b>${esc(CFG ? L(CFG, "title") : "")}</b><span class="dim">${T("Не отключайте кабель", "Keep the cable connected")}</span>`;
    else if (on) h = `<span class="pulse">${I("ok")}</span><b>${esc(CFG.device_name)}</b><span class="dim">${esc({ android: "Android", recovery: "Recovery", sideload: "ADB Sideload", fastboot: "Fastboot" }[p.mode] || p.mode)}</span>`;
    else h = `<span class="pulse">${I("usb")}</span><b>${T("Подключите кабель", "Plug in the cable")}</b><span class="dim">USB-C</span>`;
    s.innerHTML = `<div class="wall"></div>${h}`;
  }

  function rail() {
    $("#title").textContent = L(CFG, "title"); $("#ver").textContent = `${REL?.tag || CFG.version} · ${CFG.device_name}`;
    const o = order(), at = o.indexOf(step);
    $("#steps").innerHTML = o.map((k, i) => { const c = i < at || step === "work" && ST.stage === "done" ? "past" : i === at ? "now" : ""; return `<li class="${c}" ${c === "now" ? 'aria-current="step"' : ""}><em>${c === "past" ? I("ok") : i + 1}</em><span>${T(...names[k])}</span></li>`; }).join("");
    $("#lang").textContent = LANG === "ru" ? "English" : "Русский"; R.lang = LANG; R.dataset.look = LOOK;
    $("#looks").innerHTML = Object.entries(LOOKS).map(([k, v]) => `<button type="button" data-l="${k}" aria-label="${k}" title="${k}" aria-pressed="${k === LOOK}" style="background:${v}"></button>`).join("");
    document.querySelectorAll("[data-l]").forEach(b => { b.onclick = () => { LOOK = b.dataset.l; put("look", LOOK); rail(); }; });
  }

  const nav = (back, next, label, ok = true, pri = true) => `${back ? `<button type="button" class="btn" id="back">${T("Назад", "Back")}</button>` : ""}<span class="sp"></span>${next ? `<button type="button" class="btn ${pri ? "pri" : ""}" id="next" ${ok ? "" : "disabled"}>${label}</button>` : ""}`;
  const bind = (sel, f) => { const e = $(sel); if (e) e.onclick = f; };

  function draw() {
    rail(); phone(); const app = $("#app"), foot = $("#foot"), y = app.scrollTop; app.classList.toggle("in", shown !== step); 
    ({ connect, mode: modes, files: pickFiles, review, work })[step](app, foot);
    if (shown === step) app.scrollTop = y; else { app.scrollTop = 0; shown = step; }
  }

  function connect(app, foot) {
    const p = PHONE, good = p?.connected && p.ok_device !== false && p.mode !== "unauthorized", lead = web ? L(CFG, "web_connect") || L(CFG, "connect") : L(CFG, "connect");
    const title = p?.mode === "unauthorized" ? T("Нужно разрешение", "Permission needed") : !p?.connected ? web ? T("Телефон ещё не выбран", "No phone selected yet") : T("Телефон не найден", "No phone found") : !good ? T("Это другая модель", "This is a different model") : T("Телефон подключён", "Phone connected");
    const what = p?.mode === "unauthorized" ? T("Телефон загружен в Android, а сайту нужен режим ADB Sideload или Fastboot. В локальном установщике достаточно разрешить отладку на экране.", "The phone is running Android, and this page needs ADB Sideload or Fastboot. In the local installer just allow debugging on the phone screen.")
      : p?.connected ? [p.device || p.model, { android: "Android", recovery: "Recovery", sideload: "ADB Sideload", fastboot: "Fastboot" }[p.mode], p.slot && `${T("слот", "slot")} ${p.slot.toUpperCase()}`, p.unlocked === true && T("загрузчик разблокирован", "bootloader unlocked"), p.unlocked === false && T("загрузчик заблокирован", "bootloader locked")].filter(Boolean).join(" · ")
      : web ? T("Нажмите кнопку и выберите телефон в окне браузера.", "Press the button and choose the phone in the browser window.") : T("Проверка идёт сама каждые несколько секунд.", "Checked automatically every few seconds.");
    app.innerHTML = `<h1>${T("Подключите", "Connect your")} ${esc(CFG.device_name)}</h1><p class="soft">${esc(lead)}</p>
      ${web && !B.supported ? `<div class="note bad">${I("warn")}<div>${T("Этот браузер не умеет WebUSB. Откройте страницу в Chrome, Edge или Opera на компьютере либо в Chrome на другом Android-телефоне. Ещё можно скачать локальный установщик, он работает с любым браузером.", "This browser has no WebUSB. Open the page in Chrome, Edge or Opera on a computer, or in Chrome on another Android phone. The downloadable installer works with any browser.")}</div></div>` : ""}
      <div class="card row"><span class="ico ${good ? "ok" : p?.connected ? "bad" : ""}">${I(good ? "ok" : p?.connected ? "warn" : "usb")}</span><div class="grow"><b>${title}</b><p class="soft small">${esc(what)}</p></div><button type="button" class="btn sm ${web && !good ? "pri" : ""}" id="again" ${web && !B.supported ? "disabled" : ""}>${web ? T("Выбрать телефон", "Choose phone") : T("Проверить", "Check")}</button></div>
      <div class="card row"><span class="ico">${I("down")}</span><div class="grow"><b>${REL ? esc(REL.name || REL.tag) : T("Последний релиз", "Latest release")}</b><p class="soft small">${web ? T("Файлы можно скачать на шаге «Файлы» или выбрать уже скачанные.", "Download the files on the Files step, or pick ones you already have.") : T("adb, fastboot и файлы релиза скачаются и проверятся сами. Можно выбрать и свои.", "adb, fastboot and the release files are downloaded and verified for you. Your own files work too.")}</p></div></div>
      ${web ? `<div class="note">${I("info")}<div>${T("Если на компьютере запущен <code>adb</code>, выполните <code>adb kill-server</code>: телефоном может владеть только одна программа. На Windows нужен тот же USB-драйвер, что и для adb.", "If <code>adb</code> is running on this computer, run <code>adb kill-server</code> first: only one program can hold the phone. Windows needs the same USB driver as adb.")}</div></div>` : ""}`;
    foot.innerHTML = `${CFG.modes.some(m => m.key === "download_only") && !web ? `<button type="button" class="btn" id="dl">${T("Только скачать", "Download only")}</button>` : ""}${nav(false, true, T("Далее", "Next"), good || web)}`;
    bind("#again", async () => { if (web) { try { PHONE = await B.connect(); } catch (e) { if (e.name !== "NotFoundError") PHONE = { connected: false }, alert(e.message); } draw(); } else { await poll(); draw(); } });
    bind("#dl", () => { mode = "download_only"; src = "auto"; step = "review"; draw(); }); bind("#next", () => { if (isDl()) mode = CFG.modes[0].key; go(1); });
  }

  const icon = m => m.icon || (/clean|2|3/.test(m.key) ? "clean" : /recovery|flash/.test(m.key) ? "chip" : /download/.test(m.key) ? "down" : /boot/.test(m.key) ? "play" : "up");
  function modes(app, foot) {
    const list = CFG.modes.filter(m => !(web && (m.key === "download_only" || m.web === false)));
    if (!list.includes(cur())) mode = list[0].key; const m = cur(), all = 230;
    app.innerHTML = `<h1>${T("Что сделать", "What to do")}</h1><p class="soft">${T("Пока вы не нажмёте «Начать», на телефоне ничего не изменится.", "Nothing on the phone changes until you press Start.")}</p><div role="radiogroup">${list.map(x => `<button type="button" class="pick" role="radio" aria-checked="${x === m}" data-m="${esc(x.key)}"><span class="ico">${I(icon(x))}</span><div><b>${esc(L(x, "title"))}</b><small>${esc(L(x, "desc"))}</small></div><span class="dot"></span></button>`).join("")}</div>
      ${m.slider ? `<div class="card"><b>${T("Сколько отдать Arch Linux", "Space for Arch Linux")}</b><div class="disk"><span class="a"></span><span class="b"></span></div><input type="range" id="gb" min="24" max="180" step="4" value="${gb}" aria-label="GB"></div>` : ""}`;
    app.querySelectorAll("[data-m]").forEach(b => { b.onclick = () => { mode = b.dataset.m; draw(); }; });
    const g = $("#gb"), size = () => { const a = app.querySelector(".disk .a"), b = app.querySelector(".disk .b"); a.style.width = `${(all - gb) / all * 100}%`; b.style.width = `${gb / all * 100}%`; a.textContent = `Android ${all - gb} ${T("ГБ", "GB")}`; b.textContent = `Arch ${gb} ${T("ГБ", "GB")}`; };
    if (g) { size(); g.oninput = () => { gb = Number(g.value); size(); }; }
    foot.innerHTML = nav(true, true, T("Далее", "Next")); bind("#back", () => go(-1)); bind("#next", () => go(1));
  }

  function pickFiles(app, foot) {
    const c = check(), hasParts = !!CFG.part_re, kinds = [["auto", "down", web ? T("Скачать релиз", "Get the release") : T("Скачать самому", "Download for me"), web ? T("Кнопками ниже, прямо с GitHub", "With the buttons below, from GitHub") : T("Последний релиз с GitHub", "Latest release from GitHub")], ...(hasParts ? [["parts", "parts", T("Выбрать части", "Pick the parts"), "part-00, part-01…"]] : []), ["file", "file", hasParts ? T("Готовый архив", "Joined archive") : T("Свой файл", "My own file"), hasParts ? T("Уже склеенный файл", "Already joined file") : T("Уже скачан", "Already downloaded")]];
    const have = a => files.some(f => f.name === a.name && f.size === a.size), zone = src !== "auto" || web;
    app.innerHTML = `<h1>${T("Откуда взять файлы", "Where the files come from")}</h1><p class="soft">${T("Части склеиваются сами, контрольная сумма проверяется перед прошивкой.", "Parts are joined for you, and checksums are verified before flashing.")}</p>
      <div class="seg" role="radiogroup">${kinds.map(([k, i, t, d]) => `<button type="button" class="pick" role="radio" aria-checked="${src === k}" data-s="${k}"><span class="ico">${I(i)}</span><div><b>${t}</b><small>${d}</small></div></button>`).join("")}</div>
      ${src === "auto" ? `<ul class="files">${expected().map(a => `<li>${I(have(a) ? "ok" : "file", have(a) ? "y" : "")}<span>${esc(a.name)}</span><small>${mb(a.size)}</small>${web && !have(a) ? `<a class="btn sm" href="${esc(a.url)}" download>${T("Скачать", "Download")}</a>` : ""}</li>`).join("") || `<li>${I("down")}<span>${T("Список файлов загрузится перед началом.", "The file list is fetched before the start.")}</span></li>`}</ul>` : ""}
      ${zone ? `${src === "auto" ? `<p class="soft small" style="margin-bottom:10px">${T("GitHub не даёт сайтам забирать файлы напрямую, поэтому скачивает их сам браузер. Когда закончит, добавьте файлы сюда.", "GitHub does not let web pages fetch release files, so the browser downloads them. Add them here once finished.")}</p>` : ""}
        <div class="drop" id="drop"><span class="ico">${I("up")}</span><b>${T("Перетащите файлы сюда", "Drop files here")}</b><button type="button" class="btn sm" id="browse">${T("Выбрать на устройстве", "Browse")}</button><input type="file" id="inp" multiple hidden></div>
        ${files.length ? `<ul class="files">${files.map((f, i) => `<li>${I("ok", "y")}<span>${esc(f.name)}</span><small>${mb(f.size)}</small><button type="button" class="btn sm" data-x="${i}" aria-label="${T("Убрать", "Remove")}">${I("x")}</button></li>`).join("")}</ul>` : ""}
        ${c.error && files.length ? `<div class="note bad">${I("warn")}<div>${esc(c.error)}</div></div>` : c.list && c.list.length > 1 ? `<div class="note ok">${I("ok")}<div>${T(`Все части на месте: ${c.list.length} шт., вместе ${mb(c.list.reduce((a, f) => a + f.size, 0))}.`, `All ${c.list.length} parts are here, ${mb(c.list.reduce((a, f) => a + f.size, 0))} together.`)}</div></div>` : ""}
        ${local && src === "file" ? `<div class="card"><b>${T("Или путь к файлу", "Or a path")}</b><p class="soft small" style="margin:2px 0 10px">${T("Так архив не копируется, прошивка начнётся быстрее.", "This way the archive is not copied, so flashing starts sooner.")}</p><input type="text" id="path" value="${esc(path)}" placeholder="C:\\Downloads\\rom.zip" spellcheck="false"></div>` : ""}` : ""}`;
    app.querySelectorAll("[data-s]").forEach(b => { b.onclick = () => { if (src !== b.dataset.s) { src = b.dataset.s; if (!web) { files = []; path = ""; } } draw(); }; });
    app.querySelectorAll("[data-x]").forEach(b => { b.onclick = () => { files.splice(Number(b.dataset.x), 1); draw(); }; });
    const d = $("#drop"), inp = $("#inp"); if (d) { bind("#browse", () => inp.click()); inp.onchange = () => add(inp.files); d.ondragover = e => { e.preventDefault(); d.classList.add("over"); }; d.ondragleave = () => d.classList.remove("over"); d.ondrop = e => { e.preventDefault(); add(e.dataTransfer.files); }; }
    foot.innerHTML = nav(true, true, T("Далее", "Next"), filesReady()); bind("#back", () => go(-1)); bind("#next", () => go(1));
    const pi = $("#path"); if (pi) pi.oninput = () => { path = pi.value; $("#next").disabled = !filesReady(); };
  }

  function review(app, foot) {
    const m = cur(), w = L(m, "erases"), c = check();
    app.innerHTML = `<h1>${T("Проверьте перед стартом", "Check before you start")}</h1><p class="soft">${T("Это последний шаг, на котором можно спокойно вернуться.", "This is the last step where going back is free.")}</p>
      <div class="card"><dl><dt>${T("Действие", "Action")}</dt><dd>${esc(L(m, "title"))}</dd>${m.slider ? `<dt>Arch Linux</dt><dd>${gb} ${T("ГБ", "GB")}</dd>` : ""}${wantsFiles() || isDl() ? `<dt>${T("Файлы", "Files")}</dt><dd>${src === "auto" && !web ? T("скачать последний релиз с GitHub", "download the latest GitHub release") : path.trim() ? esc(path) : [...(c.rec && needRec() ? [c.rec] : []), ...(c.list || [])].map(f => esc(f.name)).join("<br>")}</dd>` : ""}${isDl() ? "" : `<dt>${T("Телефон", "Phone")}</dt><dd>${esc(CFG.device_name)}</dd>`}</dl></div>
      ${w ? `<div class="note bad">${I("warn")}<div>${esc(w)}</div></div><label class="chk"><input type="checkbox" id="sure" ${sure ? "checked" : ""}><span>${T("Понимаю, важное уже сохранено", "I understand, my important data is saved")}</span></label>` : `<div class="note ok">${I("shield")}<div>${isDl() ? T("Телефон не затрагивается.", "The phone is not touched.") : T("Приложения и файлы на телефоне останутся на месте.", "Apps and files on the phone stay in place.")}</div></div>`}`;
    foot.innerHTML = nav(true, true, `${I("play")}${T("Начать", "Start")}`, !w || sure); const s = $("#sure"); if (s) s.onchange = () => { sure = s.checked; $("#next").disabled = !sure; };
    bind("#back", () => { if (isDl()) { mode = CFG.modes[0].key; step = "connect"; draw(); } else go(-1); }); bind("#next", begin);
  }

  function work(app, foot) {
    const d = ST.stage === "done", f = ST.stage === "failed", old = $("#log"), stick = !old || old.scrollTop + old.clientHeight > old.scrollHeight - 30, top = old?.scrollTop || 0;
    if (!$("#meter")) app.innerHTML = `<h1 id="wh"></h1><p class="soft" id="ws"></p><div class="big"><b id="wp"></b></div><div class="meter" id="meter"><i></i></div><div id="wx"></div><pre id="log"></pre>`;
    $("#wh").textContent = d ? T("Готово", "All done") : f ? T("Остановилось с ошибкой", "Stopped with an error") : ST.prompt ? T("Нужно ваше действие", "Your turn") : T("Идёт установка", "Installing");
    $("#ws").textContent = T(ST.step, ST.step_en) || T("Не отключайте кабель.", "Keep the cable connected."); $("#wp").textContent = `${ST.pct}%`; $("#meter").firstElementChild.style.width = `${ST.pct}%`;
    const x = f ? `<div class="note bad">${I("warn")}<div>${esc(ST.error)}</div></div>` : ST.prompt ? `<div class="note">${I("usb")}<div><p>${esc(T(...ST.prompt))}</p><button type="button" class="btn pri sm" id="ask" style="margin-top:10px">${T("Выбрать телефон", "Choose phone")}</button></div></div>` : "";
    if ($("#wx").dataset.k !== x) { $("#wx").innerHTML = x; $("#wx").dataset.k = x; bind("#ask", () => B.answer()); }
    const log = $("#log"); log.textContent = (ST.log || []).join("\n"); log.scrollTop = stick ? log.scrollHeight : top;
    foot.innerHTML = d || f ? `<button type="button" class="btn" id="over">${T("В начало", "Start over")}</button><span class="sp"></span>` : `<span class="soft small">${T("Кабель не отключать, компьютер не усыплять.", "Keep the cable in and the computer awake.")}</span>`;
    bind("#over", async () => { await B.reset(); ST = { stage: "idle", pct: 0, log: [] }; step = "connect"; if (isDl()) mode = CFG.modes[0].key; draw(); if (!web) poll(); });
  }

  async function begin() {
    const c = check(), o = { mode: cur().key, arch_gb: gb, lang: LANG, src, local_path: src === "file" ? path.trim() : "", files: src === "auto" && !web || path.trim() ? [] : c.list || [], recovery: needRec() ? c.rec : null };
    ST = { stage: "work", pct: 0, log: [], step: "Подготовка…", step_en: "Preparing…", error: "" }; step = "work"; draw();
    try { await B.start(o, s => { Object.assign(ST, s); draw(); }); tick(); } catch (e) { ST.stage = "failed"; ST.error = e.message; draw(); }
  }
  async function tick() { clearTimeout(timer); try { ST = await B.state(); } catch { } if (step === "work") draw(); if (ST.stage === "work") timer = setTimeout(tick, 400); }
  async function poll() { let p; try { p = await B.phone(); } catch { p = { connected: false }; } if (JSON.stringify(p) !== JSON.stringify(PHONE)) { PHONE = p; if (step === "connect") draw(); else phone(); } }

  $("#lang").onclick = () => { LANG = LANG === "ru" ? "en" : "ru"; put("lang", LANG); draw(); try { parent.postMessage({ lang: LANG }, "*"); } catch { } };
  addEventListener("message", e => { if (e.data?.lang === "ru" || e.data?.lang === "en") { LANG = e.data.lang; if (CFG) draw(); } if (e.data?.theme) { LOOK = e.data.theme === "light" ? "light" : LOOK === "light" ? "aurora" : LOOK; if (CFG) rail(); } });
  addEventListener("beforeunload", e => { if (ST.stage === "work" && B.kind !== "demo") e.preventDefault(); });
  (async () => {
    CFG = await B.config(); mode = CFG.modes[0].key; document.title = `${L(CFG, "title")} · ${CFG.device_name}`; (CFG.accent || []).forEach((c, i) => R.style.setProperty(`--c${i + 1}`, c)); $("#dev").classList.toggle("round", CFG.device === "xigua");
    draw(); B.release().then(r => { REL = r; if (step !== "work") draw(); }).catch(() => { }); if (!web) { poll(); setInterval(() => { if (step === "connect") poll(); }, 3500); }
  })();
})();
