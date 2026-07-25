// Progressive enhancement only. The page is fully usable with JS disabled.
// Adds copy-to-clipboard buttons to CLI blocks that declare data-copy.
(() => {
  "use strict";
  const bars = document.querySelectorAll(".cli[data-copy] .cli__bar");
  bars.forEach((bar) => {
    const block = bar.closest(".cli");
    const source = block.querySelector(".cli__body");
    if (!source || !navigator.clipboard) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy";
    btn.textContent = "copy";
    btn.setAttribute("aria-label", "Copy command to clipboard");
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(source.innerText.trim());
        btn.textContent = "copied";
        btn.dataset.copied = "1";
        setTimeout(() => {
          btn.textContent = "copy";
          delete btn.dataset.copied;
        }, 1600);
      } catch {
        /* clipboard blocked; leave the command visible to select manually */
      }
    });
    bar.appendChild(btn);
  });
})();
