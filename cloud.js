/* Radar Local — login com Google, GitHub ou Discord (Supabase Auth) e sincronização por conta.
   Usa a API do Supabase direto, sem biblioteca externa. O app só carrega depois
   que a sessão foi conferida e os dados da conta foram baixados. */
(() => {
"use strict";
const CFG = window.RADAR_CONFIG || {};
const APP_SCRIPTS = ["campanha.js?v=v12", "vendas-core.js?v=v14", "vendas.js?v=v14", "app.js?v=v14", "perso.js?v=v11", "radar.js?v=v9"];
const K = { provider: "radarlocal.cloud.provider", session: "radarlocal.cloud.session", verifier: "radarlocal.cloud.verifier", owner: "radarlocal.cloud.owner" };
const BUCKET = "user-files", FILES = ["avatar", "banner", "wall"];
const LS = { data: "radarlocal.data", prefs: "radarlocal.prefs", chat: "radarlocal.chat", mail: "radarlocal.mail", models: "radarlocal.models" };
const UI = { mini: "radarlocal.mini", auto: "radarlocal.auto" };
const DOCS = [...Object.keys(LS), "ui", "look", "profile", "files"];

/* ---------- utilidades ---------- */
const readJSON = k => { try { const v = localStorage.getItem(k); return v === null ? undefined : JSON.parse(v); } catch { return undefined; } };
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
  return ka.length === kb.length && ka.every(k => same(a[k], b[k]));
};
/* o PostgreSQL não aceita o caractere nulo dentro de jsonb */
const plain = v => v === undefined ? v : JSON.parse(JSON.stringify(v, (_, x) => typeof x === "string" ? x.replaceAll("\u0000", "") : x));

/* junta três versões: a última sincronizada (base), a deste aparelho (l) e a da nuvem (r) */
function merge(b, l, r, path = "") {
  if (same(l, r)) return l;
  if (b === undefined) { if (l === undefined) return r; if (r === undefined) return l; }
  else { if (same(l, b)) return r; if (same(r, b)) return l; if (l === undefined) return r; if (r === undefined) return l; }
  if (isObj(l) && isObj(r)) {
    const out = {};
    for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) {
      const v = merge(isObj(b) ? b[k] : undefined, l[k], r[k], path + "." + k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(l) && Array.isArray(r)) {
    const id = x => isObj(x) ? String(x.id ?? x.date ?? JSON.stringify(x)) : JSON.stringify(x);
    const map = a => new Map((Array.isArray(a) ? a : []).map(x => [id(x), x]));
    const mb = map(b), ml = map(l), mr = map(r);
    let out = [];
    for (const k of new Set([...ml.keys(), ...mr.keys()])) {
      const v = merge(mb.get(k), ml.get(k), mr.get(k), path);
      if (v !== undefined) out.push(v);
    }
    if (/\.(history|activity)$/.test(path)) out = out.sort((x, y) => y.date - x.date).slice(0, path.endsWith("history") ? 100 : 30);
    if (path === "chat") out = out.slice(-40);
    return out;
  }
  if (typeof l === "number" && typeof r === "number" && /\.(usage|days|counts)\.|\.total$/.test(path))
    return typeof b === "number" ? Math.max(0, r + l - b) : Math.max(l, r);
  return b === undefined ? r : l; /* primeiro vínculo: vale a nuvem; depois, a mudança deste aparelho */
}

/* ---------- IndexedDB ---------- */
function idb(db, store, mode, run) {
  return new Promise((ok, no) => {
    const o = indexedDB.open(db, 1);
    o.onupgradeneeded = () => o.result.createObjectStore(store);
    o.onerror = () => no(o.error);
    o.onsuccess = () => {
      const d = o.result, t = d.transaction(store, mode), q = run(t.objectStore(store));
      t.oncomplete = () => { d.close(); ok(q?.result); };
      t.onerror = t.onabort = () => { d.close(); no(t.error); };
    };
  });
}
const perso = (mode, run) => idb("radarlocal-perso", "kv", mode, run);
const sites = (mode, run) => idb("radarlocal-sites", "sites", mode, run);
const meta = (mode, run) => idb("radarlocal-sync", "kv", mode, run);

/* ---------- sessão (Supabase Auth, fluxo PKCE) ---------- */
const getSession = () => readJSON(K.session);
function setSession(t) {
  localStorage.setItem(K.session, JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000, user: t.user }));
}
class ApiError extends Error { constructor(status, body) { super(body?.msg || body?.message || body?.error_description || body?.error || "Erro " + status); this.status = status; this.code = body?.code; } }
async function http(path, { method = "GET", body, headers = {}, token, raw, timeout = 25000 } = {}) {
  let res;
  try {
    res = await fetch(CFG.url + path, {
      method, signal: AbortSignal.timeout(timeout),
      headers: { apikey: CFG.key, ...(token ? { Authorization: "Bearer " + token } : {}), ...(body && !(body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body)
    });
  } catch { throw new ApiError(0, { message: "Sem conexão com o servidor." }); }
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  if (raw) return res.blob();
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const lock = run => navigator.locks ? navigator.locks.request("radarlocal-auth", run) : run();
const accessToken = () => lock(async () => {
  const s = getSession();
  if (!s) throw new ApiError(401, { message: "Sessão encerrada." });
  if (s.expires_at - Date.now() > 60000) return s.access_token;
  try {
    const t = await http("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh_token } });
    setSession(t);
    return t.access_token;
  } catch (e) {
    if (e.status === 400 || e.status === 401 || e.status === 403) { localStorage.removeItem(K.session); e.status = 401; }
    throw e;
  }
});
const api = async (path, opts = {}) => http(path, { ...opts, token: await accessToken() });

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function signIn(provider = getSession()?.user?.app_metadata?.provider || localStorage.getItem(K.provider) || "google") {
  localStorage.setItem(K.provider, provider);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  localStorage.setItem(K.verifier, verifier);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  location.assign(CFG.url + "/auth/v1/authorize?" + new URLSearchParams({ provider, redirect_to: location.origin + location.pathname, code_challenge: challenge, code_challenge_method: "s256", ...(provider === "google" ? { prompt: "select_account" } : {}) }));
}
/* volta do Google: troca o código pela sessão e limpa o endereço */
async function finishSignIn() {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
  const code = q.get("code"), error = q.get("error_description") || h.get("error_description");
  if (!code && !error) return "";
  const verifier = localStorage.getItem(K.verifier);
  localStorage.removeItem(K.verifier);
  history.replaceState(null, "", location.pathname);
  if (error) return "O login não foi concluído: " + error;
  if (!verifier) return "O login expirou. Tente de novo no mesmo navegador.";
  try { setSession(await http("/auth/v1/token?grant_type=pkce", { method: "POST", body: { auth_code: code, code_verifier: verifier } })); return ""; }
  catch (e) { return "Não foi possível concluir o login: " + e.message; }
}
const userInfo = u => {
  const m = u?.user_metadata || {};
  return { id: u.id, email: u.email || "", name: m.custom_claims?.global_name || m.full_name || m.name || m.user_name || u.email || "Minha conta", avatar: m.avatar_url || m.picture || "" };
};

/* ---------- leitura e escrita neste aparelho ---------- */
const hashes = new WeakMap();
async function hashOf(blob) {
  if (!hashes.has(blob)) hashes.set(blob, [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join(""));
  return hashes.get(blob);
}
const getBlob = name => perso("readonly", s => s.get("file:" + name));
async function readLocal(doc, base) {
  if (LS[doc]) { const v = readJSON(LS[doc]); return v === undefined && doc === "chat" && base ? [] : v; }
  if (doc === "ui") { const o = {}; for (const k in UI) { const v = localStorage.getItem(UI[k]); if (v !== null) o[k] = v; } return Object.keys(o).length ? o : undefined; }
  if (doc === "look" || doc === "profile") return perso("readonly", s => s.get(doc));
  const out = {};
  for (const n of FILES) { const b = await getBlob(n); if (b instanceof Blob) out[n] = { h: await hashOf(b), type: b.type }; }
  return Object.keys(out).length || base ? out : undefined;
}
async function writeLocal(doc, value) {
  if (LS[doc]) {
    if (value === undefined || (doc === "chat" && !value.length)) localStorage.removeItem(LS[doc]);
    else localStorage.setItem(LS[doc], JSON.stringify(value));
  } else if (doc === "ui") {
    for (const k in UI) value?.[k] === undefined ? localStorage.removeItem(UI[k]) : localStorage.setItem(UI[k], value[k]);
  } else if (value !== undefined) await perso("readwrite", s => s.put(value, doc));
}
const path = (uid, name, f) => `${uid}/${name}-${f.h}`;
/* os arquivos sobem antes do índice; o índice só aponta para o que já existe */
async function syncFiles(uid, local, merged, remote) {
  for (const n of FILES) {
    const m = merged?.[n];
    if (m && !same(m, remote?.[n])) {
      const blob = await getBlob(n);
      if (!blob || await hashOf(blob) !== m.h) throw new Error("O arquivo mudou durante o envio.");
      await api(`/storage/v1/object/${BUCKET}/${path(uid, n, m)}`, { method: "POST", body: blob, headers: { "Content-Type": m.type, "x-upsert": "true" }, timeout: 180000 });
    }
    if (!same(m, local?.[n])) {
      if (!m) await perso("readwrite", s => s.delete("file:" + n));
      else {
        const blob = await api(`/storage/v1/object/authenticated/${BUCKET}/${path(uid, n, m)}`, { raw: true, timeout: 180000 });
        await perso("readwrite", s => s.put(new Blob([blob], { type: m.type }), "file:" + n));
      }
    }
  }
}

/* ---------- sincronização ---------- */
let user = null, live = false, stale = false, queue = Promise.resolve();
const serial = run => { const p = queue.then(run); queue = p.catch(() => {}); return p; };
const fetchRows = async () => new Map((await api(`/rest/v1/user_documents?select=doc,content,version&user_id=eq.${user.id}`)).map(r => [r.doc, r]));

async function pushDoc(doc, content, version) {
  const headers = { Prefer: "return=representation" };
  if (version) {
    const rows = await api(`/rest/v1/user_documents?user_id=eq.${user.id}&doc=eq.${doc}&version=eq.${version}`, { method: "PATCH", body: { content }, headers });
    return rows[0]?.version ?? null;
  }
  try { return (await api("/rest/v1/user_documents", { method: "POST", body: { user_id: user.id, doc, content }, headers }))[0].version; }
  catch (e) { if (e.status === 409) return null; throw e; }
}

async function syncDoc(doc, rows) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const base = await meta("readonly", s => s.get("doc:" + doc));
    const local = plain(await readLocal(doc, base));
    let row = rows?.get(doc);
    /* sem lista da nuvem: só envia o que mudou aqui */
    if (!rows) {
      if (local === undefined || (base && same(local, base.content))) return;
      row = base ? { content: base.content, version: base.version } : undefined;
    }
    /* com o app aberto, só os dados do painel entram na hora; o resto pede atualização da tela */
    if (live && doc !== "data" && row && row.version !== base?.version) { stale = true; return; }
    const remote = row?.content;
    const merged = merge(row ? base?.content : undefined, local, remote, doc);
    if (merged === undefined) return;
    if (doc === "files") await syncFiles(user.id, local, merged, remote);
    let version = row?.version;
    if (!same(merged, remote)) {
      version = await pushDoc(doc, merged, version);
      if (version === null) { /* outro aparelho gravou antes: busca de novo e junta */
        rows = await fetchRows();
        if (live && doc !== "data") { stale = true; return; }
        continue;
      }
    }
    if (doc !== "files" && !same(merged, local)) {
      const now = plain(await readLocal(doc, base)); /* pode ter mudado enquanto enviava */
      await writeLocal(doc, merge(local, now, merged, doc));
      if (live && doc === "data") dispatchEvent(new StorageEvent("storage", { key: LS.data }));
    }
    await meta("readwrite", s => s.put({ content: merged, version }, "doc:" + doc));
    if (doc === "files" && remote) {
      const old = FILES.filter(n => remote[n] && !same(remote[n], merged[n])).map(n => path(user.id, n, remote[n]));
      if (old.length) await api(`/storage/v1/object/${BUCKET}`, { method: "DELETE", body: { prefixes: old } }).catch(() => {});
    }
    return;
  }
  throw new Error("Muitas alterações ao mesmo tempo. Vou tentar de novo.");
}

async function syncSites() {
  const base = new Set(await meta("readonly", s => s.get("sites")) || []);
  const local = new Set(await sites("readonly", s => s.getAllKeys()));
  const remote = new Set((await api(`/rest/v1/user_sites?select=site_id&user_id=eq.${user.id}`)).map(r => r.site_id));
  const done = new Set();
  for (const id of new Set([...base, ...local, ...remote])) {
    const q = `/rest/v1/user_sites?user_id=eq.${user.id}&site_id=eq.${encodeURIComponent(id)}`;
    if (base.has(id)) {
      if (local.has(id) && remote.has(id)) done.add(id);
      else if (local.has(id)) await sites("readwrite", s => s.delete(id));
      else if (remote.has(id)) await api(q, { method: "DELETE" });
      continue;
    }
    if (local.has(id) && !remote.has(id)) {
      const content = plain(await sites("readonly", s => s.get(id)));
      await api("/rest/v1/user_sites", { method: "POST", body: { user_id: user.id, site_id: id, content }, headers: { Prefer: "resolution=ignore-duplicates" }, timeout: 120000 });
    } else if (!local.has(id)) {
      const [row] = await api(q + "&select=content", { timeout: 120000 });
      if (row) await sites("readwrite", s => s.put(row.content, id));
    }
    done.add(id);
  }
  await meta("readwrite", s => s.put([...done], "sites"));
}

/* pull = true baixa a lista da nuvem; false envia só as mudanças locais */
const sync = ({ pull = false, docs = DOCS, withSites = true } = {}) => serial(async () => {
  try {
    const rows = pull ? await fetchRows() : null;
    let firstError;
    for (const d of docs) { try { await syncDoc(d, rows); } catch (e) { firstError ||= e; if (e.status === 0 || e.status === 401) break; } }
    if (firstError) throw firstError;
    if (withSites) await syncSites();
    status(null);
  } catch (e) { status(e); throw e; }
});

/* há algo neste aparelho que ainda não chegou à nuvem? */
async function pending() {
  for (const d of DOCS) {
    const base = await meta("readonly", s => s.get("doc:" + d)), local = plain(await readLocal(d, base));
    if (local !== undefined && !same(local, base?.content)) return true;
  }
  const base = await meta("readonly", s => s.get("sites")) || [], local = await sites("readonly", s => s.getAllKeys());
  return !same([...base].sort(), [...local].sort());
}
async function wipeDevice() {
  [...Object.values(LS), ...Object.values(UI), "radarlocal.bio", "radarlocal.mp", "radarlocal.account", "radarlocal.keys", "radarlocal.ws"].forEach(k => localStorage.removeItem(k));
  sessionStorage.removeItem("radarlocal.keys");
  await perso("readwrite", s => s.clear()); await sites("readwrite", s => s.clear()); await meta("readwrite", s => s.clear());
  await idb("radarlocal", "session", "readwrite", s => s.clear());
  await idb("radarlocal-sales", "shots", "readwrite", s => s.clear());
  sessionStorage.removeItem("radarlocal.salesdraft");
}

/* ---------- avisos ---------- */
let problem = null, pill = null;
function message(e) {
  if (e.status === 0) return "Sem conexão. Suas mudanças ficam guardadas e serão enviadas depois.";
  if (e.status === 401) return "Sua sessão expirou. Entre de novo para sincronizar.";
  if (e.status === 404 || e.code === "PGRST205" || e.code === "42P01") return "O banco ainda não foi configurado (rode o supabase/schema.sql).";
  if (e.status === 413) return "Arquivo grande demais para a nuvem.";
  return "Não foi possível sincronizar: " + e.message;
}
function showPill(text, action, run, info) {
  pill?.remove(); pill = null;
  if (!text) return;
  const b = document.createElement("button"); b.type = "button"; b.textContent = action; b.onclick = run;
  pill = document.createElement("div"); pill.className = "rl-pill" + (info ? " info" : ""); pill.setAttribute("role", "status");
  pill.append(text, b); document.body.append(pill);
}
function status(e) {
  problem = e ? message(e) : null;
  drawAccount();
  if (!live) return;
  if (e?.status === 401) showPill(problem, "Entrar", () => signIn());
  else if (e) showPill(problem, "Tentar agora", () => sync({ pull: true }).catch(() => {}));
  else if (stale) showPill("Há mudanças feitas em outro aparelho.", "Atualizar", () => location.reload(), true);
  else showPill("");
}

async function signOut() {
  let ok = true;
  try { await sync({ pull: true }); ok = !(await pending()); } catch { ok = false; }
  if (!ok && !confirm("Algumas mudanças ainda não foram para a nuvem. Elas continuam neste aparelho até você entrar de novo nesta conta. Sair mesmo assim?")) return;
  try { await api("/auth/v1/logout?scope=local", { method: "POST" }); } catch {}
  localStorage.removeItem(K.session);
  location.reload();
}

/* ---------- interface ---------- */
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; }
const G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const GH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';
const DC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#5865F2" d="M20.32 4.37A19.8 19.8 0 0 0 15.45 2.86a.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04c-1.71.29-3.35.8-4.89 1.51a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.29 1.23-1.99a.08.08 0 0 0-.04-.11c-.65-.25-1.27-.55-1.87-.89a.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.09-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/></svg>';
function gate(text, { error, actions = [] } = {}) {
  const logo = el("span", { className: "gate-logo" });
  logo.innerHTML = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5" opacity=".65"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>';
  const card = el("div", { className: "gate-card" }, logo, el("h1", { textContent: "Radar Local" }), el("p", { textContent: text }),
    error && el("p", { className: "gate-error", role: "alert", textContent: error }), ...actions);
  document.getElementById("rl-gate")?.remove();
  document.body.append(el("div", { id: "rl-gate", className: "gate" }, card));
}
function loginScreen(error) {
  const option = (provider, icon, label, cls) => {
    const b = el("button", { type: "button", className: "btn big rl-google-btn " + cls });
    b.innerHTML = icon + " " + label;
    b.onclick = () => { b.disabled = true; signIn(provider).catch(() => loginScreen("Abra o site pelo endereço https.")); };
    return b;
  };
  gate("Entre para acessar seus dados em qualquer aparelho. No primeiro acesso, a conta é criada na hora.", { error, actions: [option("google", G, "Entrar com Google", "primary"), option("github", GH, "Entrar com GitHub", ""), option("discord", DC, "Entrar com Discord", "")] });
}

let accountBox = null;
function drawAccount() {
  if (!accountBox || !user) return;
  const img = user.avatar && el("img", { src: user.avatar, alt: "", referrerPolicy: "no-referrer" });
  const now = el("button", { type: "button", className: "btn", textContent: "Sincronizar agora", onclick: () => sync({ pull: true }).catch(() => {}) });
  accountBox.replaceChildren(el("h2", { textContent: "Sua conta" }),
    el("div", { className: "rl-who" }, img, el("div", {}, el("b", { textContent: user.name }), el("br"), el("span", { className: "muted", textContent: user.email }))),
    el("p", { className: "note", textContent: problem || "Sincronizado. Empresas, histórico, conversas, sites e aparência ficam na sua conta. As chaves de API ficam só neste aparelho." }),
    el("div", { className: "actions" }, now, el("button", { type: "button", className: "btn", textContent: "Sair da conta", onclick: signOut })));
}
function hookSettings() {
  const main = document.querySelector('main[data-page="settings"]');
  if (main && !main.querySelector(".rl-account")) { accountBox = el("section", { className: "card rl-account" }); main.append(accountBox); drawAccount(); }
}

/* depois que o app abre: envia o que mudar e procura novidades ao voltar para a aba */
const signature = () => [...Object.values(LS), ...Object.values(UI)].map(k => localStorage.getItem(k) ?? "\u0001");
function watch() {
  let seen = signature(), dirty = false, timer = 0, lastPull = Date.now();
  const flush = () => { clearTimeout(timer); const all = dirty; dirty = false; sync({ docs: all ? DOCS : [...Object.keys(LS), "ui"], withSites: all }).catch(() => {}); };
  window.RLCloud.touch = () => { dirty = true; clearTimeout(timer); timer = setTimeout(flush, 800); };
  setInterval(() => {
    const now = signature();
    if (now.some((v, i) => v !== seen[i])) { seen = now; clearTimeout(timer); timer = setTimeout(flush, 1200); }
  }, 1000);
  const pull = () => { if (Date.now() - lastPull < 10000) return; lastPull = Date.now(); sync({ pull: true }).catch(() => {}); };
  addEventListener("online", () => sync({ pull: true }).catch(() => {}));
  addEventListener("focus", pull);
  document.addEventListener("visibilitychange", () => document.hidden ? (dirty = true, flush()) : pull());
  setInterval(() => { if (document.hidden) return; problem ? sync({ pull: true }).catch(() => {}) : pull(); }, 45000);
  addEventListener("storage", e => { if (e.key === K.session && !e.newValue) location.reload(); });
  addEventListener("storage", e => { if (e.key === K.owner) location.reload(); });
}

function loadApp() {
  document.getElementById("rl-gate")?.remove();
  live = true;
  for (const src of APP_SCRIPTS) document.body.append(el("script", { src, async: false }));
  new MutationObserver(hookSettings).observe(document.getElementById("root"), { childList: true, subtree: true });
}

async function openAccount() {
  const s = getSession();
  user = userInfo(s.user);
  window.RLCloud.user = user;
  if (user.avatar) { document.documentElement.classList.add("rl-google"); document.documentElement.style.setProperty("--rl-google", `url("${encodeURI(user.avatar)}")`); }
  gate("Carregando seus dados…");
  const owner = localStorage.getItem(K.owner);
  if (owner !== user.id) {
    if (owner) { /* outra pessoa entrou neste navegador: os dados não se misturam */
      if (await pending() && !confirm("Este aparelho tem mudanças de outra conta que não foram enviadas. Continuar vai apagá-las daqui. Continuar?")) { localStorage.removeItem(K.session); return loginScreen("Entre com a conta anterior para enviar as mudanças."); }
      await wipeDevice();
    } else await meta("readwrite", st => st.clear()); /* armazenamento novo ou limpo: nada é considerado apagado */
    localStorage.setItem(K.owner, user.id);
  }
  try { await sync({ pull: true }); }
  catch (e) {
    if (e.status === 401) return loginScreen("Sua sessão expirou. Entre de novo.");
    if (!await meta("readonly", st => st.get("doc:data"))) {
      return gate("Não consegui carregar os dados da sua conta.", { error: message(e), actions: [
        el("button", { type: "button", className: "btn primary big", textContent: "Tentar de novo", onclick: openAccount }),
        el("button", { type: "button", className: "gate-link", textContent: "Abrir sem sincronizar", onclick: () => { loadApp(); watch(); status(e); } })] });
    }
    loadApp(); watch(); return status(e);
  }
  loadApp(); watch();
}

window.RLCloud = { user: null, touch() {}, signOut, sync: () => sync({ pull: true }) };
window.RLCloudTest = { merge };
(async () => {
  if (!CFG.url || !CFG.key) return gate("Falta configurar o Supabase em config.js.");
  if (!crypto.subtle) return gate("Abra o site pelo endereço https.");
  const error = await finishSignIn();
  if (!getSession()?.user) return loginScreen(error);
  await openAccount();
})().catch(e => loginScreen("Algo deu errado: " + e.message));
})();
