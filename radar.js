/* Radar Local — animação cinematográfica da busca. Ruas: © colaboradores do OpenStreetMap. */
(() => {
"use strict";
const TAU = Math.PI * 2, SIZE = 2600, C = SIZE / 2, MIN_MS = 6000, cache = new Map();
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let cur = null;
const lite = matchMedia("(pointer: coarse)").matches; /* celular/tablet: desenho mais leve */
const Q = lite ? .6 : 1;

/* ---------- cor: segue a escolhida em Aparência ---------- */
let accent = [68, 144, 112];
function readAccent() {
  const m = getComputedStyle(document.documentElement).getPropertyValue("--g").trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  const c = m ? m.slice(1).map(x => parseInt(x, 16)) : [68, 144, 112], k = 235 / Math.max(...c, 1);
  accent = c.map(v => v * k); /* mais luminosa, para brilhar no escuro */
}
/* tint(mix): mix > 0 clareia em direção ao branco, mix < 0 escurece; a = opacidade */
const tint = (mix, a = 1) => `rgba(${accent.map(v => Math.round(mix >= 0 ? v + (255 - v) * mix : v * (1 + mix))).join(",")},${a})`;

/* ---------- desenho do mapa ---------- */
function rng(seed) { return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; }
/* mapa ilustrativo, usado enquanto as ruas reais não chegam */
function fakeCity() {
  const r = rng(7), ways = [];
  const walk = (x, y, a, len, w, bend) => {
    const pts = [[x, y]];
    for (let i = 0; i < len; i++) { a += (r() - .5) * bend; x += Math.cos(a) * 46; y += Math.sin(a) * 46; pts.push([x, y]); }
    ways.push({ w, pts });
  };
  for (let i = 0; i < 13; i++) walk(C, C, i / 13 * TAU + r() * .3, 30, 2, .24);
  for (const rad of [330, 700]) ways.push({ w: 1, pts: Array.from({ length: 41 }, (_, i) => [C + Math.cos(i / 40 * TAU) * rad * (1 + (r() - .5) * .14), C + Math.sin(i / 40 * TAU) * rad * (1 + (r() - .5) * .14)]) });
  /* quarteirões: um bloco por célula, com a mesma orientação dentro do bloco, para as ruas não se embolarem */
  const S = 175;
  for (let gx = -8; gx <= 8; gx++) for (let gy = -8; gy <= 8; gy++) {
    const cx = C + gx * S + (r() - .5) * 50, cy = C + gy * S + (r() - .5) * 50, d = Math.hypot(cx - C, cy - C);
    if (r() < d / 1900) continue;
    const a = r() * Math.PI / 2, u = Math.cos(a), v = Math.sin(a), h = S * .52, gap = 21 + r() * 14;
    const line = (x1, y1, x2, y2, w) => {
      const at = (x, y) => [cx + x * u - y * v + (r() - .5) * 5, cy + x * v + y * u + (r() - .5) * 5];
      ways.push({ w, pts: [at(x1, y1), at((x1 + x2) / 2, (y1 + y2) / 2), at(x2, y2)] });
    };
    for (let k = -h; k <= h; k += gap) line(-h, k, h, k, 0);
    for (let k = -h; k <= h; k += gap * 2.1) line(k, -h, k, h, 0);
  }
  return ways;
}
function paint(ways) {
  const c = document.createElement("canvas"); c.width = c.height = SIZE * Q;
  const g = c.getContext("2d"); g.scale(Q, Q);
  g.fillStyle = tint(-.96); g.fillRect(0, 0, SIZE, SIZE);
  const path = w => { g.beginPath(); w.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); };
  const draw = (cols) => { g.lineCap = g.lineJoin = "round"; for (const w of ways) { g.strokeStyle = cols[w.w]; g.lineWidth = [1.1, 2, 3.4][w.w]; path(w); } };
  draw(["#4d5358", "#6d747a", "#99a0a6"]);                    /* fora do alcance: cinza */
  g.save(); g.beginPath(); g.arc(C, C, 720, 0, TAU); g.clip(); /* dentro do alcance: rosa sobre vinho */
  g.fillStyle = tint(-.84); g.fillRect(0, 0, SIZE, SIZE);
  draw([tint(.3, .62), tint(.55, .85), tint(.86)]);
  g.restore();
  g.strokeStyle = tint(.15); g.lineWidth = 2.5; g.setLineDash([9, 11]); g.beginPath(); g.arc(C, C, 720, 0, TAU); g.stroke();
  return c;
}

/* ---------- ruas reais (OpenStreetMap) ---------- */
async function realCity(q, signal) {
  const key = [q.hood, q.city, q.state].join("|").toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const find = async text => (await (await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=" + encodeURIComponent(text), { signal })).json())[0];
  const at = (q.hood && await find(`${q.hood}, ${q.city}, ${q.state}`)) || await find(`${q.city}, ${q.state}`);
  if (!at) return null;
  const lat = +at.lat, lon = +at.lon, p = `${lat},${lon}`;
  const data = `[out:json][timeout:12][maxsize:33554432];(way(around:2200,${p})[highway~"^(residential|tertiary|unclassified|living_street|pedestrian)$"];way(around:5000,${p})[highway~"^(motorway|trunk|primary|secondary|tertiary)$"];);out geom qt;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data }), signal });
  if (!res.ok) return null;
  const k = 720 / 2500, m = 111320, cos = Math.cos(lat * Math.PI / 180);
  const ways = (await res.json()).elements.filter(e => e.geometry?.length > 1).map(e => ({
    w: /motorway|trunk|primary/.test(e.tags.highway) ? 2 : /secondary|tertiary/.test(e.tags.highway) ? 1 : 0,
    pts: e.geometry.map(n => [C + (n.lon - lon) * m * cos * k, C - (n.lat - lat) * m * k])
  }));
  if (ways.length < 20) return null;
  cache.set(key, ways);
  return ways;
}

/* ---------- cena ---------- */
function el(tag, cls, text) { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; }
function start(q) {
  stop(true);
  readAccent();
  const root = el("div", "rd"), cv = el("canvas", "rd-map"), top = el("div", "rd-top"), bottom = el("div", "rd-bottom");
  const place = [q.hood, q.city, q.state].filter(Boolean).join(", ");
  const msg = el("h2", "", "Detectando prospecção"), sub = el("p", ""), skip = el("button", "rd-skip", "Pular");
  const credit = el("small", "rd-credit", "Mapa ilustrativo");
  root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Busca em andamento");
  msg.setAttribute("aria-live", "polite"); skip.type = "button";
  top.append(el("span", "rd-tag", "RADAR ATIVO"), el("b", "", q.category), el("small", "", place));
  bottom.append(msg, sub);
  root.append(cv, el("div", "rd-shade"), top, bottom, skip, credit);
  document.body.append(root);
  root.style.setProperty("--rdc", tint(0));
  const s = cur = { root, t0: performance.now(), result: null, ended: 0, maps: [{ img: paint(fakeCity()), at: 0 }], abort: new AbortController() };
  skip.onclick = () => stop();
  skip.focus({ preventScroll: true });
  s.key = e => e.key === "Escape" && stop();
  addEventListener("keydown", s.key);

  setTimeout(() => s.abort.abort(), 14000);
  realCity(q, s.abort.signal).then(w => {
    if (!w || s !== cur) return;
    s.maps.push({ img: paint(w), at: performance.now() }); credit.textContent = "Ruas: © OpenStreetMap";
    if (reduce.matches) frame(performance.now());
  }).catch(() => {});

  const r = rng(Date.now() >>> 0);
  const blips = Array.from({ length: 26 }, () => ({ a: r() * TAU, d: .12 + Math.sqrt(r()) * .85, seen: 0 }));
  const g = cv.getContext("2d");
  let W = 0, H = 0, last = 0, angle = -Math.PI / 2;
  function size() {
    const dpr = Math.min(devicePixelRatio || 1, lite ? 1.25 : 2);
    W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  size(); s.resize = () => { size(); reduce.matches && frame(performance.now()); }; addEventListener("resize", s.resize);

  function text(now) {
    const t = now - s.t0;
    if (s.ended) {
      msg.textContent = s.result === 1 ? "1 empresa detectada" : s.result ? `${s.result} empresas detectadas` : "Nenhuma empresa encontrada";
      sub.textContent = "Abrindo resultados";
    } else sub.textContent = t < 2000 ? `Localizando ${q.city}` : t < 4200 ? "Varrendo a região" : "Consultando o Google Places";
  }
  function frame(now) {
    if (s !== cur) return;
    const t = (now - s.t0) / 1000, dt = last ? Math.min(.05, (now - last) / 1000) : 0; last = now;
    if (!s.ended && s.result !== null && now - s.t0 >= (reduce.matches ? 900 : MIN_MS)) { s.ended = now; setTimeout(() => s === cur && stop(), 1700); }
    text(now);
    const R = Math.max(W * .4, H * .43), intro = reduce.matches ? 1 : Math.min(1, t / 3.2), ease = 1 - Math.pow(1 - intro, 3);
    const zoom = R / 720 * (2.5 - 1.5 * ease + (s.ended ? (now - s.ended) / 1700 * .18 : 0));
    const tilt = .72, cx = W / 2, cy = H * .49;
    g.fillStyle = tint(-.98); g.fillRect(0, 0, W, H);
    g.save(); g.translate(cx, cy); g.scale(1, tilt);           /* câmera inclinada */
    g.save(); g.rotate(reduce.matches ? 0 : -.22 + .22 * ease + t * .008); g.scale(zoom, zoom);
    s.maps.forEach(m => { g.globalAlpha = m.at ? Math.min(1, (now - m.at) / 700) : 1; g.drawImage(m.img, -C, -C, SIZE, SIZE); });
    if (lite && s.maps.length > 1 && now - s.maps[1].at > 700) s.maps.shift(); /* o mapa antigo já está coberto */
    g.restore(); g.globalAlpha = 1;
    g.globalCompositeOperation = "lighter";
    const reach = 720 * zoom;
    g.strokeStyle = tint(.05, .28); g.lineWidth = 1;
    for (const k of [.25, .5, .75, 1]) { g.beginPath(); g.arc(0, 0, reach * k, 0, TAU); g.stroke(); }
    g.beginPath(); g.moveTo(-reach, 0); g.lineTo(reach, 0); g.moveTo(0, -reach); g.lineTo(0, reach); g.stroke();
    if (!reduce.matches) {
      const prev = angle; angle += dt * 2.1;
      if (g.createConicGradient) {
        const grad = g.createConicGradient(angle, 0, 0);
        grad.addColorStop(0, tint(0, 0)); grad.addColorStop(.72, tint(0, 0)); grad.addColorStop(1, tint(0, .55));
        g.fillStyle = grad; g.beginPath(); g.arc(0, 0, reach, 0, TAU); g.fill();
      }
      g.strokeStyle = tint(.45); g.lineWidth = 2.5; g.shadowColor = tint(0); g.shadowBlur = lite ? 0 : 18;
      if (lite) { g.save(); g.lineWidth = 9; g.strokeStyle = tint(0, .25); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach); g.stroke(); g.restore(); }
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach); g.stroke();
      for (let i = 0; i < 3; i++) {                              /* ondas */
        const k = (t * .42 + i / 3) % 1;
        g.strokeStyle = tint(.05, (1 - k) * .7); g.beginPath(); g.arc(0, 0, reach * k, 0, TAU); g.stroke();
      }
      for (const b of blips) {                                   /* efeito visual: não são endereços */
        const passed = ((b.a - prev) % TAU + TAU) % TAU <= angle - prev;
        if (passed && t > .8) b.seen = now;
        if (!b.seen) continue;
        const age = (now - b.seen) / 1000, life = Math.max(.18, 1 - age / 2.6), x = Math.cos(b.a) * b.d * reach, y = Math.sin(b.a) * b.d * reach;
        g.fillStyle = tint(.82, life); g.beginPath(); g.arc(x, y, 3.2, 0, TAU); g.fill();
        if (age < .9) { g.strokeStyle = tint(.4, 1 - age / .9); g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 4 + age * 26, 0, TAU); g.stroke(); }
      }
    }
    g.shadowBlur = lite ? 0 : 24; g.shadowColor = tint(0);
    if (lite) { g.fillStyle = tint(0, .35); g.beginPath(); g.arc(0, 0, 14, 0, TAU); g.fill(); } g.fillStyle = "#fff"; g.beginPath(); g.arc(0, 0, 6, 0, TAU); g.fill();
    g.restore();
    if (!reduce.matches) s.raf = requestAnimationFrame(frame);
  }
  if (reduce.matches) { frame(performance.now()); s.timer = setInterval(() => frame(performance.now()), 300); }
  else s.raf = requestAnimationFrame(frame);
}
function done(count) { if (cur) cur.result = count; }
function stop(now) {
  const s = cur; if (!s) return;
  cur = null; cancelAnimationFrame(s.raf); clearInterval(s.timer); s.abort.abort();
  removeEventListener("keydown", s.key); removeEventListener("resize", s.resize);
  s.root.classList.add("rd-out"); setTimeout(() => s.root.remove(), now ? 0 : 450);
}
window.RLRadar = { start, done, fail: () => stop() };
})();
