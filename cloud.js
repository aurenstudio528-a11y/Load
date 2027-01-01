
/* Radar Local — modo público, sem login e sem sincronização por conta */
(() => {
"use strict";

const APP_SCRIPTS = [
  "campanha.js?v=v12",
  "vendas-core.js?v=v14",
  "vendas.js?v=v14",
  "app.js?v=v14",
  "perso.js?v=v11",
  "radar.js?v=v9"
];

let live = false;

/* Compatibilidade com os módulos existentes */
window.RLCloud = {
  user: null,
  touch() {},
  signOut() {},
  sync: async () => ({ local: true })
};

/* Mantém a função de mesclagem disponível */
function merge(b, l, r) {
  if (l === undefined) return r;
  if (r === undefined) return l;

  if (
    l && r &&
    typeof l === "object" &&
    typeof r === "object" &&
    !Array.isArray(l) &&
    !Array.isArray(r)
  ) {
    const out = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      out[k] = merge(b?.[k], l[k], r[k]);
    }
    return out;
  }

  return l;
}

window.RLCloudTest = { merge };

/* Carrega o sistema sem passar pelo login */
function loadApp() {
  if (live) return;
  live = true;

  document.getElementById("rl-gate")?.remove();

  const observer = new MutationObserver(() => {
    const main = document.querySelector('main[data-page="settings"]');

    if (main && !main.querySelector(".rl-account")) {
      const account = document.createElement("section");
      account.className = "card rl-account";

      account.innerHTML = `
        <h2>Armazenamento local</h2>
        <p>Seus dados ficam salvos neste navegador.</p>
      `;

      main.append(account);
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  let index = 0;

  function next() {
    if (index >= APP_SCRIPTS.length) return;

    const script = document.createElement("script");
    script.src = APP_SCRIPTS[index++];
    script.async = false;

    script.onload = next;

    script.onerror = () => {
      console.error("Falha ao carregar módulo:", script.src);
    };

    document.body.appendChild(script);
  }

  next();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", loadApp, { once: true });
} else {
  loadApp();
}

})();
