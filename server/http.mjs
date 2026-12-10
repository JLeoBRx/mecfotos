/* Servidor HTTP compartilhado: API (/api/*) e, opcionalmente, os arquivos do site. */
import http from 'node:http';
import { promises as fs, createReadStream } from 'node:fs';
import path from 'node:path';
import { handle } from './app.mjs';

/* IP real do cliente, usado só para limitar tentativas (guardado como hash).
   No Render, o Cloudflare define True-Client-IP, que o cliente não consegue forjar.
   Quando o pedido chega pelo rewrite do site estático, esse IP é o do proxy do Render;
   o do visitante vem antes no X-Forwarded-For:
     [forjado..., VISITANTE, cloudflare, cloudflare, PROXY, cloudflare, balanceador]
   Fora do Render (desenvolvimento local), vale o primeiro X-Forwarded-For. */
const PROXIES_RENDER = (process.env.RENDER_PROXY_IPS || '74.220.48.').split(',').map((s) => s.trim()).filter(Boolean);
const CLOUDFLARE_V4 = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15',
  '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22'].map((c) => {
  const [base, bits] = c.split('/');
  return [ipv4(base), bits === '0' ? 0 : (~0 << (32 - bits)) >>> 0];
});
const CLOUDFLARE_V6 = /^(2400:cb00|2606:4700|2803:f800|2405:b500|2405:8100|2c0f:f248|2a06:98c[0-7]):/i;

function ipv4(ip) {
  const p = ip.split('.');
  return p.length === 4 ? p.reduce((n, x) => ((n << 8) | (Number(x) & 255)) >>> 0, 0) : null;
}

function ehCloudflare(ip) {
  if (!ip) return false;
  if (ip.includes(':')) return CLOUDFLARE_V6.test(ip);
  const n = ipv4(ip);
  return n !== null && CLOUDFLARE_V4.some(([base, mask]) => ((n & mask) >>> 0) === base);
}

export function ipCliente(h, remoto = '') {
  const xff = String(h['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  const tci = String(h['true-client-ip'] || '').trim();
  if (!tci) return xff[0] || remoto;
  const n = xff.length;
  if (n >= 6 && xff[n - 3] === tci && PROXIES_RENDER.some((p) => tci.startsWith(p))
    && ehCloudflare(xff[n - 4]) && ehCloudflare(xff[n - 5])) return xff[n - 6];
  return tci;
}

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8',
};
const ROTAS = { '/': '/index.html', '/uniformes': '/uniformes.html', '/admin': '/admin.html' };
const PRIVADO = /[\\/](\.git|\.netlify|node_modules|server|tests|tools|legado|netlify)([\\/]|$)|[\\/](package(-lock)?\.json|render\.yaml|netlify\.toml|README\.md)$/;

async function corpo(req, limite) {
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > limite) throw Object.assign(new Error('grande demais'), { status: 413 });
    partes.push(p);
  }
  return Buffer.concat(partes);
}

async function api(req, res) {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  let body;
  if (!['GET', 'HEAD'].includes(req.method)) {
    try {
      body = await corpo(req, 6 * 1024 * 1024);
    } catch (e) {
      res.writeHead(e.status || 400, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ erro: 'Conteúdo grande demais.' }));
      return;
    }
  }
  const ip = ipCliente(req.headers, req.socket.remoteAddress);
  const resposta = await handle(new Request(`${proto}://${host}${req.url}`, { method: req.method, headers, body }), { ip });
  const saida = {};
  resposta.headers.forEach((valor, nome) => { saida[nome] = valor; });
  res.writeHead(resposta.status, saida);
  res.end(Buffer.from(await resposta.arrayBuffer()));
}

function criarArquivos(raiz) {
  return async function arquivo(req, res) {
    let caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    caminho = ROTAS[caminho] || caminho;
    if (caminho.endsWith('/')) caminho += 'index.html';
    const destino = path.resolve(raiz, `.${caminho}`);
    if (!destino.startsWith(raiz + path.sep) || PRIVADO.test(destino)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    let info;
    try {
      info = await fs.stat(destino);
      if (!info.isFile()) throw new Error();
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    const tipo = TIPOS[path.extname(destino).toLowerCase()] || 'application/octet-stream';
    const base = { 'content-type': tipo, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' };
    const faixa = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (faixa) {
      const inicio = faixa[1] ? Number(faixa[1]) : Math.max(0, info.size - Number(faixa[2]));
      const fim = faixa[1] && faixa[2] ? Math.min(Number(faixa[2]), info.size - 1) : info.size - 1;
      if (inicio >= info.size || inicio > fim) {
        res.writeHead(416, { 'content-range': `bytes */${info.size}` }).end();
        return;
      }
      res.writeHead(206, { ...base, 'content-range': `bytes ${inicio}-${fim}/${info.size}`, 'content-length': fim - inicio + 1 });
      createReadStream(destino, { start: inicio, end: fim }).pipe(res);
      return;
    }
    res.writeHead(200, { ...base, 'content-length': info.size });
    if (req.method === 'HEAD') res.end();
    else createReadStream(destino).pipe(res);
  };
}

/** Cria o servidor. `raiz` = pasta do site; `estatico` = também servir os arquivos do site. */
export function criarServidor({ raiz, estatico }) {
  const arquivo = estatico ? criarArquivos(path.resolve(raiz)) : null;
  return http.createServer((req, res) => {
    const rota = req.url.startsWith('/api/') ? api : arquivo;
    if (!rota) {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ erro: 'Não encontrado.' }));
      return;
    }
    rota(req, res).catch((e) => {
      console.error('[mec3-http]', e);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ erro: 'Erro interno.' }));
    });
  });
}
