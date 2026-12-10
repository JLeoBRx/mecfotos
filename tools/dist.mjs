#!/usr/bin/env node
// Monta a pasta dist/ publicada pela hospedagem: só o que o navegador precisa.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const ITENS = ['index.html', 'uniformes.html', 'admin.html', 'robots.txt', 'assets', 'media'];

await fs.rm(DIST, { recursive: true, force: true });
await fs.mkdir(DIST, { recursive: true });
for (const item of ITENS) {
  const origem = path.join(ROOT, item);
  try {
    await fs.access(origem);
  } catch {
    continue;
  }
  await fs.cp(origem, path.join(DIST, item), {
    recursive: true,
    filter: (src) => !path.basename(src).startsWith('.') && !src.endsWith('config.json') && !src.endsWith('categorias.json'),
  });
}
console.log('dist/ pronto.');
