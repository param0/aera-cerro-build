"use strict";
(() => {
  const root = document.documentElement, $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)], keep = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  const tell = m => { const f = $("#try iframe"); if (f) f.contentWindow.postMessage(m, "*"); };

  function language(l) { root.lang = root.dataset.lang = l; keep("lang", l); }
  $("#lang").onclick = () => { language(root.dataset.lang === "ru" ? "en" : "ru"); tell({ lang: root.dataset.lang }); };
  $("#theme").onclick = () => { root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; keep("theme", root.dataset.theme); tell({ theme: root.dataset.theme }); };
  addEventListener("message", e => { if (e.data && (e.data.lang === "ru" || e.data.lang === "en") && e.data.lang !== root.dataset.lang) language(e.data.lang); });

  // what works
  const about = $("#about"), wide = matchMedia("(min-width: 861px)");
  if (about) {
    function choose(t, open) {
      all(".tile").forEach(x => x.setAttribute("aria-pressed", String(x === t && (wide.matches || open))));
      about.lastElementChild.replaceChildren(t.querySelector("template").content.cloneNode(true)); about.classList.toggle("open", !!open);
    }
    const close = () => { about.classList.remove("open"); if (!wide.matches) all(".tile").forEach(x => x.setAttribute("aria-pressed", "false")); };
    all(".tile").forEach(t => { t.onclick = () => about.classList.contains("open") && t.getAttribute("aria-pressed") === "true" && !wide.matches ? close() : choose(t, true); });
    about.firstElementChild.onclick = close;
    if ($(".tile")) choose($(".tile"), false);
    all(".chips button").forEach(b => { b.onclick = () => { all(".chips button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); all(".tile").forEach(t => t.classList.toggle("dim", !!b.dataset.show && t.dataset.state !== b.dataset.show)); const t = $(".tile:not(.dim)"); if (t && wide.matches) choose(t, false); }; });
  }

  // the try-out copy of the installer is loaded only when somebody asks for it
  const cover = $("#try .cover");
  if (cover) cover.querySelector("button").onclick = () => { const f = document.createElement("iframe"); f.title = "Installer"; f.src = `try/?lang=${root.dataset.lang}&theme=${root.dataset.theme}`; cover.replaceWith(f); };

  // pictures
  const view = $("#view"), list = all("[data-full]"); let at = 0;
  const lang = () => root.dataset.lang, shown = b => [...b.querySelectorAll("img")].find(i => !i.lang || i.lang === lang());
  function show(i) { at = (i + list.length) % list.length; const b = list[at]; view.querySelector("img").src = shown(b).src; view.querySelector("p").textContent = b.querySelector(`span [lang=${lang()}]`)?.textContent || ""; if (!view.open) view.showModal(); }
  list.forEach((b, i) => { b.onclick = () => show(i); });
  if (view) {
    view.onclick = e => { if (e.target.tagName !== "IMG") view.close(); else show(at + 1); };
    view.addEventListener("keydown", e => { if (e.key === "ArrowRight") show(at + 1); if (e.key === "ArrowLeft") show(at - 1); });
  }
})();
