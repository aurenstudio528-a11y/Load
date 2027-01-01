/* Lê o HTML (e um pouco do CSS) de uma prévia pública para o Sales AI Engine.
   O navegador não pode ler outros sites (CORS), por isso esta função.
   Só atende quem está logado, nunca acessa a rede interna e não executa nada da página. */
import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns";
import { BlockList, isIP } from "node:net";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://nxeoucnmeymqpmcfsjro.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_FTm-6Wzzhqi638ONEticRA_1qDskAia";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) blocked.addSubnet(net, bits, "ipv4");
/* em IPv6 só passa endereço global (2000::/3), sem túneis que escondem IPv4 */
const global6 = new BlockList(); global6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6"); blocked.addSubnet("2001::", 32, "ipv6");

export const isPublic = ip => isIP(ip) === 4 ? !blocked.check(ip, "ipv4") : isIP(ip) === 6 && global6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");

/* valida o endereço na hora de conectar, para o DNS não trocar o destino depois da checagem */
const safeLookup = (host, opts, cb) => lookup(host, { all: true }, (err, list) => {
  if (err) return cb(err);
  if (!list.length || list.some(a => !isPublic(a.address))) return cb(new Error("endereco-bloqueado"));
  opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});

export function parseTarget(value) {
  const u = new URL(value);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || (isIP(host) && !isPublic(host)) || (!isIP(host) && !host.includes("."))) throw new Error("endereco-bloqueado");
  return u;
}

function get(url, limit, deadline, hops = 0) {
  return new Promise((ok, no) => {
    const u = parseTarget(url);
    const req = (u.protocol === "https:" ? https : http).get(u, {
      lookup: safeLookup, signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      headers: { "User-Agent": "RadarLocal-Preview/1.0", Accept: "text/html,text/css;q=0.9,*/*;q=0.5", "Accept-Encoding": "identity" }
    }, res => {
      const { statusCode: status, headers } = res;
      if (status >= 300 && status < 400 && headers.location) {
        res.resume();
        if (hops >= 4) return no(new Error("muitos-redirecionamentos"));
        try { return ok(get(new URL(headers.location, u).href, limit, deadline, hops + 1)); } catch (e) { return no(e); }
      }
      const chunks = []; let size = 0;
      const end = () => ok({ status, type: headers["content-type"] || "", url: u.href, body: Buffer.concat(chunks).toString("utf8") });
      res.on("data", c => { chunks.push(c); size += c.length; if (size >= limit) { end(); res.destroy(); } });
      res.on("end", end);
      res.on("error", no);
    });
    req.on("error", no);
  });
}

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default async req => {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer .+/.test(auth)) return reply(401, { error: "Entre na sua conta para inspecionar prévias." });
  const who = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_KEY, Authorization: auth } }).catch(() => null);
  if (!who?.ok) return reply(401, { error: "Sessão expirada. Entre de novo." });
  const deadline = Date.now() + 8000;
  try {
    const page = await get(new URL(req.url).searchParams.get("url"), 1_500_000, deadline);
    if (page.status >= 400) return reply(422, { error: `A prévia respondeu com erro ${page.status}.` });
    if (!/html/i.test(page.type)) return reply(422, { error: "O endereço não é uma página HTML." });
    const hrefs = [...page.body.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).filter(t => /rel=["']?stylesheet/i.test(t))
      .map(t => t.match(/href=["']([^"']+)["']/i)?.[1]).filter(Boolean).slice(0, 3);
    const css = (await Promise.all(hrefs.map(h => Promise.resolve().then(() => get(new URL(h, page.url).href, 250_000, deadline))
      .then(r => r.status < 400 && /css/i.test(r.type) ? r.body : "").catch(() => "")))).join("\n");
    return reply(200, { url: page.url, html: page.body, css });
  } catch (e) {
    return reply(422, { error: e.message === "endereco-bloqueado" ? "Este endereço não é permitido (use uma URL pública http ou https)." : "Não foi possível acessar a prévia." });
  }
};
