/* Back end for installer/run.py on 127.0.0.1. */
"use strict";
(() => {
  const api = async (p, body) => { const r = await fetch("/api/" + p, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json(); if (!r.ok) throw new Error(d.error || r.statusText); return d; };
  // files chosen in the browser are streamed to the installer; parts are appended in order, so they arrive already joined
  const send = (f, q, tick) => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open("PUT", `/api/upload?${new URLSearchParams(q)}`); x.upload.onprogress = e => tick(e.loaded); x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { } x.status === 200 ? ok(d) : no(new Error(d.error || `HTTP ${x.status}`)); }; x.onerror = () => no(new Error("The installer window was closed.")); x.send(f); });
  window.BACK = {
    kind: "local", config: () => api("config"), release: () => api("release"), phone: () => api("phone"), state: () => api("state"), reset: () => api("reset", {}),
    async start(o, say) {
      const all = [...o.files, ...(o.recovery ? [o.recovery] : [])], total = all.reduce((a, f) => a + f.size, 0) || 1; let done = 0; const ids = {};
      for (const f of all) {
        const rec = f === o.recovery, first = !rec && f === o.files[0], r = await send(f, { name: f.name, kind: rec ? "recovery" : "main", first: first || rec ? 1 : 0 }, n => say({ pct: Math.round((done + n) / total * 100), step: `Передаю установщику: ${f.name}`, step_en: `Handing over: ${f.name}` })); done += f.size; ids[rec ? "recovery_path" : "local_path"] = r.path;
      }
      return api("start", { mode: o.mode, arch_gb: o.arch_gb, lang: o.lang, local_path: o.local_path, ...ids });
    }
  };
})();
