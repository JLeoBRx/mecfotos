#!/usr/bin/env node
/* Entrada do Web Service no Render: a API dos uniformes (e o site, se SERVIR_SITE=1).
   Variáveis: DATABASE_URL (PostgreSQL), ADMIN_PASSWORD, SESSION_SECRET, ALLOWED_ORIGINS, PORT. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarServidor } from './http.mjs';
import { backend } from './storage.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = Number(process.env.PORT) || 10000;
const estatico = process.env.SERVIR_SITE === '1';

if (!process.env.DATABASE_URL) console.warn('[mec3] Atenção: DATABASE_URL não definida; usando Netlify Blobs.');
if (!process.env.ADMIN_PASSWORD) console.warn('[mec3] Atenção: ADMIN_PASSWORD não definida; o painel ficará bloqueado.');
if (!process.env.ADMIN_USER) console.warn('[mec3] Atenção: ADMIN_USER não definida; o login do painel pede só a senha.');

criarServidor({ raiz: RAIZ, estatico }).listen(PORTA, '0.0.0.0', () => {
  console.log(`[mec3] API no ar na porta ${PORTA} (banco: ${backend()}${estatico ? ', servindo o site' : ''})`);
});
