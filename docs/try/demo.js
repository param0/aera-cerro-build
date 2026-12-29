/* Mock backend for GitHub Pages try-out (docs/try/): runs the exact real installer UI with a simulated nubia Z60 Ultra. */
(() => {
  const realFetch = window.fetch.bind(window);
  let cfg = null;
  let state = { stage: "idle", step: "", step_en: "", pct: 0, log: [], error: "" };
  let timer = 0;

  function fakeRun(body) {
    clearInterval(timer);
    const lines = [
      "[demo] Simulated nubia Z60 Ultra (cerro, slot A, bootloader unlocked)",
      "[demo] Checking latest GitHub release & SHA-256 sums...",
      "[demo] Downloading release parts (cached / verified)...",
      "[demo] Checksum OK!",
      "[demo] Preparing phone & applying action: " + body.mode,
      "[demo] Writing partitions / flashing package...",
      "[demo] Done! In the real installer this runs on your connected phone."
    ];
    const steps = [
      [15, "Проверяю последний релиз на GitHub…", "Checking latest GitHub release…"],
      [35, "Скачиваю и сверяю контрольные суммы…", "Downloading and verifying checksums…"],
      [60, "Готовлю телефон к установке…", "Preparing phone for installation…"],
      [85, "Выполняю установку (пробный режим)…", "Running installation (try-out mode)…"],
      [100, "Готово! В настоящем установщике телефон перезагрузится в систему.", "Done! In the real installer the phone restarts into the system."]
    ];
    let i = 0;
    state = { stage: "work", step: steps[0][1], step_en: steps[0][2], pct: 8, log: [lines[0]], error: "" };
    timer = setInterval(() => {
      i++;
      if (i < steps.length) {
        state.pct = steps[i][0];
        state.step = steps[i][1];
        state.step_en = steps[i][2];
        state.log.push(lines[Math.min(i, lines.length - 1)]);
      }
      if (i >= steps.length - 1) {
        clearInterval(timer);
        state.stage = "done";
        state.log.push(lines[lines.length - 1]);
      }
    }, 650);
  }

  window.fetch = async (url, init) => {
    const u = String(url);
    if (!u.startsWith("/api/")) return realFetch(url, init);
    const p = u.slice(5);
    const ok = d => new Response(JSON.stringify(d), { status: 200, headers: { "Content-Type": "application/json" } });
    if (p === "config") {
      if (!cfg) cfg = await (await realFetch("config.json")).json();
      return ok(cfg);
    }
    if (p === "phone") {
      if (!cfg) cfg = await (await realFetch("config.json")).json();
      return ok({ connected: true, mode: cfg.demo_mode || "recovery", serial: "CERRO-DEMO-01", device: "cerro", model: "NX721J", slot: "a", unlocked: true, has_tools: true, ok_device: true });
    }
    if (p === "release") {
      if (!cfg) cfg = await (await realFetch("config.json")).json();
      return ok({ tag: cfg.version, name: cfg.title_en });
    }
    if (p === "state") return ok(state);
    if (p === "start") { fakeRun(JSON.parse(init?.body || "{}")); return ok({ ok: true }); }
    if (p === "reset") { clearInterval(timer); state = { stage: "idle", step: "", step_en: "", pct: 0, log: [], error: "" }; return ok({ ok: true }); }
    return new Response('{"error":"not found"}', { status: 404 });
  };
})();
