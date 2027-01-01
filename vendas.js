/* Sales AI Engine — tela. A empresa é referenciada só pelo ID do Google (sem duplicar cadastro);
   a etapa e as anotações são as mesmas de "Empresas salvas". */
(() => {
"use strict";
const C = window.RLVendasCore;
const STAGES = { nova: "Pendente", contatada: "Contatada", negociando: "Negociando", fechada: "Fechada", perdida: "Perdida" };
const PRIORITY = { alta: "Alta", media: "Média", baixa: "Baixa" };
const DRAFT = "radarlocal.salesdraft";

let api = null, root = null, timer = 0, pending = "";
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) || {}; } catch { return {}; } };
const ui = { view: "nova", id: "", url: "", manual: "", open: "", filter: "todas", query: "", busy: "", error: "", notice: "", forced: "", reviews: false, current: false, ...readDraft(), busy: "", error: "", notice: "" };
const temp = { inspection: null, current: null, shots: [], shotsFor: "", sections: new Set(["mensagens"]), reviews: {} };
const keep = () => { try { sessionStorage.setItem(DRAFT, JSON.stringify(ui)); } catch {} };

/* ---------- dados ---------- */
const data = () => api.t.data;
const sales = () => data().sales || {};
const opps = () => sales().opps || {};
const cfg = () => ({ allowPaid: false, limit: 30, price: "", ...sales().settings });
const setSales = change => api.t.setData(d => ({ ...d, sales: { ...d.sales, ...change(d.sales || {}) } }));
const setCfg = value => setSales(s => ({ settings: { ...s.settings, ...value } }));
const setOpp = (id, change) => setSales(s => {
  const old = s.opps?.[id] || {};
  return { opps: { ...s.opps, [id]: { ...old, ...(typeof change === "function" ? change(old) : change), updated: Date.now() } } };
});
const setSaved = (id, value) => api.t.setData(d => d.saved[id] ? { ...d, saved: { ...d.saved, [id]: { ...d.saved[id], ...value } } } : d);
const usedToday = () => sales().usage?.days?.[C.day()] || 0;
let pendingCalls = 0; /* o estado do React demora um ciclo para refletir a contagem */
const count = () => { pendingCalls++; setSales(s => ({ usage: { days: { [C.day()]: (s.usage?.days?.[C.day()] || 0) + 1 } } })); };

const place = id => api.t.cache[id];
const ids = () => [...new Set([...Object.keys(data().saved), ...api.t.search.ids, ...Object.keys(opps())])];
const nameOf = id => place(id)?.name || [data().saved[id]?.context?.category, data().saved[id]?.context?.city].filter(Boolean).join(" · ") || "Empresa";

/* pela política do Google o app não grava dados da empresa: guardamos marcadores */
const marks = p => [[p?.name, "[NOME]"], [p?.address, "[ENDERECO]"], [p?.phone, "[TELEFONE]"]].filter(([v]) => v && v.length > 3);
const map = (v, fn) => typeof v === "string" ? fn(v) : Array.isArray(v) ? v.map(x => map(x, fn)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, map(x, fn)])) : v;
const hide = (v, p) => map(v, s => marks(p).reduce((t, [real, mark]) => t.split(real).join(mark), s));
const fill = (v, p) => map(v, s => marks(p).reduce((t, [real, mark]) => t.split(mark).join(real), s));

/* ---------- capturas de tela (só neste aparelho) ---------- */
function shotsDB(mode, run) {
  return new Promise((ok, no) => {
    const o = indexedDB.open("radarlocal-sales", 1);
    o.onupgradeneeded = () => o.result.createObjectStore("shots");
    o.onerror = () => no(o.error);
    o.onsuccess = () => {
      const d = o.result, t = d.transaction("shots", mode), q = run(t.objectStore("shots"));
      t.oncomplete = () => { d.close(); ok(q?.result); };
      t.onerror = () => { d.close(); no(t.error); };
    };
  });
}
async function loadShots(id) {
  temp.shotsFor = id; temp.shots = [];
  const list = await shotsDB("readonly", s => s.get(id)).catch(() => []);
  if (temp.shotsFor === id) { temp.shots = list || []; draw(true); }
}
const saveShots = () => shotsDB("readwrite", s => temp.shots.length ? s.put(temp.shots, ui.id) : s.delete(ui.id)).catch(() => {});
/* reduz a imagem para gastar menos tokens */
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1100 / img.width, 2200 / img.height);
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", .78);
}
async function addShots(files) {
  ui.error = "";
  for (const f of [...files].slice(0, 3 - temp.shots.length)) {
    try {
      if (!/^image\/(png|jpe?g|webp)$/.test(f.type) || f.size > 12e6) throw 0;
      temp.shots.push(await shrink(f));
    } catch { ui.error = "Use imagens PNG, JPG ou WEBP de até 12 MB."; }
  }
  await saveShots(); draw(true);
}

/* ---------- escolha da empresa e inspeção ---------- */
function select(id) {
  if (ui.id !== id) {
    const o = opps()[id];
    Object.assign(ui, { id, url: o?.previewUrl || "", manual: o?.manual || "", error: "", notice: "" });
    temp.inspection = o?.inspection || null; temp.current = null;
    loadShots(id);
  }
  ui.view = "nova"; keep(); draw(true);
  if (id && !place(id) && api.t.keys.google) api.t.hydrate(id);
}

async function runInspect() {
  const id = ui.id, url = ui.url.trim();
  ui.busy = "Inspecionando a prévia…"; ui.error = ""; temp.inspection = null; draw(true);
  try {
    const r = await C.inspect(url);
    if (ui.id === id) temp.inspection = r;
  } catch (e) { if (ui.id === id) { temp.inspection = { status: "inacessivel", url, date: Date.now(), message: e.message }; } }
  ui.busy = ""; draw(true);
}
async function htmlFile(file) {
  if (!file) return;
  if (file.size > 3e6) { ui.error = "O arquivo HTML passa de 3 MB."; return draw(true); }
  temp.inspection = { ...C.inspectHTML(await file.text(), "", ui.url.trim()), from: "arquivo " + file.name };
  ui.error = ""; draw(true);
}

/* ---------- IA ---------- */
function context() {
  pendingCalls = 0;
  const t = api.t, c = cfg(), base = usedToday();
  return {
    providers: api.providers, keys: t.keys, preferred: t.prefs.provider, forced: ui.forced, allowPaid: c.allowPaid,
    limit: c.limit, used: () => base + pendingCalls, count,
    call: api.call,
    async modelFor(p) {
      const chosen = t.prefs.models?.[p.id] || (p.id === "gemini" ? t.prefs.model : "");
      /* no OpenRouter o padrão pode cobrar: sem permissão para pagos, usa o roteador gratuito */
      if (p.id === "openrouter" && !c.allowPaid) return /:free$|^openrouter\/free$/.test(chosen) ? chosen : "openrouter/free";
      if (chosen) return chosen;
      if (p.initial) return p.initial;
      const model = api.pick(p, await api.models(p, t.keys[p.id]));
      if (!model) throw new Error(`Escolha um modelo de ${p.name} em Configurações.`);
      t.setModel(p.id, model);
      return model;
    }
  };
}

async function fetchReviews(id) {
  if (temp.reviews[id]) return temp.reviews[id];
  const r = await fetch("https://places.googleapis.com/v1/places/" + encodeURIComponent(id) + "?languageCode=pt-BR", {
    headers: { "X-Goog-Api-Key": api.t.keys.google, "X-Goog-FieldMask": "reviews" }, signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error("O Google não liberou os comentários (verifique a chave e a cota).");
  return temp.reviews[id] = ((await r.json()).reviews || []).slice(0, 5).map(v => ({ nota: v.rating, texto: String(v.text?.text || v.originalText?.text || "").slice(0, 280), autor: v.authorAttribution?.displayName || "" }));
}

function inspectionData(i) {
  if (!i || !["lida", "parcial"].includes(i.status)) return null;
  const { status, title, description, headings, menu, actions, features, forms, images, imagesNoAlt, colors, fonts, mediaQueries, text } = i;
  return { leitura: status === "lida" ? "código HTML lido (não vimos o visual renderizado)" : "parcial: o conteúdo é montado por JavaScript e não foi lido", title, description, titulos: headings, menu, botoes: actions, recursosDetectados: features, camposDeFormulario: forms, imagens: images, imagensSemDescricao: imagesNoAlt, cores: colors, fontes: fonts, regrasResponsivas: mediaQueries, texto: status === "lida" ? text : "" };
}

function businessData(id) {
  const p = place(id), d = data(), c = api.t.contextOf(id), ai = d.ai[id]?.analysis, insta = d.instagram[id] || (/instagram\.com/i.test(p.website || "") ? p.website : "");
  return {
    nome: p.name, categoria: p.category || c.category, endereco: p.address, cidade: c.city, estado: c.state,
    telefone: p.phone || null, avaliacao: p.rating ?? null, quantidadeDeAvaliacoes: p.reviews ?? null, horarios: p.hours ?? null,
    situacao: p.businessStatus, siteNoGoogle: p.website || null, presencaDigital: api.status(p), instagram: insta || null,
    linksDoInstagram: api.instagramLinks(id), anotacoes: d.saved[id]?.notes || "",
    analiseAnterior: ai ? { resumo: ai.resumo, comoAjuda: ai.comoAjuda } : undefined
  };
}

const current = () => temp.inspection?.from || temp.inspection?.url === ui.url.trim() ? temp.inspection : null;

async function analyze() {
  const id = ui.id;
  ui.error = ""; ui.notice = "";
  if (ui.url.trim() && !current()) await runInspect(); /* URL nova ainda não inspecionada */
  if (ui.id !== id) return;
  const p = place(id), inspection = current() && fill(current(), p);
  const usable = inspectionData(inspection);
  if (!p) { ui.error = "Aguarde os dados da empresa carregarem."; return draw(true); }
  if (!(usable && inspection.status === "lida") && !ui.manual.trim() && !temp.shots.length) {
    ui.error = "Não há informação suficiente sobre o seu site. Inspecione a prévia, envie capturas de tela ou descreva o site."; return draw(true);
  }
  const hash = JSON.stringify([id, ui.url, ui.manual, temp.shots.map(s => s.length), usable?.texto?.length, usable?.recursosDetectados, cfg().price, data().campaign?.about, ui.reviews, ui.current]);
  if (opps()[id] && !confirm((opps()[id].hash === hash ? "Nada mudou desde a última análise. " : "") + "Gerar de novo gasta uma chamada de IA e substitui a estratégia e as mensagens editadas. Continuar?")) return;
  ui.busy = "Reunindo os dados…"; keep(); draw(true);
  try {
    const notes = [];
    let reviews, currentSite;
    if (ui.reviews) reviews = await fetchReviews(id).catch(e => (notes.push(e.message), undefined));
    if (ui.current && p.website && api.status(p) !== "Apenas redes sociais") {
      currentSite = temp.current || await C.inspect(p.website).catch(() => (notes.push("Não consegui ler o site atual da empresa; ele não foi analisado."), null));
      temp.current = currentSite;
    }
    const input = {
      vendedor: data().campaign?.about?.trim() || "web designer autônomo",
      precoECondicoes: cfg().price.trim() || null,
      empresa: businessData(id),
      comentariosDeClientes: reviews?.map(({ nota, texto }) => ({ nota, texto })),
      meuSite: { url: ui.url.trim() || null, inspecao: usable, descricaoDoCriador: ui.manual.trim() || null, capturasDeTela: temp.shots.length },
      siteAtualDaEmpresa: inspectionData(currentSite)
    };
    const r = await C.run(context(), { system: C.SYSTEM, user: C.analysisPrompt(input), images: temp.shots, maxTokens: 4500, check: C.parseStrategy }, step => { ui.busy = step; draw(true); });
    if (!data().saved[id]) api.t.toggleSave(id);
    setOpp(id, {
      previewUrl: ui.url.trim(), manual: ui.manual.trim(), hash, date: Date.now(),
      inspection: inspection ? hide(inspection, p) : null,
      strategy: hide(r.value, p), by: r.provider, model: r.model, sawImages: r.sawImages, shots: temp.shots.length,
      priority: opps()[id]?.priority || "media"
    });
    if (temp.shots.length && !r.sawImages) notes.push("O provedor usado não lê imagens: as capturas NÃO foram analisadas.");
    if (r.failed.length) notes.unshift(`Troquei de IA após ${r.failed.length} falha(s): ${r.failed[0].slice(0, 110)}`);
    Object.assign(ui, { view: "detalhe", open: id, notice: notes.join(" ") });
  } catch (e) { ui.error = e.message; }
  ui.busy = ""; keep(); draw(true);
  if (ui.view === "detalhe") scrollTo(0, 0);
}

async function rewrite(id, message) {
  const p = place(id), request = prompt("Como quer a nova versão? (opcional)", "mais curta e informal");
  if (request === null) return;
  ui.busy = "Reescrevendo…"; ui.error = ""; draw(true);
  try {
    const s = fill(opps()[id].strategy, p);
    const input = { empresa: businessData(id), resumo: s.resumo, pontos: s.pontos.map(x => x.ponto), vendedor: data().campaign?.about || "" };
    const r = await C.run(context(), { system: C.SYSTEM, user: C.rewritePrompt(input, fill(message.texto, p), request), maxTokens: 1500, check: t => { const v = t.replace(/^["“]|["”]$/g, "").trim(); if (v.length < 15) throw new Error("Resposta vazia."); return v; } });
    editItem(id, "mensagens", message.id, { texto: hide(r.value, p), previous: message.texto });
    ui.notice = "";
  } catch (e) { ui.error = e.message; }
  ui.busy = ""; setTimeout(() => draw(true), 50);
}
const editItem = (id, list, itemId, value) => setOpp(id, o => ({ strategy: { ...o.strategy, [list]: o.strategy[list].map(x => x.id === itemId ? { ...x, ...value } : x) } }));

/* ---------- tela ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") value = v;
    else if (k === "checked" || k === "disabled" || k === "open") e[k] = v;
    else e.setAttribute(k === "cls" ? "class" : k, v);
  }
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false && x !== ""));
  if (value !== undefined) e.value = value; /* depois dos filhos, para o select valer */
  return e;
}
const button = (label, run, cls = "", props = {}) => h("button", { type: "button", cls: "btn " + cls, onclick: run, ...props }, label);
const link = (href, label, cls) => /^https?:\/\//i.test(href || "") ? h("a", { href, target: "_blank", rel: "noopener noreferrer", cls }, label) : null;
const options = list => Object.entries(list).map(([v, l]) => h("option", { value: v }, l));
const alertBox = text => text ? h("div", { cls: "alert", role: "alert" }, text) : null;
const section = (key, title, ...body) => h("details", { cls: "card sa-sec", open: temp.sections.has(key), ontoggle: e => e.target.open ? temp.sections.add(key) : temp.sections.delete(key) }, h("summary", {}, title), ...body);
const list = items => h("ul", { cls: "sa-ul" }, items.map(x => h("li", {}, x)));
const autosize = t => { t.style.height = "auto"; if (t.scrollHeight) t.style.height = t.scrollHeight + 2 + "px"; };
const editor = (key, value, save, label) => h("textarea", { "data-k": key, "aria-label": label, rows: 3, value, oninput: e => autosize(e.target), onchange: e => save(e.target.value) });

function facts(id) {
  const p = place(id), err = api.t.errors["place:" + id];
  if (!p) return h("div", {}, err ? alertBox(err) : h("p", { cls: "muted" }, api.t.keys.google ? "Carregando dados do Google…" : "Informe a chave do Google em Configurações para carregar os dados."),
    err ? button("Tentar de novo", () => api.t.hydrate(id, true)) : null);
  const insta = data().instagram[id];
  const rows = [["Categoria", p.category], ["Endereço", p.address], ["Telefone", p.phone || "Não informado"],
    ["Avaliação", p.rating ? `${p.rating.toFixed(1)} (${p.reviews ?? 0} avaliações)` : "Sem avaliações"],
    ["Site", p.website ? link(p.website, p.website.replace(/^https?:\/\/(www\.)?/, "")) : "Nenhum no Google"],
    ["Instagram", insta ? link(insta, "Abrir perfil") : /instagram\.com/i.test(p.website || "") ? link(p.website, "Abrir perfil") : "Não informado"],
    ["Presença", api.status(p)]];
  return h("div", {}, h("dl", { cls: "sa-dl" }, rows.filter(r => r[1]).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    button("Ver ficha completa", () => api.t.setOpenId(id), "sa-small"));
}

function pickCard() {
  const q = ui.query.toLowerCase(), all = ids();
  const shown = all.filter(id => id === ui.id || nameOf(id).toLowerCase().includes(q));
  return h("section", { cls: "card" }, h("h2", {}, "1. Empresa"),
    all.length ? [
      all.length > 8 ? h("label", {}, "Filtrar", h("input", { "data-k": "q", value: ui.query, placeholder: "Nome da empresa", onchange: e => { ui.query = e.target.value; draw(true); } })) : null,
      h("label", {}, "Empresa encontrada na busca ou salva", h("select", { "data-k": "biz", value: ui.id, onchange: e => select(e.target.value) },
        h("option", { value: "" }, "Escolha uma empresa"), shown.map(id => h("option", { value: id }, nameOf(id) + (opps()[id] ? " · já analisada" : "")))))
    ] : h("p", { cls: "muted" }, "Faça uma busca ou salve empresas para escolher aqui."),
    ui.id ? facts(ui.id) : null,
    button("Buscar na aba Localizar empresas", () => api.t.go("search"), ui.id ? "sa-small" : "full"));
}

function inspectionView(i) {
  if (!i) return null;
  if (i.status === "inacessivel") return alertBox(i.message);
  const p = place(ui.id);
  i = fill(i, p);
  const phone = C.digits(p?.phone), mismatch = phone && i.phones.length && !i.phones.some(x => x.endsWith(phone.slice(-8)));
  const label = { lida: "Conteúdo lido", parcial: "Leitura parcial", vazia: "Página sem conteúdo" }[i.status];
  return h("div", { cls: "sa-inspect", role: "status" },
    h("p", {}, h("b", {}, label), i.title ? " · " + i.title : "", i.from ? ` (${i.from})` : ""),
    i.status === "parcial" ? h("p", { cls: "camp-warn" }, "A página é montada por JavaScript, então o texto não pôde ser lido. Envie capturas de tela ou descreva o site.") : null,
    i.status === "lida" ? h("p", { cls: "muted" }, `Títulos: ${i.headings.length} · imagens: ${i.images} · regras responsivas: ${i.mediaQueries}. A leitura é do código: para avaliar o visual, envie capturas.`) : null,
    i.features.length ? h("div", { cls: "sa-chips" }, i.features.map(f => h("span", { cls: "chip" }, f))) : null,
    i.colors.length ? h("div", { cls: "sa-colors", "aria-label": "Cores principais" }, i.colors.map(c => h("i", { style: "background:" + c, title: c }))) : null,
    mismatch ? h("p", { cls: "camp-warn" }, "Atenção: o telefone da prévia é diferente do telefone no Google. Confira antes de mostrar.") : null,
    i.status === "lida" && !i.features.includes("Preparado para celular (viewport)") ? h("p", { cls: "camp-warn" }, "A prévia não declara viewport: pode aparecer desajustada no celular.") : null);
}

function siteCard() {
  return h("section", { cls: "card" }, h("h2", {}, "2. Seu site"),
    h("label", {}, "URL da prévia", h("input", { "data-k": "url", type: "url", inputmode: "url", autocapitalize: "off", placeholder: "https://minha-previa.netlify.app", value: ui.url, oninput: e => { ui.url = e.target.value; keep(); } })),
    h("div", { cls: "actions" }, button("Inspecionar prévia", runInspect, "", { disabled: !!ui.busy }), link(ui.url.trim(), "Abrir prévia", "btn")),
    inspectionView(temp.inspection),
    h("label", {}, `Capturas de tela da prévia (${temp.shots.length}/3): recomendado para avaliar o visual`,
      h("span", { cls: "btn file" }, "Adicionar imagens", h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", multiple: "", disabled: temp.shots.length >= 3, onchange: e => addShots(e.target.files) }))),
    temp.shots.length ? h("div", { cls: "sa-shots" }, temp.shots.map((s, i) => h("figure", {}, h("img", { src: s, alt: "Captura " + (i + 1) }), h("button", { type: "button", "aria-label": "Remover captura " + (i + 1), onclick: () => { temp.shots.splice(i, 1); saveShots(); draw(true); } }, "×")))) : null,
    h("label", {}, "Descrição do site (opcional)", h("textarea", { "data-k": "manual", rows: 3, value: ui.manual, placeholder: "O que o site tem, o estilo e por que você o fez assim.", oninput: e => { ui.manual = e.target.value; keep(); } })),
    h("label", {}, "Não abriu? Envie o arquivo HTML", h("span", { cls: "btn file" }, "Escolher arquivo .html", h("input", { type: "file", accept: ".html,.htm,text/html", onchange: e => htmlFile(e.target.files[0]) }))));
}

function aiCard() {
  const c = cfg(), { configured, ready } = C.candidates({ providers: api.providers, keys: api.t.keys, preferred: api.t.prefs.provider, forced: ui.forced, allowPaid: c.allowPaid });
  const check = (label, on, set, hint) => h("label", { cls: "check-row" }, h("input", { type: "checkbox", checked: on, onchange: e => set(e.target.checked) }), h("span", {}, label, hint ? h("small", { cls: "muted" }, " " + hint) : null));
  const p = place(ui.id);
  return h("section", { cls: "card" }, h("h2", {}, "3. Estratégia"),
    h("label", {}, "Seu nome e o que você oferece", h("textarea", { "data-k": "about", rows: 2, placeholder: "Ex.: Sou o João e crio sites para negócios da região.", value: data().campaign?.about || "", onchange: e => api.t.setData(d => ({ ...d, campaign: { ...d.campaign, about: e.target.value } })) })),
    h("label", {}, "Preço e condições (opcional)", h("input", { "data-k": "price", value: c.price, placeholder: "Ex.: R$ 900 em 3x, domínio à parte", onchange: e => setCfg({ price: e.target.value }) })),
    h("details", { open: temp.sections.has("opts"), ontoggle: e => e.target.open ? temp.sections.add("opts") : temp.sections.delete("opts") },
      h("summary", {}, "Opções de IA e consumo"),
      h("label", {}, "Provedor", h("select", { "data-k": "prov", value: ui.forced, onchange: e => { ui.forced = e.target.value; keep(); draw(true); } },
        h("option", { value: "" }, "Automático (gratuitos primeiro)"), configured.map(x => h("option", { value: x.id }, x.name + (C.PAID.includes(x.id) ? " (pago)" : ""))))),
      check("Permitir provedores pagos como reserva", c.allowPaid, v => { setCfg({ allowPaid: v }); }, "pode gerar custo"),
      check("Incluir comentários do Google", ui.reviews, v => { ui.reviews = v; keep(); }, "consulta de custo maior na sua chave"),
      p?.website && api.status(p) !== "Apenas redes sociais" ? check("Comparar com o site atual da empresa", ui.current, v => { ui.current = v; keep(); }) : null,
      h("label", {}, "Máximo de chamadas de IA por dia", h("input", { "data-k": "lim", type: "number", min: 1, max: 500, value: c.limit, onchange: e => setCfg({ limit: Math.max(1, Math.min(500, +e.target.value || 30)) }) }))),
    h("p", { cls: "muted sa-hint" }, ready.length ? `Vai usar ${ready[0].name}${ready.length > 1 ? `, com ${ready.length - 1} reserva(s)` : ""}. ` : configured.length ? "Nenhum provedor liberado nas opções acima. " : "Nenhuma IA configurada. ", `${usedToday()} de ${c.limit} chamadas hoje.`),
    !configured.length ? button("Abrir Configurações", () => api.t.go("settings"), "full") : null,
    ui.busy ? h("p", { cls: "note", role: "status" }, ui.busy) : button(opps()[ui.id] ? "Atualizar análise" : "Gerar estratégia", analyze, "primary big full", { disabled: !ui.id }));
}

function manageCard(id) {
  const o = opps()[id], saved = data().saved[id];
  return h("section", { cls: "card" }, h("h2", {}, "Acompanhamento"),
    h("div", { cls: "sa-grid" },
      saved ? h("label", {}, "Etapa", h("select", { "data-k": "stage", value: saved.stage, onchange: e => { setSaved(id, { stage: e.target.value }); setOpp(id, {}); } }, options(STAGES)))
        : h("label", {}, "Etapa", button("Salvar empresa", () => api.t.toggleSave(id))),
      h("label", {}, "Prioridade", h("select", { "data-k": "pri", value: o.priority || "media", onchange: e => setOpp(id, { priority: e.target.value }) }, options(PRIORITY))),
      h("label", {}, "Próximo contato", h("input", { "data-k": "next", type: "date", value: o.next || "", onchange: e => setOpp(id, { next: e.target.value }) }))),
    saved ? h("label", {}, "Anotações da empresa", h("textarea", { "data-k": "notes", rows: 3, value: saved.notes || "", onchange: e => setSaved(id, { notes: e.target.value }) })) : null);
}

function detail(id) {
  const o = opps()[id];
  if (!o) return h("p", { cls: "muted" }, "Carregando análise…"); /* o estado do app atualiza no próximo ciclo */
  const p = place(id), s = fill(o.strategy, p), copy = text => api.t.copy(text);
  return h("div", {},
    button("← Oportunidades", () => { ui.view = "lista"; ui.notice = ""; keep(); draw(true); }, "sa-small"),
    h("section", { cls: "card" }, h("h2", {}, nameOf(id)),
      !p ? facts(id) : null,
      h("p", {}, s.resumo), h("p", { cls: "note" }, s.porque),
      h("p", { cls: "muted sa-hint" }, `${new Date(o.date).toLocaleString("pt-BR")} · ${o.by} (${o.model})${o.shots ? o.sawImages ? " · capturas analisadas" : " · capturas não analisadas" : ""}${o.inspection?.status === "lida" ? " · código da prévia lido" : " · prévia não lida"}`),
      h("div", { cls: "actions" }, link(o.previewUrl, "Abrir prévia", "btn"), button("Atualizar análise", () => select(id)))),
    ui.busy ? h("p", { cls: "note", role: "status" }, ui.busy) : null,
    manageCard(id),
    section("mensagens", "Mensagens de abertura", s.mensagens.map(m => h("div", { cls: "sa-item" }, h("h4", {}, m.nome),
      editor("m" + m.id, m.texto, v => editItem(id, "mensagens", m.id, { texto: hide(v, p) }), "Mensagem " + m.nome),
      h("div", { cls: "actions" }, button("Copiar", () => copy(root.querySelector(`[data-k="m${m.id}"]`).value), "primary"), button("Reescrever", () => rewrite(id, o.strategy.mensagens.find(x => x.id === m.id)), "", { disabled: !!ui.busy }),
        m.previous ? button("Desfazer", () => { editItem(id, "mensagens", m.id, { texto: o.strategy.mensagens.find(x => x.id === m.id).previous, previous: "" }); setTimeout(() => draw(true), 50); }) : null)))),
    section("pontos", "Pontos fortes do seu site", s.pontos.map(x => h("div", { cls: "sa-item" }, h("h3", {}, x.ponto), h("p", {}, x.argumento), x.base ? h("p", { cls: "muted sa-hint" }, "Base: " + x.base) : null)),
      s.ajustes.length ? [h("h4", {}, "Ajuste antes de mostrar"), list(s.ajustes)] : null),
    section("objecoes", "Objeções e respostas", s.objecoes.map(x => h("div", { cls: "sa-item" }, h("h3", {}, "“" + x.objecao + "”"),
      editor("o" + x.id, x.resposta, v => editItem(id, "objecoes", x.id, { resposta: hide(v, p) }), "Resposta"),
      button("Copiar resposta", () => copy(root.querySelector(`[data-k="o${x.id}"]`).value), "sa-small")))),
    section("negociacao", "Negociação", s.negociacao.map(x => h("div", { cls: "sa-item" }, h("h3", {}, x.situacao), h("p", {}, x.estrategia)))),
    section("apresentar", "Como apresentar a prévia", h("ol", {}, s.apresentacao.map(x => h("li", {}, x))), s.evitar.length ? [h("h4", {}, "Evite"), list(s.evitar)] : null,
      s.perguntas.length ? [h("h4", {}, "Confirme com o dono"), list(s.perguntas)] : null),
    s.followups.length ? section("follow", "Retornos (follow-up)", s.followups.map(x => h("div", { cls: "sa-item" }, h("h4", {}, x.quando),
      editor("f" + x.id, x.texto, v => editItem(id, "followups", x.id, { texto: hide(v, p) }), "Follow-up"),
      button("Copiar", () => copy(root.querySelector(`[data-k="f${x.id}"]`).value), "sa-small")))) : null,
    button("Excluir análise", () => {
      if (!confirm("Excluir esta análise? A empresa continua em Salvas.")) return;
      setSales(st => { const next = { ...st.opps }; delete next[id]; return { opps: next }; });
      shotsDB("readwrite", st => st.delete(id)).catch(() => {});
      if (ui.id === id) { ui.id = ""; temp.shots = []; temp.inspection = null; }
      ui.view = "lista"; keep(); setTimeout(() => draw(true), 50);
    }, "danger full"));
}

function listView() {
  const all = Object.keys(opps()), stage = id => data().saved[id]?.stage || "fora";
  const weight = { alta: 0, media: 1, baixa: 2 };
  if (!all.length) return h("section", { cls: "card empty" }, h("h3", {}, "Nenhuma oportunidade ainda"), h("p", {}, "Gere a primeira estratégia em “Nova análise”."), button("Nova análise", () => { ui.view = "nova"; draw(true); }, "primary"));
  const shown = all.filter(id => (ui.filter === "todas" || stage(id) === ui.filter) && nameOf(id).toLowerCase().includes(ui.query.toLowerCase()))
    .sort((a, b) => weight[opps()[a].priority || "media"] - weight[opps()[b].priority || "media"] || (opps()[a].next || "9999").localeCompare(opps()[b].next || "9999") || opps()[b].updated - opps()[a].updated);
  return h("div", {},
    h("div", { cls: "tabs" }, [["todas", "Todas"], ...Object.entries(STAGES)].map(([v, l]) => h("button", { type: "button", cls: ui.filter === v ? "on" : "", onclick: () => { ui.filter = v; keep(); draw(true); } }, l, h("b", {}, String(all.filter(id => v === "todas" || stage(id) === v).length))))),
    h("label", {}, "Buscar", h("input", { "data-k": "q2", value: ui.query, placeholder: "Nome da empresa", onchange: e => { ui.query = e.target.value; draw(true); } })),
    shown.length ? h("div", { cls: "cards" }, shown.map(id => {
      const o = opps()[id], late = o.next && o.next <= C.day() && !["fechada", "perdida"].includes(stage(id));
      return h("article", { cls: "card company" }, h("h3", {}, nameOf(id)),
        h("p", { cls: "muted" }, `${STAGES[stage(id)] || "Fora dos salvos"} · prioridade ${PRIORITY[o.priority || "media"].toLowerCase()}`),
        o.next ? h("p", { cls: late ? "camp-warn" : "muted" }, `${late ? "Retornar: " : "Próximo contato: "}${o.next.split("-").reverse().join("/")}`) : null,
        h("p", { cls: "sa-clamp" }, fill(o.strategy.resumo, place(id))),
        button("Abrir", () => { Object.assign(ui, { view: "detalhe", open: id, error: "" }); keep(); draw(true); scrollTo(0, 0); }, "full"));
    })) : h("p", { cls: "muted" }, "Nada neste filtro."));
}

/* redesenha sem perder o que está sendo digitado */
function draw(force) {
  if (!root?.isConnected) return;
  const focus = root.contains(document.activeElement) ? document.activeElement : null;
  if (!force && focus?.matches("textarea,select,input:not([type=checkbox]):not([type=file])")) return;
  const tab = (view, label) => h("button", { type: "button", cls: ui.view === view || (view === "lista" && ui.view === "detalhe") ? "on" : "", onclick: () => { Object.assign(ui, { view, error: "", notice: "", query: "" }); keep(); draw(true); } }, label);
  const y = scrollY, key = focus?.dataset.k;
  root.replaceChildren(...[
    h("div", { cls: "head" }, h("div", {}, h("h1", {}, "Sales AI Engine"), h("p", {}, "Transforme a prévia do seu site em uma venda bem argumentada"))),
    h("div", { cls: "tabs" }, tab("nova", "Nova análise"), tab("lista", `Oportunidades (${Object.keys(opps()).length})`)),
    alertBox(ui.error),
    ui.notice ? h("p", { cls: "note", role: "status" }, ui.notice) : null,
    ui.view === "nova" ? h("div", {}, pickCard(), ui.id ? siteCard() : null, ui.id ? aiCard() : null) : ui.view === "detalhe" ? detail(ui.open) : listView()
  ].filter(Boolean));
  root.querySelectorAll(".sa-item textarea").forEach(autosize);
  root.querySelectorAll("details").forEach(d => d.addEventListener("toggle", () => d.querySelectorAll("textarea").forEach(autosize)));
  if (key) root.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true });
  scrollTo(0, y);
}

const later = () => { clearTimeout(timer); timer = setTimeout(() => draw(false), 200); };

window.RLVendas = {
  /* chamado pelos cartões da busca, antes de a tela existir */
  select(id) { pending = id; },
  show(element, next) {
    api = next;
    if (pending) { const id = pending; pending = ""; root = null; queueMicrotask(() => select(id)); }
    if (root !== element) {
      root = element;
      element.addEventListener("focusout", later);
      const id = ui.id;
      if (id) {
        temp.inspection ||= opps()[id]?.inspection || null;
        if (temp.shotsFor !== id) loadShots(id);
        if (!place(id) && api.t.keys.google) api.t.hydrate(id);
      }
      draw(true);
    } else later();
    /* carrega, uma a uma, os nomes das empresas com análise ou salvas */
    const missing = ids().find(id => !place(id) && !api.t.errors["place:" + id] && !api.t.busy["place:" + id]);
    if (missing && api.t.keys.google) api.t.hydrate(missing);
  }
};
})();
