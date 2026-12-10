#!/usr/bin/env node
/* ==========================================================================
   Servidor local: o site + a API (/api/*), com o mesmo código do Render.
   - Com DATABASE_URL: usa esse PostgreSQL.
   - Sem DATABASE_URL: emula o armazenamento em .netlify/blobs-local.

   Uso:  ADMIN_PASSWORD=sua-senha node tools/dev-server.mjs [--porta 8888]
   ========================================================================== */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarServidor } from '../server/http.mjs';
import { backend } from '../server/storage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opcao = (nome) => { const i = args.indexOf(nome); return i >= 0 ? args[i + 1] : undefined; };
const PORTA = Number(opcao('--porta')) || 8888;

if (!process.env.DATABASE_URL) {
  const { BlobsServer } = await import('@netlify/blobs/server');
  const { setEnvironmentContext } = await import('@netlify/blobs');
  const dados = path.resolve(opcao('--dados') || path.join(ROOT, '.netlify', 'blobs-local'));
  await fs.mkdir(dados, { recursive: true });
  const token = crypto.randomUUID();
  const { port } = await new BlobsServer({ directory: dados, token }).start();
  const borda = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: 'mec3-local', token, edgeURL: borda, uncachedEdgeURL: borda });
}

criarServidor({ raiz: ROOT, estatico: true }).listen(PORTA, () => {
  console.log(`MEC 3 — 2027 em http://localhost:${PORTA}  (banco: ${backend()})`);
  if (!process.env.ADMIN_PASSWORD) console.log('Aviso: defina ADMIN_PASSWORD para entrar no painel /admin.');
});
