#!/usr/bin/env node
// Monta a pasta dist/ de um dos dois sites, só com o que o navegador precisa:
//   node tools/dist.mjs galeria     galeria de fotos e vídeos (Netlify)
//   node tools/dist.mjs uniformes   votação dos uniformes (Render); vira a página inicial
//   node tools/dist.mjs admin       painel da comissão (Render, outro endereço); idem
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

// destino em dist/ → origem no repositório
const SITES = {
  galeria: {
    itens: { 'index.html': 'index.html', 'robots.txt': 'robots.txt', assets: 'assets', media: 'media' },
    fora: ['media/uniformes', 'media/config.json', 'media/categorias.json', 'assets/css/uniformes.css',
      'assets/css/admin.css', 'assets/js/uniformes.js', 'assets/js/admin.js', 'assets/js/xlsx.js'],
  },
  uniformes: {
    itens: { 'index.html': 'uniformes.html', 'robots.txt': 'robots.txt', assets: 'assets', 'media/uniformes': 'media/uniformes' },
    fora: ['assets/js/main.js', 'assets/js/admin.js', 'assets/js/xlsx.js', 'assets/css/admin.css'],
  },
  admin: {
    itens: { 'index.html': 'admin.html', assets: 'assets', 'media/uniformes': 'media/uniformes' },
    fora: ['assets/js/main.js', 'assets/js/uniformes.js'],
    gerados: { 'robots.txt': 'User-agent: *\nDisallow: /\n' },
  },
};

const nome = process.argv[2] || 'galeria';
const site = SITES[nome];
if (!site) {
  console.error(`Site desconhecido: "${nome}". Use: ${Object.keys(SITES).join(' | ')}`);
  process.exit(1);
}
const fora = new Set(site.fora.map((p) => path.join(ROOT, p)));

await fs.rm(DIST, { recursive: true, force: true });
await fs.mkdir(DIST, { recursive: true });
for (const [destino, origem] of Object.entries(site.itens)) {
  const de = path.join(ROOT, origem);
  try {
    await fs.access(de);
  } catch {
    continue;
  }
  await fs.cp(de, path.join(DIST, destino), {
    recursive: true,
    filter: (src) => !path.basename(src).startsWith('.') && !fora.has(src),
  });
}
for (const [destino, conteudo] of Object.entries(site.gerados || {})) await fs.writeFile(path.join(DIST, destino), conteudo);
console.log(`dist/ pronto (${nome}).`);
