// Progressive enhancement only. The page is fully usable, and fully visible, with JS
// disabled or reduced motion on; this adds copy buttons and staggered scroll reveals.
(() => {
  "use strict";

  // Signal that JS is on, so the reveal styles (which start hidden) can apply. Without
  // this class, [data-reveal] elements render at their final, visible state.
  document.documentElement.classList.add("js");

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- Copy buttons on CLI blocks ---
  // Copy `text`, using the async Clipboard API when available (secure contexts) and a
  // textarea + execCommand fallback otherwise (e.g. plain http on a LAN IP).
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fall through to the legacy path */
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  document.querySelectorAll(".cli[data-copy] .cli__bar").forEach((bar) => {
    const source = bar.closest(".cli").querySelector(".cli__body");
    if (!source) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy";
    btn.textContent = "copy";
    btn.setAttribute("aria-label", "Copy command to clipboard");
    btn.addEventListener("click", async () => {
      // Copy the command itself, without the leading "$ " shell prompt.
      const text = source.innerText.replace(/^[ \t]*\$[ \t]?/gm, "").trim();
      const ok = await copyText(text);
      btn.textContent = ok ? "copied" : "copy failed";
      if (ok) {
        btn.dataset.copied = "1";
        if (text && typeof window.gtag === "function") {
          try {
            const firstLine = text.split(/\r?\n|\r/)[0] || "";
            window.gtag("event", "copy_command", {
              page_path: window.location.pathname,
              command_preview: firstLine.trim().slice(0, 60).trimEnd(),
            });
          } catch {
            /* analytics must never break clipboard UX */
          }
        }
      }
      setTimeout(() => {
        btn.textContent = "copy";
        delete btn.dataset.copied;
      }, 1600);
    });
    bar.appendChild(btn);
  });

  // --- Accessible tabs (click + ArrowLeft/ArrowRight/Home/End) ---
  document.querySelectorAll("[data-tabs]").forEach((root) => {
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    const panels = [...root.querySelectorAll('[role="tabpanel"]')];
    if (tabs.length === 0 || panels.length === 0) return;

    const activate = (nextTab, focus) => {
      const targetId = nextTab.getAttribute("aria-controls");
      tabs.forEach((tab) => {
        const selected = tab === nextTab;
        tab.setAttribute("aria-selected", selected ? "true" : "false");
        tab.tabIndex = selected ? 0 : -1;
      });
      panels.forEach((panel) => {
        panel.hidden = panel.id !== targetId;
      });
      if (focus) nextTab.focus();
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener("click", () => activate(tab, false));
      tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          activate(tabs[(idx + 1) % tabs.length], true);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          activate(tabs[(idx - 1 + tabs.length) % tabs.length], true);
        } else if (event.key === "Home") {
          event.preventDefault();
          activate(tabs[0], true);
        } else if (event.key === "End") {
          event.preventDefault();
          activate(tabs[tabs.length - 1], true);
        }
      });
    });
  });

  // --- Scroll reveals (also drives the pipeline bars and proof bars) ---
  const revealables = document.querySelectorAll("[data-reveal], .pipe, .bars");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    revealables.forEach((el) => el.classList.add("in"));
    return;
  }
  const reveal = (el) => el.classList.add("in");
  const io = new IntersectionObserver(
    (entries, obs) => {
      // Stagger siblings that enter together for a hand-choreographed feel.
      entries
        .filter((e) => e.isIntersecting)
        .forEach((entry, i) => {
          setTimeout(() => reveal(entry.target), i * 80);
          obs.unobserve(entry.target);
        });
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0.15 },
  );
  revealables.forEach((el) => io.observe(el));

  // Failsafe: never leave content hidden if the observer can't fire (backgrounded tab,
  // headless render, no scroll). Content always ends visible; the reveal only enhances.
  const revealAll = () => revealables.forEach(reveal);
  window.addEventListener("load", () => setTimeout(revealAll, 1500));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) revealAll();
  });
})();
