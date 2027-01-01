/* Radar Local — perfil e aparência. Guardado no IndexedDB "radarlocal-perso" e sincronizado pelo cloud.js. */
(() => {
"use strict";
const DB = "radarlocal-perso", MB = 1048576;
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const weak = () => (navigator.deviceMemory || 8) <= 2 || !!navigator.connection?.saveData;

const COLLECTIONS = [["abstract","Abstract 3D"],["cine","Dark Cinematic"],["red","Red Technology"],["fut","Futuristic"],["metal","Metallic"],["mini","Minimalist"],["dig","Digital Art"],["geo","Geometric"],["grad","Gradient"],["prem","Premium Dark"]];
const WALLS = COLLECTIONS.flatMap(([k, n]) => [1, 2].map(i => ({ id: `${k}-${i}`, cat: k, name: `${n} ${i}`, src: `wp-${k}-${i}.webp` })));
const ACCENTS = [["verde","Verde","#449070"],["vinho","Vinho","#9c2f4d"],["vermelho","Vermelho","#c43a3f"],["azul","Azul","#3f7fb8"],["violeta","Violeta","#7d63c4"],["ambar","Âmbar","#b4822f"],["grafite","Grafite","#8a8f98"]];
const SURFACES = [["vidro","Vidro"],["solido","Sólido"],["plano","Plano"]];
const LIGHTS = [["cinema","Cinema"],["suave","Suave"],["off","Sem luz"]];

const DEF_LOOK = { wall: "", intensity: 100, darken: 35, blur: 0, x: 50, y: 50, scale: 100, alpha: 22, fx: 100, animated: false, accent: "verde", surface: "vidro", light: "cinema" };
const DEF_PROFILE = { name: "", bio: "", role: "", company: "", city: "", extra: "", links: [], banner: "", bx: 50, by: 50, bz: 100 };
const RANGE = { intensity:[10,100], darken:[0,85], blur:[0,30], x:[0,100], y:[0,100], scale:[100,200], alpha:[0,60], fx:[0,100], bx:[0,100], by:[0,100], bz:[100,250] };
const MAX = { name: 50, bio: 280, role: 60, company: 60, city: 60, extra: 300 };

/* ---------- persistência ---------- */
const idb = (mode, run) => new Promise((ok, no) => {
  const o = indexedDB.open(DB, 1);
  o.onupgradeneeded = () => o.result.createObjectStore("kv");
  o.onerror = () => no(o.error);
  o.onsuccess = () => {
    const d = o.result, t = d.transaction("kv", mode), q = run(t.objectStore("kv"));
    t.oncomplete = () => { d.close(); ok(q?.result); };
    t.onerror = t.onabort = () => { d.close(); no(t.error); };
  };
});
const get = k => idb("readonly", s => s.get(k));

/* preferências corrompidas voltam ao padrão, campo a campo */
function clean(def, raw) {
  const out = { ...def };
  if (!raw || typeof raw !== "object") return out;
  for (const k in def) {
    const v = raw[k];
    if (RANGE[k]) { if (Number.isFinite(v)) out[k] = Math.min(RANGE[k][1], Math.max(RANGE[k][0], v)); }
    else if (k === "links") { if (Array.isArray(v)) out[k] = v.filter(u => typeof u === "string" && safeUrl(u)).slice(0, 5); }
    else if (typeof v === typeof def[k]) out[k] = MAX[k] ? v.slice(0, MAX[k]) : v;
  }
  return out;
}
function safeUrl(u) {
  try { const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") && x.hostname.includes(".") && u.length <= 200 ? x.href : ""; }
  catch { return ""; }
}

const state = { look: { ...DEF_LOOK }, profile: { ...DEF_PROFILE }, files: {} };
async function load() {
  try {
    state.look = clean(DEF_LOOK, await get("look"));
    state.profile = clean(DEF_PROFILE, await get("profile"));
    for (const k of ["avatar", "banner", "wall"]) { const b = await get("file:" + k); if (b instanceof Blob) state.files[k] = b; }
  } catch (e) { console.warn("Personalização indisponível:", e); }
}

/* ---------- arquivos: o conteúdo decide o formato, não a extensão ---------- */
async function sniff(f) {
  const b = new Uint8Array(await f.slice(0, 16).arrayBuffer()), s = String.fromCharCode(...b);
  if (b[0] === 0x89 && s.slice(1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (s.startsWith("GIF87a") || s.startsWith("GIF89a")) return "image/gif";
  if (s.startsWith("RIFF") && s.slice(8, 12) === "WEBP") return "image/webp";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (s.slice(4, 8) === "ftyp" && /^(isom|iso2|mp41|mp42|avc1|M4V )/.test(s.slice(8, 12))) return "video/mp4";
  return "";
}
async function checkFile(f, { video = false, max = 10 } = {}) {
  const type = await sniff(f);
  if (!type || (!video && type.startsWith("video"))) throw new Error(video ? "Use PNG, JPG, WEBP, GIF, MP4 ou WEBM." : "Use PNG, JPG, WEBP ou GIF.");
  const limit = type.startsWith("video") ? 20 : max;
  if (f.size > limit * MB) throw new Error(`Arquivo grande demais: o limite é ${limit} MB.`);
  const blob = f.slice(0, f.size, type);
  if (type.startsWith("video")) await videoMeta(blob);
  else {
    const img = await createImageBitmap(blob).catch(() => { throw new Error("A imagem está corrompida ou não pôde ser lida."); });
    const px = img.width * img.height; img.close();
    if (px > 40e6) throw new Error("A imagem tem resolução alta demais (máximo de 40 megapixels).");
  }
  return blob;
}
const videoMeta = blob => new Promise((ok, no) => {
  const v = document.createElement("video"), u = URL.createObjectURL(blob);
  const end = err => { clearTimeout(t); URL.revokeObjectURL(u); err ? no(new Error("O vídeo não pôde ser lido.")) : ok(); };
  const t = setTimeout(() => end(true), 8000);
  v.muted = true; v.preload = "metadata"; v.onloadedmetadata = () => end(!v.videoWidth); v.onerror = () => end(true); v.src = u;
});
async function firstFrame(blob) {
  const img = await createImageBitmap(blob), k = Math.min(1, 1920 / img.width), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); img.close();
  return new Promise(ok => c.toBlob(ok, "image/webp", .86));
}

const urls = new Map();
const urlOf = blob => { if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob)); return urls.get(blob); };
function sweep(keep) { for (const [b, u] of urls) if (!keep.includes(b)) { URL.revokeObjectURL(u); urls.delete(b); } }

/* ---------- aplicação global ---------- */
let draft = null, wallKey = "", job = 0;
const view = () => draft || state;
const logged = () => !!document.querySelector(".app");

function apply() {
  const { look: l, profile: p, files } = view(), on = logged();
  const accent = ACCENTS.find(a => a[0] === l.accent) || ACCENTS[0];
  on && l.accent !== "verde" ? root.style.setProperty("--g", accent[2]) : root.style.removeProperty("--g");
  const hasWall = on && !!(l.wall === "custom" ? files.wall : WALLS.some(w => w.id === l.wall));
  root.classList.toggle("rl-wall-on", hasWall);
  for (const [n, v] of SURFACES) root.classList.toggle("rl-s-" + n, on && l.surface === n && (n !== "vidro" || hasWall));
  for (const [n] of LIGHTS) root.classList.toggle("rl-l-" + n, on && l.light === n);
  const set = (k, v) => root.style.setProperty(k, v);
  set("--rl-op", l.intensity / 100); set("--rl-dark", l.darken / 100); set("--rl-blur", l.blur + "px");
  set("--rl-pos", `${l.x}% ${l.y}%`); set("--rl-scale", l.scale / 100); set("--rl-solid", (100 - l.alpha) + "%"); set("--rl-fx", on ? l.fx / 100 : 1);
  root.classList.toggle("rl-has-avatar", on && !!files.avatar);
  on && files.avatar ? set("--rl-avatar", `url("${urlOf(files.avatar)}")`) : root.style.removeProperty("--rl-avatar");
  root.classList.toggle("rl-has-name", on && !!p.name);
  on && p.name ? set("--rl-name", JSON.stringify(p.name).replace(/\\u[0-9a-f]{4}|\\[nrtbf]/g, " ")) : root.style.removeProperty("--rl-name");
  renderWall(hasWall ? l : null, files.wall);
}

async function renderWall(l, file) {
  const animate = !!l && l.animated && !reduce.matches && !weak();
  const src = !l ? "" : l.wall === "custom" ? urlOf(file) : WALLS.find(w => w.id === l.wall).src;
  const key = src + "|" + animate;
  let host = document.getElementById("rl-wall");
  if (key === wallKey && (host || !src)) return;
  wallKey = key;
  const me = ++job;
  if (!src) { host?.remove(); return; }
  if (!host) { host = document.createElement("div"); host.id = "rl-wall"; host.setAttribute("aria-hidden", "true"); document.body.prepend(host); }
  let el;
  try {
    const type = l.wall === "custom" ? file.type : "";
    if (type.startsWith("video")) {
      el = document.createElement("video");
      Object.assign(el, { muted: true, loop: true, playsInline: true, autoplay: animate, preload: "auto" });
      if (!animate) el.onloadeddata = () => el.pause();
      el.src = src;
    } else {
      el = new Image();
      /* GIF e WEBP podem ser animados: sem animação, mostra só o primeiro quadro */
      el.src = !animate && (type === "image/gif" || type === "image/webp") ? urlOf(await firstFrame(file)) : src;
      el.alt = ""; el.decoding = "async";
    }
  } catch { return; }
  if (me !== job) return;
  el.className = animate ? "rl-drift" : "";
  host.replaceChildren(el, document.createElement("i"));
}
document.addEventListener("visibilitychange", () => {
  const v = document.querySelector("#rl-wall video");
  if (!v) return;
  document.hidden ? v.pause() : v.autoplay && v.play().catch(() => {});
});
reduce.addEventListener?.("change", apply);

/* ---------- interface ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "value" || k === "checked") e[k] = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
const btn = (label, onclick, cls = "", props = {}) => h("button", { type: "button", class: "btn " + cls, onclick, ...props }, label);
let panel = null, opener = null, dirty = false, busy = 0;

function toast(msg) {
  const t = h("div", { class: "toast", role: "status" }, msg);
  document.body.append(t); setTimeout(() => t.remove(), 3200);
}
function fail(msg) { const a = panel?.querySelector(".rl-error"); if (!a) return toast(msg); a.textContent = msg; a.hidden = !msg; if (msg) a.scrollIntoView({ block: "nearest" }); }
function change(fn) { fn(); dirty = true; apply(); panel?.querySelector(".rl-save")?.removeAttribute("disabled"); }

function filePick(label, accept, onFile) {
  const input = h("input", { type: "file", accept, onchange: async () => {
    const f = input.files[0]; input.value = "";
    if (!f) return;
    const d = draft; busy++; fail(""); panel.classList.add("rl-busy");
    try { await onFile(f, d); } catch (e) { fail(e.message || "Não foi possível ler o arquivo."); }
    finally { busy--; if (!busy) panel?.classList.remove("rl-busy"); }
  } });
  return h("label", { class: "btn file" }, label, input);
}
function slider(label, obj, key, unit, after) {
  const out = h("output", null, obj[key] + unit);
  return h("label", { class: "rl-range" }, h("span", null, label, out),
    h("input", { type: "range", min: RANGE[key][0], max: RANGE[key][1], value: obj[key], oninput: e => change(() => { obj[key] = +e.target.value; out.textContent = obj[key] + unit; after?.(); }) }));
}
function choices(label, list, obj, key) {
  const box = h("div", { class: "chips", role: "group", "aria-label": label });
  const draw = () => box.replaceChildren(...list.map(([v, n, color]) =>
    h("button", { type: "button", class: obj[key] === v ? "on" : "", "aria-pressed": String(obj[key] === v), onclick: () => change(() => { obj[key] = v; draw(); }) },
      color ? h("i", { class: "rl-dot", style: "background:" + color }) : null, n)));
  draw();
  return h("div", null, h("h4", null, label), box);
}
/* arrastar a pré-visualização para reposicionar */
function draggable(el, obj, kx, ky, after) {
  el.addEventListener("pointerdown", e => {
    el.setPointerCapture(e.pointerId);
    let px = e.clientX, py = e.clientY;
    const move = m => change(() => {
      const r = el.getBoundingClientRect();
      obj[kx] = Math.round(Math.min(100, Math.max(0, obj[kx] - (m.clientX - px) / r.width * 100)));
      obj[ky] = Math.round(Math.min(100, Math.max(0, obj[ky] - (m.clientY - py) / r.height * 100)));
      px = m.clientX; py = m.clientY; after();
    });
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.dispatchEvent(new Event("rl-sync")); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  });
}

/* ---------- aparência ---------- */
function appearanceBody() {
  const l = draft.look;
  let cat = "";
  const tabs = h("div", { class: "tabs" }), grid = h("div", { class: "rl-grid" });
  const custom = h("div", { class: "actions" }), adjust = h("div", null);
  const pick = id => change(() => { l.wall = id; drawGrid(); drawAdjust(); });
  function drawTabs() {
    tabs.replaceChildren(...[["", "Todas"], ...COLLECTIONS].map(([k, n]) => h("button", { type: "button", class: cat === k ? "on" : "", onclick: () => { cat = k; drawTabs(); drawGrid(); } }, n)));
  }
  function thumb(id, name, media) {
    return h("button", { type: "button", class: "rl-thumb" + (l.wall === id ? " on" : ""), "aria-pressed": String(l.wall === id), "aria-label": name, onclick: () => pick(id) }, media, h("span", null, name));
  }
  function drawGrid() {
    const list = WALLS.filter(w => !cat || w.cat === cat).map(w => thumb(w.id, w.name, h("img", { src: w.src, alt: "", loading: "lazy", decoding: "async" })));
    if (!cat) {
      list.unshift(thumb("", "Original", h("div", { class: "rl-orig" })));
      const f = draft.files.wall;
      if (f) list.splice(1, 0, thumb("custom", "Minha imagem", f.type.startsWith("video") ? h("video", { src: urlOf(f), muted: true, preload: "metadata" }) : h("img", { src: urlOf(f), alt: "" })));
    }
    grid.replaceChildren(...list);
  }
  function drawCustom() {
    custom.replaceChildren(...[
      filePick(draft.files.wall ? "Substituir minha imagem" : "Enviar imagem ou vídeo", "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm", async (f, d) => {
        const blob = await checkFile(f, { video: true });
        if (d !== draft) return;
        change(() => { d.files.wall = blob; d.look.wall = "custom"; if (/video|gif/.test(blob.type)) d.look.animated = true; });
        render();
      }),
      draft.files.wall ? btn("Remover", () => { change(() => { delete draft.files.wall; if (l.wall === "custom") l.wall = ""; }); render(); }, "danger") : null
    ].filter(Boolean));
  }
  function drawAdjust() {
    if (!l.wall) return adjust.replaceChildren(h("p", { class: "note" }, "Escolha um wallpaper para liberar os ajustes de imagem."));
    const anim = h("label", { class: "check-row" }, h("input", { type: "checkbox", checked: l.animated, onchange: e => change(() => { l.animated = e.target.checked; }) }), "Fundo animado (movimento lento; GIF e vídeo tocam)");
    adjust.replaceChildren(
      h("h4", null, "Imagem de fundo"),
      slider("Intensidade da imagem", l, "intensity", "%"), slider("Escurecimento", l, "darken", "%"), slider("Desfoque", l, "blur", "px"),
      slider("Posição horizontal", l, "x", "%"), slider("Posição vertical", l, "y", "%"), slider("Tamanho", l, "scale", "%"),
      slider("Transparência dos cartões", l, "alpha", "%"), anim,
      ...(reduce.matches ? [h("p", { class: "note" }, "Seu aparelho pede menos movimento, então o fundo fica parado.")] : weak() ? [h("p", { class: "note" }, "Para economizar memória ou dados, o fundo fica parado neste aparelho.")] : [])
    );
  }
  drawTabs(); drawGrid(); drawCustom(); drawAdjust();
  return [
    h("h4", null, "Galeria de wallpapers"), tabs, grid, custom,
    h("p", { class: "muted rl-hint" }, "Imagens até 10 MB; vídeos MP4 ou WEBM até 20 MB."),
    adjust,
    choices("Cor de destaque", ACCENTS, l, "accent"), choices("Superfície dos cartões", SURFACES, l, "surface"), choices("Iluminação", LIGHTS, l, "light"),
    slider("Intensidade dos efeitos", l, "fx", "%")
  ];
}

/* ---------- perfil ---------- */
const login = () => { try { return JSON.parse(localStorage.getItem("radarlocal.account"))?.user || ""; } catch { return ""; } };
const initials = () => (draft.profile.name || login() || "?").trim().slice(0, 1).toUpperCase();
const bannerSrc = () => draft.profile.banner === "custom" ? (draft.files.banner ? urlOf(draft.files.banner) : "") : WALLS.find(w => w.id === draft.profile.banner)?.src || "";

function profileBody() {
  const p = draft.profile;
  const bImg = h("img", { alt: "", draggable: "false" }), banner = h("div", { class: "rl-banner" }, bImg);
  const av = h("div", { class: "rl-av" }), title = h("b"), sub = h("small"), about = h("p"), linkBox = h("div", { class: "rl-links" });
  const adjust = h("div", null), gallery = h("div", { class: "rl-grid rl-strip" });
  function position() { bImg.style.objectPosition = `${p.bx}% ${p.by}%`; bImg.style.transformOrigin = `${p.bx}% ${p.by}%`; bImg.style.transform = `scale(${p.bz / 100})`; }
  function preview() {
    const src = bannerSrc();
    bImg.hidden = !src; if (src && bImg.getAttribute("src") !== src) bImg.src = src;
    position();
    av.textContent = draft.files.avatar ? "" : initials();
    av.style.backgroundImage = draft.files.avatar ? `url("${urlOf(draft.files.avatar)}")` : "";
    title.textContent = p.name || login();
    sub.textContent = ["@" + login(), p.role, p.company, p.city].filter(Boolean).join(" · ");
    about.textContent = [p.bio, p.extra].filter(Boolean).join("\n\n");
    linkBox.replaceChildren(...p.links.map(safeUrl).filter(Boolean).map(u => h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, new URL(u).hostname.replace(/^www\./, ""))));
  }
  function drawBanner() {
    gallery.replaceChildren(
      h("button", { type: "button", class: "rl-thumb" + (p.banner ? "" : " on"), "aria-label": "Banner original", onclick: () => change(() => { p.banner = ""; drawBanner(); preview(); }) }, h("div", { class: "rl-orig" }), h("span", null, "Original")),
      ...WALLS.map(w => h("button", { type: "button", class: "rl-thumb" + (p.banner === w.id ? " on" : ""), "aria-label": w.name, onclick: () => change(() => { Object.assign(p, { banner: w.id, bx: 50, by: 50, bz: 100 }); drawBanner(); preview(); }) }, h("img", { src: w.src, alt: "", loading: "lazy" }), h("span", null, w.name))));
    adjust.replaceChildren(...(p.banner ? [slider("Banner: horizontal", p, "bx", "%", position), slider("Banner: vertical", p, "by", "%", position), slider("Banner: zoom", p, "bz", "%", position)] : []));
  }
  draggable(banner, p, "bx", "by", position);
  banner.addEventListener("rl-sync", drawBanner);
  const field = (label, key, area) => {
    const count = h("small", null, `${p[key].length}/${MAX[key]}`);
    return h("label", null, h("span", { class: "rl-lab" }, label, count),
      h(area ? "textarea" : "input", { maxlength: MAX[key], rows: area ? 3 : false, value: p[key], oninput: e => change(() => { p[key] = e.target.value; count.textContent = `${p[key].length}/${MAX[key]}`; preview(); }) }));
  };
  const links = h("textarea", { rows: 3, placeholder: "https://seusite.com.br", value: p.links.join("\n"), "aria-describedby": "rl-link-help", oninput: e => change(() => {
    const all = e.target.value.split("\n").map(s => s.trim()).filter(Boolean);
    p.links = all.filter(safeUrl).slice(0, 5);
    const bad = all.length - all.filter(safeUrl).length;
    help.textContent = bad ? `${bad} link inválido não será salvo. Comece com https://` : all.length > 5 ? "Só os 5 primeiros serão salvos." : "Um por linha, até 5.";
    preview();
  }) });
  const help = h("small", { id: "rl-link-help" }, "Um por linha, até 5.");
  const photo = h("div", { class: "actions" },
    filePick(draft.files.avatar ? "Trocar foto" : "Enviar foto", "image/png,image/jpeg,image/webp,image/gif", async (f, d) => { const blob = await checkFile(f, { max: 8 }); if (d === draft) await cropper(blob, d); }),
    draft.files.avatar ? btn("Remover foto", () => { change(() => delete draft.files.avatar); render(); }, "danger") : null);
  drawBanner(); preview();
  return [
    h("div", { class: "rl-card" }, banner, h("div", { class: "rl-id" }, av, h("div", null, title, sub)), about, linkBox),
    photo,
    h("h4", null, "Banner"),
    h("div", { class: "actions" }, filePick("Enviar banner", "image/png,image/jpeg,image/webp,image/gif", async (f, d) => {
      const blob = await checkFile(f);
      if (d !== draft) return;
      change(() => { d.files.banner = blob; Object.assign(d.profile, { banner: "custom", bx: 50, by: 50, bz: 100 }); });
      drawBanner(); preview();
    })),
    gallery, h("p", { class: "muted rl-hint" }, "PNG, JPG, WEBP ou GIF até 10 MB. Arraste o banner para enquadrar."), adjust,
    h("h4", null, "Informações"),
    field("Nome de exibição", "name"),
    h("p", { class: "muted rl-hint" }, `Nome de usuário: @${login()} (para trocar, use “Meus dados” no menu da conta).`),
    field("Biografia", "bio", true), field("Cargo ou profissão", "role"), field("Empresa", "company"), field("Cidade", "city"), field("Informações complementares", "extra", true),
    h("label", null, "Links externos", links, help)
  ];
}

/* recorte da foto: arrastar e zoom, saída quadrada de 512 px (GIF vira imagem parada) */
async function cropper(blob, d) {
  const img = await createImageBitmap(blob), S = 512, c = h("canvas", { width: S, height: S, class: "rl-crop", "aria-label": "Recorte da foto. Arraste para reposicionar." });
  const s = { zoom: 100, x: 0, y: 0 };
  const draw = () => {
    const k = Math.max(S / img.width, S / img.height) * s.zoom / 100, w = img.width * k, hh = img.height * k;
    s.x = Math.min((w - S) / 2, Math.max((S - w) / 2, s.x)); s.y = Math.min((hh - S) / 2, Math.max((S - hh) / 2, s.y));
    const g = c.getContext("2d"); g.clearRect(0, 0, S, S); g.drawImage(img, (S - w) / 2 + s.x, (S - hh) / 2 + s.y, w, hh);
  };
  c.addEventListener("pointerdown", e => {
    c.setPointerCapture(e.pointerId); let px = e.clientX, py = e.clientY;
    c.onpointermove = m => { const k = S / c.getBoundingClientRect().width; s.x += (m.clientX - px) * k; s.y += (m.clientY - py) * k; px = m.clientX; py = m.clientY; draw(); };
    c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; };
  });
  const close = () => { box.remove(); img.close(); };
  const box = h("div", { class: "rl-cropbox", role: "dialog", "aria-label": "Recortar foto" }, h("div", { class: "rl-cropcard" },
    h("h2", null, "Enquadrar foto"), c,
    h("label", null, "Zoom", h("input", { type: "range", min: 100, max: 300, value: 100, oninput: e => { s.zoom = +e.target.value; draw(); } })),
    h("div", { class: "actions" }, btn("Voltar", close), btn("Usar foto", () => c.toBlob(out => { close(); if (d !== draft || !out) return; change(() => { d.files.avatar = out; }); render(); }, "image/webp", .9), "primary"))));
  panel.append(box); draw();
}

/* ---------- painel ---------- */
let kind = "";
function render() {
  if (!panel) return;
  const body = panel.querySelector(".rl-body"), top = body.scrollTop;
  body.replaceChildren(...(kind === "profile" ? profileBody() : appearanceBody()));
  body.scrollTop = top;
}
async function save() {
  const b = panel.querySelector(".rl-save"), d = draft;
  if (busy) return fail("Aguarde o arquivo terminar de carregar.");
  b.disabled = true; b.textContent = "Salvando…";
  try {
    await idb("readwrite", s => {
      s.put(d.look, "look"); s.put(d.profile, "profile");
      for (const k of ["avatar", "banner", "wall"]) d.files[k] ? s.put(d.files[k], "file:" + k) : s.delete("file:" + k);
    });
  } catch (e) {
    b.disabled = false; b.textContent = "Salvar";
    return fail(e?.name === "QuotaExceededError" ? "Sem espaço neste aparelho. Use um arquivo menor." : "Não foi possível salvar. Verifique se o navegador permite armazenar dados.");
  }
  Object.assign(state, { look: { ...d.look }, profile: { ...d.profile, links: [...d.profile.links] }, files: { ...d.files } });
  close(true); toast("Alterações salvas"); window.RLCloud?.touch();
}
function restore() {
  if (!confirm(kind === "profile" ? "Limpar foto, banner e informações do perfil? Só vale depois de salvar." : "Voltar à aparência original? Só vale depois de salvar.")) return;
  change(() => {
    if (kind === "profile") { Object.assign(draft.profile, DEF_PROFILE, { links: [] }); delete draft.files.avatar; delete draft.files.banner; }
    else { Object.assign(draft.look, DEF_LOOK); delete draft.files.wall; }
  });
  render();
}
function open(which) {
  if (panel) close(true);
  kind = which === "profile" ? "profile" : "appearance";
  opener = document.activeElement; dirty = false;
  draft = { look: { ...state.look }, profile: { ...state.profile, links: [...state.profile.links] }, files: { ...state.files } };
  const title = kind === "profile" ? "Meu perfil" : "Aparência";
  panel = h("div", { class: "rl-overlay " + kind, onclick: e => { if (e.target === panel) cancel(); } },
    h("section", { class: "rl-panel", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("header", null, h("h2", null, title),
        kind === "appearance" ? btn("Ver fundo", () => panel.classList.toggle("rl-peek"), "rl-peekbtn") : null,
        h("button", { type: "button", class: "icon-btn", "aria-label": "Fechar", onclick: () => cancel() }, "×")),
      h("div", { class: "rl-error alert", role: "alert", hidden: true }),
      h("div", { class: "rl-body" }),
      h("footer", null, btn("Restaurar padrão", restore), btn("Cancelar", () => cancel()), btn("Salvar", save, "primary rl-save", { disabled: true }))));
  document.body.append(panel); document.body.classList.add("rl-lock");
  render(); panel.querySelector("header .icon-btn").focus();
}
function cancel() { if (dirty && !confirm("Descartar as alterações não salvas?")) return; close(); }
function close(now) {
  const el = panel; if (!el) return;
  panel = null; draft = null; document.body.classList.remove("rl-lock"); apply();
  sweep([...Object.values(state.files)]); wallKey = ""; apply();
  el.classList.add("rl-closing"); setTimeout(() => el.remove(), now || reduce.matches ? 0 : 220);
  opener?.isConnected && opener.focus();
}
addEventListener("keydown", e => {
  if (!panel) return;
  if (e.key === "Escape") { const c = panel.querySelector(".rl-cropbox"); c ? c.querySelector(".btn").click() : cancel(); }
  if (e.key === "Tab") {
    const scope = panel.querySelector(".rl-cropbox") || panel;
    const all = [...scope.querySelectorAll("button,input,textarea,a[href]")].filter(x => !x.disabled && x.offsetParent);
    if (!all.length) return;
    const first = all[0], last = all.at(-1);
    if (!scope.contains(document.activeElement) || (!e.shiftKey && document.activeElement === last)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  }
});

async function wipe() {
  state.look = { ...DEF_LOOK }; state.profile = { ...DEF_PROFILE, links: [] }; state.files = {};
  try { await idb("readwrite", s => s.clear()); } catch {}
  apply();
}

/* acrescenta o atalho na tela de Configurações e reaplica ao entrar/sair */
function hook() {
  const main = document.querySelector('main[data-page="settings"]');
  if (main && !main.querySelector(".rl-entry")) {
    main.append(h("section", { class: "card rl-entry" }, h("h2", null, "Aparência e perfil"),
      h("p", { class: "muted" }, "Wallpaper, cores, foto e banner. Ficam salvos na sua conta e aparecem em outros aparelhos. Não entram no arquivo de backup."),
      h("div", { class: "actions" }, btn("Aparência", () => open("appearance")), btn("Meu perfil", () => open("profile")))));
  }
}
let wasLogged = false;
window.RLPerso = { open, wipe };
load().then(() => {
  const tick = () => { hook(); if (logged() !== wasLogged) { wasLogged = logged(); apply(); } };
  new MutationObserver(tick).observe(document.getElementById("root"), { childList: true, subtree: true });
  wasLogged = logged(); apply(); hook();
});
})();
