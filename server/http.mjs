/* Servidor HTTP compartilhado: API (/api/*) e, opcionalmente, os arquivos do site. */
import http from 'node:http';
import { promises as fs, createReadStream } from 'node:fs';
import path from 'node:path';
import { handle } from './app.mjs';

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
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  // TEMPORÁRIO: diagnóstico dos cabeçalhos de IP no Render (inerte sem DIAG_IP_TOKEN).
  if (process.env.DIAG_IP_TOKEN && req.headers['x-diag'] === process.env.DIAG_IP_TOKEN) {
    const h = req.headers;
    console.log('[mec3-diag]', JSON.stringify({ xff: h['x-forwarded-for'], tci: h['true-client-ip'], cfc: h['cf-connecting-ip'], xri: h['x-real-ip'], xfh: h['x-forwarded-host'], host: h.host, nomes: Object.keys(h) }));
  }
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
