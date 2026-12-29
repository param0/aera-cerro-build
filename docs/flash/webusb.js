/* Back end without a program: the page itself speaks ADB sideload and Fastboot to the phone over WebUSB.
   Nothing is uploaded anywhere, the files are read from this computer. */
"use strict";
(() => {
  const te = new TextEncoder(), td = new TextDecoder(), wait = ms => new Promise(r => setTimeout(r, ms));
  const ADB = { classCode: 255, subclassCode: 66, protocolCode: 1 }, FB = { classCode: 255, subclassCode: 66, protocolCode: 3 };
  let CFG, REL, link = null, st = fresh(), answer = null;
  function fresh() { return { stage: "idle", pct: 0, log: [], step: "", step_en: "", error: "", prompt: null }; }
  const log = m => { st.log.push(`[${new Date().toTimeString().slice(0, 8)}] ${m}`); if (st.log.length > 500) st.log.shift(); };
  const say = (ru, en, pct) => { st.step = ru; st.step_en = en; if (pct !== undefined) st.pct = Math.max(0, Math.min(100, Math.floor(pct))); };
  const fail = (ru, en) => new Error(document.documentElement.lang === "ru" ? ru : en);
  const timed = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(fail(`Телефон не ответил (${what}).`, `The phone did not answer (${what}).`)), ms); })]).finally(() => clearTimeout(t)); };

  /* USB ------------------------------------------------------------------- */
  async function open(dev) {
    if (!dev.opened) await dev.open();
    for (const c of dev.configurations) for (const i of c.interfaces) for (const a of i.alternates) {
      if (a.interfaceClass !== 255 || a.interfaceSubclass !== 66 || ![1, 3].includes(a.interfaceProtocol)) continue;
      if (dev.configuration?.configurationValue !== c.configurationValue) await dev.selectConfiguration(c.configurationValue);
      try { await dev.claimInterface(i.interfaceNumber); } catch { throw fail("Телефон занят другой программой. Выполните adb kill-server и попробуйте снова.", "Another program holds the phone. Run adb kill-server and try again."); }
      if (a.alternateSetting) await dev.selectAlternateInterface(i.interfaceNumber, a.alternateSetting);
      const ep = d => a.endpoints.find(e => e.direction === d && e.type === "bulk"), o = ep("out"), n = ep("in");
      return { dev, num: i.interfaceNumber, fastboot: a.interfaceProtocol === 3, out: o.endpointNumber, in: n.endpointNumber, packet: o.packetSize };
    }
    throw fail("У телефона нет интерфейса ADB или Fastboot.", "The phone exposes no ADB or Fastboot interface.");
  }
  async function shut() { const l = link; link = null; if (l) try { await l.usb.dev.close(); } catch { } }
  async function connect() {   // must run inside a click
    await shut(); const dev = await navigator.usb.requestDevice({ filters: [ADB, FB] }), usb = await open(dev);
    try { link = usb.fastboot ? await fastboot(usb) : await adb(usb); } catch (e) { try { await dev.close(); } catch { } throw e; }
    return link.info;
  }

  /* ADB ------------------------------------------------------------------- */
  const CMD = { CNXN: 0x4e584e43, OPEN: 0x4e45504f, OKAY: 0x59414b4f, WRTE: 0x45545257, CLSE: 0x45534c43, AUTH: 0x48545541, STLS: 0x534c5453 };
  async function adb(usb) {
    const put = async b => { const r = await usb.dev.transferOut(usb.out, b); if (r.status !== "ok") throw fail("Ошибка записи по USB.", "USB write failed."); };
    async function send(cmd, a, b, data = new Uint8Array(0)) {
      const h = new DataView(new ArrayBuffer(24)); let sum = 0; for (let i = 0; i < data.length; i++) sum = (sum + data[i]) >>> 0;
      [cmd, a, b, data.length, sum, (cmd ^ 0xffffffff) >>> 0].forEach((v, i) => h.setUint32(i * 4, v, true));
      await put(h.buffer); if (data.length) { await put(data); if (data.length % usb.packet === 0) await put(new Uint8Array(0)); }
    }
    async function recv() {
      let h; do { const r = await usb.dev.transferIn(usb.in, 24); if (r.status !== "ok") throw fail("Ошибка чтения по USB.", "USB read failed."); h = r.data; } while (h.byteLength !== 24);
      const cmd = h.getUint32(0, true), len = h.getUint32(12, true), data = new Uint8Array(len); let n = 0;
      if (((cmd ^ 0xffffffff) >>> 0) !== h.getUint32(20, true)) return recv();   // left over from an earlier session
      while (n < len) { const r = await usb.dev.transferIn(usb.in, len - n); if (r.status !== "ok") throw fail("Ошибка чтения по USB.", "USB read failed."); data.set(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength), n); n += r.data.byteLength; }
      return { cmd, a: h.getUint32(4, true), b: h.getUint32(8, true), data };
    }
    await send(CMD.CNXN, 0x01000001, 1048576, te.encode("host::\0"));
    let m; const until = Date.now() + 8000; do { m = await timed(recv(), Math.max(1, until - Date.now()), "ADB"); } while (![CMD.CNXN, CMD.AUTH, CMD.STLS].includes(m.cmd));
    if (m.cmd !== CMD.CNXN) return { usb, info: { connected: true, mode: "unauthorized", ok_device: true, device: usb.dev.productName || "" } };
    const text = td.decode(m.data).replace(/\0/g, ""), mode = text.split(":")[0], prop = k => (text.match(new RegExp(`${k}=([^;]*)`)) || [])[1] || "", device = prop("ro.product.device");
    return { usb, send, recv, max: m.b || 4096, info: { connected: true, mode: mode === "device" ? "android" : mode, device, model: prop("ro.product.model"), ok_device: !device || known(device) } };
  }
  const known = s => (CFG.codenames || []).some(c => s.toLowerCase().includes(c));

  async function reboot(l, to) { await l.send(CMD.OPEN, 9, 0, te.encode(`reboot:${to}\0`)); try { await timed(l.recv(), 3000, "reboot"); } catch { } await shut(); }

  async function sideload(l, blob, from) {
    const BLOCK = 65536, ID = 1, total = blob.size; let peer = 0, moved = 0, text = "", t = 0;
    await l.send(CMD.OPEN, ID, 0, te.encode(`sideload-host:${total}:${BLOCK}\0`));
    let m = await timed(l.recv(), 15000, "sideload"); if (m.cmd !== CMD.OKAY) throw fail("Recovery не принимает ADB Sideload. Включите его в меню: Apply update → Apply from ADB.", "Recovery refused ADB Sideload. Turn it on: Apply update → Apply from ADB."); peer = m.a;
    for (;;) {
      m = await l.recv(); if (m.cmd === CMD.CLSE) throw fail("Recovery закрыло соединение раньше времени. Причина написана на экране телефона.", "Recovery closed the connection early. The reason is on the phone screen."); if (m.cmd !== CMD.WRTE) continue;
      await l.send(CMD.OKAY, ID, peer); text += td.decode(m.data);
      while (text.length >= 8) {
        const q = text.slice(0, 8); text = text.slice(8);
        if (q === "DONEDONE") return; if (q === "FAILFAIL") throw fail("Recovery отклонило архив. Причина написана на экране телефона.", "Recovery rejected the package. The reason is on the phone screen.");
        const n = Number(q); if (!Number.isInteger(n) || n < 0 || n * BLOCK >= total) throw fail(`Непонятный запрос от телефона: ${q}`, `Unexpected request from the phone: ${q}`);
        const d = new Uint8Array(await blob.slice(n * BLOCK, Math.min(total, (n + 1) * BLOCK)).arrayBuffer());
        for (let i = 0; i < d.length; i += l.max) { await l.send(CMD.WRTE, ID, peer, d.subarray(i, i + l.max)); do { m = await l.recv(); if (m.cmd === CMD.CLSE) throw fail("Соединение прервалось.", "The connection was closed."); if (m.cmd === CMD.WRTE) { await l.send(CMD.OKAY, ID, peer); text += td.decode(m.data); } } while (m.cmd !== CMD.OKAY); }
        moved += d.length; if (Date.now() - t > 300) { t = Date.now(); const part = Math.min(.99, moved / (total * 2)); say(`Прошиваю: передано ${(moved / 1e9).toFixed(2)} ГБ`, `Flashing: ${(moved / 1e9).toFixed(2)} GB sent`, from + part * (99 - from)); }   // the phone reads the package about twice: to check it and to install it
      }
    }
  }

  /* Fastboot --------------------------------------------------------------- */
  async function fastboot(usb) {
    const read = async ms => { const r = await timed(usb.dev.transferIn(usb.in, 256), ms, "fastboot"); return td.decode(r.data); };
    const l = {
      usb, async reply(ms = 30000) { for (;;) { const s = await read(ms), k = s.slice(0, 4), v = s.slice(4); if (k === "INFO" || k === "TEXT") { log(`(bootloader) ${v}`); continue; } if (k === "FAIL") throw new Error(`Fastboot: ${v}`); return { k, v }; } },
      async cmd(c, ms) { await usb.dev.transferOut(usb.out, te.encode(c)); return l.reply(ms); },
      async get(k) { try { return (await l.cmd(`getvar:${k}`, 5000)).v.trim(); } catch { return ""; } },
      async load(blob, tick) { const r = await l.cmd(`download:${blob.size.toString(16).padStart(8, "0")}`); if (r.k !== "DATA") throw new Error(`Fastboot: ${r.k}${r.v}`); const N = 1 << 20; for (let i = 0; i < blob.size; i += N) { await usb.dev.transferOut(usb.out, await blob.slice(i, i + N).arrayBuffer()); tick?.(Math.min(1, (i + N) / blob.size)); } await l.reply(60000); }
    };
    const device = await l.get("product"), un = await l.get("unlocked"), slot = await l.get("current-slot"); l.max = parseInt(await l.get("max-download-size")) || 0;
    l.info = { connected: true, mode: "fastboot", device, slot, unlocked: un ? un === "yes" : null, ok_device: !device || known(device) }; return l;
  }

  /* checks ------------------------------------------------------------------ */
  function hasher() {   // SHA-256 in a worker, block by block: WebCrypto cannot digest gigabytes in pieces
    const code = () => {
      const K = new Int32Array(64), H0 = new Int32Array(8); { let n = 2, i = 0; const f = x => ((x - Math.floor(x)) * 4294967296) | 0; while (i < 64) { let p = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { p = false; break; } if (p) { if (i < 8) H0[i] = f(Math.sqrt(n)); K[i++] = f(Math.cbrt(n)); } n++; } }
      const W = new Int32Array(64);
      function run(H, b) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let [h0, h1, h2, h3, h4, h5, h6, h7] = H;
        for (let o = 0; o < b.length; o += 64) { for (let i = 0; i < 16; i++) W[i] = v.getInt32(o + i * 4); for (let i = 16; i < 64; i++) { const x = W[i - 15], y = W[i - 2]; W[i] = (W[i - 16] + W[i - 7] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10)) | 0; }
          let a = h0, c = h1, d = h2, e = h3, f = h4, g = h5, h = h6, k = h7; for (let i = 0; i < 64; i++) { const t = (k + ((f >>> 6 | f << 26) ^ (f >>> 11 | f << 21) ^ (f >>> 25 | f << 7)) + (f & g ^ ~f & h) + K[i] + W[i]) | 0, u = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & c ^ a & d ^ c & d)) | 0; k = h; h = g; g = f; f = e + t | 0; e = d; d = c; c = a; a = t + u | 0; }
          h0 = h0 + a | 0; h1 = h1 + c | 0; h2 = h2 + d | 0; h3 = h3 + e | 0; h4 = h4 + f | 0; h5 = h5 + g | 0; h6 = h6 + h | 0; h7 = h7 + k | 0; } H.set([h0, h1, h2, h3, h4, h5, h6, h7]); }
      onmessage = async e => { try { const { blob } = e.data, H = H0.slice(), N = 1 << 23, whole = blob.size - blob.size % 64; for (let i = 0; i < whole; i += N) { run(H, new Uint8Array(await blob.slice(i, Math.min(whole, i + N)).arrayBuffer())); postMessage({ n: Math.min(whole, i + N) }); }
        const tail = new Uint8Array(await blob.slice(whole).arrayBuffer()), p = new Uint8Array(tail.length < 56 ? 64 : 128); p.set(tail); p[tail.length] = 128; const v = new DataView(p.buffer); v.setUint32(p.length - 8, Math.floor(blob.size / 536870912)); v.setUint32(p.length - 4, blob.size * 8 >>> 0); run(H, p); postMessage({ hex: [...H].map(x => (x >>> 0).toString(16).padStart(8, "0")).join("") }); } catch (x) { postMessage({ err: String(x) }); } };
    };
    const url = URL.createObjectURL(new Blob([`(${code})()`], { type: "text/javascript" }));
    return (blob, tick) => new Promise((ok, no) => { const w = new Worker(url); w.onmessage = e => { if (e.data.n !== undefined) return tick?.(e.data.n); w.terminate(); e.data.hex ? ok(e.data.hex) : no(new Error(e.data.err)); }; w.onerror = e => { w.terminate(); no(new Error(e.message)); }; w.postMessage({ blob }); });
  }
  const sha256 = hasher(), sumOf = a => (a?.digest || "").replace("sha256:", "");

  async function verify(o, blob, span) {
    const as = REL?.assets || [], main = as.filter(a => new RegExp(CFG.part_re || "$^", "i").test(a.name)).sort((a, b) => a.name.localeCompare(b.name)), jobs = []; let known = true;
    if (o.files.length > 1) for (const f of o.files) jobs.push([f.name, f, sumOf(as.find(a => a.name === f.name))]);
    else if (main.length && main.reduce((n, a) => n + a.size, 0) === blob.size) { let at = 0; for (const a of main) { jobs.push([a.name, blob.slice(at, at + a.size), sumOf(a)]); at += a.size; } }   // a joined archive is checked against the sums of its parts
    else jobs.push([o.files[0].name, o.files[0], sumOf(as.find(a => a.name === o.files[0].name))]);
    if (o.recovery) jobs.push([o.recovery.name, o.recovery, sumOf(as.find(a => a.name === o.recovery.name))]);
    const total = jobs.reduce((n, j) => n + j[1].size, 0); let done = 0;
    for (const [name, b, want] of jobs) {
      const hex = await sha256(b, n => say(`Проверяю SHA-256: ${name}`, `Checking SHA-256: ${name}`, (done + n) / total * span)); done += b.size;
      if (!want) { known = false; log(`SHA-256 ${name}: ${hex} (not in the latest release, nothing to compare with)`); } else if (want !== hex) throw fail(`Файл «${name}» повреждён или не из последнего релиза: SHA-256 не совпал. Скачайте его заново.`, `“${name}” is damaged or not from the latest release: SHA-256 differs. Download it again.`); else log(`SHA-256 OK: ${name}`);
    }
    return known;
  }
  async function metadata(blob) {   // META-INF/com/android/metadata of the OTA
    const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer()), v = new DataView(tail.buffer); let e = tail.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw fail("Это не zip-архив, либо он скачан не полностью.", "This is not a zip archive, or the download is incomplete.");
    const cd = new Uint8Array(await blob.slice(v.getUint32(e + 16, true), v.getUint32(e + 16, true) + v.getUint32(e + 12, true)).arrayBuffer()), c = new DataView(cd.buffer);
    for (let p = 0; p + 46 <= cd.length && c.getUint32(p, true) === 0x02014b50;) {
      const nl = c.getUint16(p + 28, true); if (td.decode(cd.subarray(p + 46, p + 46 + nl)) === "META-INF/com/android/metadata") { const at = c.getUint32(p + 42, true), h = new DataView(await blob.slice(at, at + 30).arrayBuffer()), s = at + 30 + h.getUint16(26, true) + h.getUint16(28, true), b = blob.slice(s, s + c.getUint32(p + 20, true)); return c.getUint16(p + 10, true) === 0 ? b.text() : new Response(b.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text(); }
      p += 46 + nl + c.getUint16(p + 30, true) + c.getUint16(p + 32, true);
    }
    return "";
  }
  async function image(f) { if (await f.slice(0, 8).text() !== "ANDROID!") throw fail(`«${f.name}» не похож на образ Android.`, `“${f.name}” does not look like an Android image.`); }

  /* the job ------------------------------------------------------------------ */
  const ask = (ru, en, want) => new Promise((ok, no) => { say(ru, en); st.prompt = [ru, en]; answer = async () => { try { const i = await connect(); if (!i.ok_device) throw fail(`Подключён другой телефон: ${i.device}.`, `A different phone is connected: ${i.device}.`); if (want.includes(i.mode)) { st.prompt = null; answer = null; ok(link); } else log(`Phone is in ${i.mode}, waiting for ${want.join(" / ")}`); } catch (e) { if (e.name !== "NotFoundError") log(`${e.message}`); } }; });
  async function phone(want, ru, en) { if (link && !link.usb.dev.opened) link = null; if (link && !link.info.ok_device) throw fail(`Подключён другой телефон: ${link.info.device}. Нужен ${CFG.device_name}.`, `A different phone is connected: ${link.info.device}. This needs ${CFG.device_name}.`); return link && want.includes(link.info.mode) ? link : ask(ru, en, want); }
  async function flash(l, img, slots, a, b) {
    if (l.info.unlocked === false) throw fail("Загрузчик заблокирован. Сначала разблокируйте его.", "The bootloader is locked. Unlock it first.");
    if (l.max && img.size > l.max) throw fail("Образ больше, чем телефон принимает за один раз.", "The image is larger than the phone accepts at once.");
    for (const [i, p] of slots.entries()) { const w = (b - a) / slots.length; await l.load(img, x => say(`Записываю ${p}`, `Writing ${p}`, a + w * (i + x * .9))); await l.cmd(`flash:${p}`, 120000); log(`Written: ${p}`); }
  }
  const FBRU = "Переведите телефон в Fastboot (выключите, затем питание + громкость вниз) и выберите его.", FBEN = "Put the phone into Fastboot (power off, then power + volume down) and choose it.";
  async function rom(o) {
    const blob = o.files.length > 1 ? new Blob(o.files) : o.files[0]; if (o.files.length > 1) log(`Joined ${o.files.length} parts, ${blob.size} bytes`);
    const meta = await metadata(blob), pre = (meta.match(/^pre-device=(.*)$/m) || [])[1]?.trim(); if (!meta) throw fail("В архиве нет описания OTA. Это не прошивка для sideload.", "The archive has no OTA metadata. It is not a sideload package."); if (pre && !pre.split(/[|,]/).some(known)) throw fail(`Эта прошивка для другого телефона: ${pre}.`, `This ROM is for a different phone: ${pre}.`); log(`OTA for: ${pre || "?"}`);
    if (o.recovery) await image(o.recovery);
    await verify(o, blob, 28);
    if (o.recovery) { const l = await phone(["fastboot"], FBRU, FBEN); await flash(l, o.recovery, ["recovery_a", "recovery_b"], 28, 36); try { await l.cmd("reboot-recovery", 5000); } catch { } await shut(); }
    let l = await phone(["sideload", "recovery"], "В Recovery откройте Apply update → Apply from ADB, затем выберите телефон.", "In Recovery open Apply update → Apply from ADB, then choose the phone.");
    if (l.info.mode === "recovery") { log("Switching recovery to ADB sideload"); await reboot(l, "sideload"); l = await ask("Телефон переходит в ADB Sideload. Когда режим появится на экране, выберите телефон ещё раз.", "The phone is switching to ADB Sideload. Once it shows up, choose the phone again.", ["sideload"]); }
    log("adb sideload started"); say("Прошиваю через ADB Sideload", "Flashing over ADB Sideload", 37); await sideload(l, blob, 37);
    o.mode === "clean" ? say("Прошито. Теперь в Recovery: Factory reset → Format data, затем перезагрузка.", "Flashed. Now in Recovery: Factory reset → Format data, then reboot.", 100) : say("Прошито. Перезагрузите телефон в систему.", "Flashed. Reboot the phone into the system.", 100);
  }
  async function recovery(o) {
    const img = o.files[0]; await image(img); await verify(o, img, 25); const l = await phone(["fastboot"], FBRU, FBEN);
    if (o.mode === "boot") { if (l.info.unlocked === false) throw fail("Загрузчик заблокирован. Сначала разблокируйте его.", "The bootloader is locked. Unlock it first."); await l.load(img, x => say("Передаю образ", "Sending the image", 25 + x * 65)); await l.cmd("boot", 30000); return say("Recovery запущено на один раз.", "Recovery is running, this time only.", 100); }
    await flash(l, img, ["recovery_a", "recovery_b"], 25, 95); try { await l.cmd("reboot-recovery", 5000); } catch { } say("Recovery записано в оба слота, телефон перезагружается в него.", "Recovery is written to both slots, the phone is rebooting into it.", 100);
  }

  window.BACK = {
    kind: "web", supported: !!navigator.usb, connect, _t: { sha256, metadata },
    async config() { return CFG ||= await (await fetch("../try/config.json")).json(); },
    async release() { await this.config(); const r = await fetch(`https://api.github.com/repos/param0/${CFG.repo}/releases/latest`); if (!r.ok) throw new Error("GitHub"); const d = await r.json(); return REL = { tag: d.tag_name, name: d.name, assets: d.assets.map(a => ({ name: a.name, size: a.size, url: a.browser_download_url, digest: a.digest })) }; },
    async phone() { return link?.info || { connected: false }; }, async state() { return { ...st, log: [...st.log] }; }, async reset() { st = fresh(); await shut(); }, answer: () => answer?.(),
    async start(o) { st = fresh(); st.stage = "work"; let lock; try { lock = await navigator.wakeLock?.request("screen"); } catch { } (CFG.kind === "rom" ? rom : recovery)(o).then(() => { st.stage = "done"; log("Done"); }).catch(e => { st.stage = "failed"; st.error = e.message; st.prompt = null; log(`ERROR: ${e.message}`); }).finally(() => { shut(); lock?.release?.(); }); }
  };
  navigator.usb?.addEventListener("disconnect", e => { if (link?.usb.dev === e.device) link = null; });
})();
