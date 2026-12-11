// Testes da API dos uniformes, com o código real.
// Uso: npm test                                   (armazenamento Netlify Blobs emulado)
//      TEST_DATABASE_URL=postgres://... npm test  (PostgreSQL, como no Render — a tabela mec3_kv é recriada)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { setEnvironmentContext } from '@netlify/blobs';

process.env.ADMIN_PASSWORD = 'senha-de-teste';
process.env.ADMIN_USER = 'comissao';
const PG = process.env.TEST_DATABASE_URL;
if (PG) process.env.DATABASE_URL = PG;
const { handle } = await import('../server/app.mjs');
const { fecharBanco, backend } = await import('../server/storage.mjs');

let server;
let dir;
let cookie = '';
let ipSeq = 0;

before(async () => {
  if (PG) {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: PG });
    await c.connect();
    await c.query('drop table if exists mec3_kv');
    await c.end();
    return;
  }
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mec3-api-'));
  const token = 'token-de-teste';
  server = new BlobsServer({ directory: dir, token });
  const { port } = await server.start();
  const url = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: 'teste', token, edgeURL: url, uncachedEdgeURL: url });
});
after(async () => {
  if (PG) {
    await fecharBanco();
    return;
  }
  await server.stop();
  await fs.rm(dir, { recursive: true, force: true });
});

async function call(metodo, rota, { body, raw, headers = {}, comCookie = true, ip } = {}) {
  const h = new Headers(headers);
  if (comCookie && cookie) h.set('cookie', cookie);
  if (body !== undefined) h.set('content-type', 'application/json');
  const req = new Request(`http://localhost${rota}`, {
    method: metodo,
    headers: h,
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const res = await handle(req, { ip: ip || `10.0.0.${(ipSeq += 1) % 250}` });
  const tipo = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, data: tipo.includes('json') ? await res.json() : await res.arrayBuffer() };
}
const adm = { 'x-mec3': '1' };

test('saúde: API responde e informa o banco em uso', async () => {
  const r = await call('GET', '/api/saude');
  assert.equal(r.status, 200);
  assert.equal(r.data.banco, backend());
});

test('catálogo público traz os modelos e os oito símbolos iniciais', async () => {
  const r = await call('GET', '/api/catalogo');
  assert.equal(r.status, 200);
  assert.equal(r.data.modelos.length, 3);
  assert.ok(!r.data.modelos.some((m) => m.id === 'jaqueta-creme-vermelho'), 'modelo oculto não aparece');
  assert.equal(r.data.simbolos.length, 8);
  assert.equal(r.data.simbolos.at(-1).id, 'caos');
  assert.equal(r.data.votacaoAberta, true);
});

test('painel exige sessão válida no servidor', async () => {
  assert.equal((await call('GET', '/api/admin/dados', { comCookie: false })).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { body: { usuario: 'comissao', senha: 'errada' } })).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { body: { usuario: 'outro', senha: 'senha-de-teste' } })).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { body: { senha: 'senha-de-teste' } })).status, 401);
  const forjado = 'eyJleHAiOjk5OTk5OTk5OTk5OTl9.assinatura-falsa';
  assert.equal((await call('GET', '/api/admin/dados', { headers: { cookie: `mec3_admin=${forjado}` }, comCookie: false })).status, 401);
  const ok = await call('POST', '/api/admin/login', { body: { usuario: ' Comissao ', senha: 'senha-de-teste' } });
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie');
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Strict/);
  cookie = sc.split(';')[0];
  assert.equal((await call('GET', '/api/admin/dados')).status, 200);
});

test('alterações do painel exigem o cabeçalho de confirmação e origem do site', async () => {
  assert.equal((await call('POST', '/api/admin/alunos', { body: { nomes: ['X'] } })).status, 403);
  assert.equal((await call('POST', '/api/admin/alunos', { body: { nomes: ['X'] }, headers: { ...adm, origin: 'https://malicioso.example' } })).status, 403);
});

let alunos = [];
test('turma: cria alunos com códigos únicos e ignora nomes repetidos', async () => {
  const r = await call('POST', '/api/admin/alunos', { body: { nomes: ['Ana Souza', 'Bruno Lima', 'ana souza', '  ', 'Carla Dias'] }, headers: adm });
  assert.equal(r.status, 201);
  alunos = r.data.criados;
  assert.equal(alunos.length, 3);
  assert.equal(new Set(alunos.map((a) => a.codigo)).size, 3);
  alunos.forEach((a) => assert.match(a.codigo, /^[A-HJ-NP-Z2-9]{8}$/));
});

test('aluno entra com o código e envia avaliações com personalização', async () => {
  assert.equal((await call('POST', '/api/participacao', { body: { codigo: 'ZZZZZZZZ' } })).status, 404);
  const ana = alunos[0];
  const p = await call('POST', '/api/participacao', { body: { codigo: ana.codigo.toLowerCase().replace(/(.{4})/, '$1-') } });
  assert.equal(p.status, 200);
  assert.equal(p.data.aluno.nome, 'Ana Souza');
  assert.equal(p.data.jaParticipou, false);

  const envio = await call('POST', '/api/respostas', {
    body: {
      codigo: ana.codigo,
      avaliacoes: [
        { modeloId: 'jaqueta-branca-vinho', opiniao: 'gostei', quero: true, gostou: 'As cores', naoGostou: '', personalizacao: { nome: 'Ana', simboloId: 'ira', observacoes: 'Tamanho M' } },
        { modeloId: 'camiseta-branca-vinho', opiniao: 'nao', quero: 'sim', gostou: '', naoGostou: 'Muito branca', personalizacao: { nome: 'Ignorado' } },
      ],
    },
  });
  assert.equal(envio.status, 201);
  assert.equal(envio.data.total, 2);
  assert.deepEqual(envio.data.resumo.map((a) => a.quero), [true, false], '"Quero este modelo" só vale com true');
});

test('impede respostas duplicadas do mesmo aluno', async () => {
  const r = await call('POST', '/api/respostas', { body: { codigo: alunos[0].codigo, avaliacoes: [{ modeloId: 'jaqueta-preta-vinho', opiniao: 'parcial' }] } });
  assert.equal(r.status, 409);
  const p = await call('POST', '/api/participacao', { body: { codigo: alunos[0].codigo } });
  assert.equal(p.data.jaParticipou, true);
  assert.equal(p.data.resumo.length, 2);
  assert.equal(p.data.resumo[0].quero, true);
});

test('valida opinião, nome do uniforme e símbolo', async () => {
  const b = alunos[1].codigo;
  assert.equal((await call('POST', '/api/respostas', { body: { codigo: b, avaliacoes: [] } })).status, 400);
  assert.equal((await call('POST', '/api/respostas', { body: { codigo: b, avaliacoes: [{ modeloId: 'jaqueta-preta-vinho', opiniao: 'talvez' }] } })).status, 400);
  assert.equal((await call('POST', '/api/respostas', { body: { codigo: b, avaliacoes: [{ modeloId: 'jaqueta-preta-vinho', opiniao: 'gostei', personalizacao: { nome: 'B<script>' } }] } })).status, 400);
  assert.equal((await call('POST', '/api/respostas', { body: { codigo: b, avaliacoes: [{ modeloId: 'jaqueta-preta-vinho', opiniao: 'gostei', personalizacao: { simboloId: 'nao-existe' } }] } })).status, 400);
  assert.equal((await call('POST', '/api/respostas', { body: { codigo: b, avaliacoes: [{ modeloId: 'x', opiniao: 'gostei' }] } })).status, 400);
});

test('respostas individuais só aparecem no painel (não há rota pública)', async () => {
  assert.equal((await call('GET', '/api/respostas', { comCookie: false })).status, 404);
  const d = await call('GET', '/api/admin/dados');
  const r = d.data.respostas.find((x) => x.alunoId === alunos[0].id);
  assert.equal(r.avaliacoes[0].personalizacao.simbolo, 'Ira');
  assert.equal(r.avaliacoes[1].personalizacao, null, 'personalização ignorada quando não gostou');
  assert.equal(r.avaliacoes[0].quero, true);
  assert.equal(r.avaliacoes[1].quero, false);
  assert.equal(d.data.alunos.find((a) => a.id === alunos[0].id).participou, true);
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]);

test('imagens: aceita JPG/PNG/WebP, recusa outros formatos e serve com o tipo certo', async () => {
  assert.equal((await call('POST', '/api/admin/imagens', { raw: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), headers: adm })).status, 415);
  const up = await call('POST', '/api/admin/imagens', { raw: PNG, headers: { ...adm, 'content-type': 'image/png' } });
  assert.equal(up.status, 201);
  const img = await call('GET', `/api/${up.data.src.slice(4)}`, { comCookie: false });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
});

test('modelos: cria, edita, remove e apaga imagens que ficaram sem uso', async () => {
  const f = (await call('POST', '/api/admin/imagens', { raw: PNG, headers: adm })).data.src;
  const c = (await call('POST', '/api/admin/imagens', { raw: PNG, headers: adm })).data.src;
  const novo = await call('POST', '/api/admin/modelos', { body: { categoria: 'camiseta', nome: 'Camiseta teste', codigo: 'C9', frente: { src: f }, costas: { src: c } }, headers: adm });
  assert.equal(novo.status, 201);
  assert.ok((await call('GET', '/api/catalogo')).data.modelos.some((m) => m.id === novo.data.id));
  const ed = await call('PUT', `/api/admin/modelos/${novo.data.id}`, { body: { nome: 'Camiseta teste 2', ativo: false }, headers: adm });
  assert.equal(ed.data.nome, 'Camiseta teste 2');
  assert.ok(!(await call('GET', '/api/catalogo')).data.modelos.some((m) => m.id === novo.data.id), 'inativo some do público');
  assert.equal((await call('DELETE', `/api/admin/modelos/${novo.data.id}`, { headers: adm })).status, 200);
  assert.equal((await call('GET', `/api/${f.slice(4)}`)).status, 404, 'imagem órfã apagada');
  assert.equal((await call('POST', '/api/admin/modelos', { body: { categoria: 'bone', nome: 'x' }, headers: adm })).status, 400);
});

test('símbolos: renomeia', async () => {
  const r = await call('PUT', '/api/admin/simbolos/gula', { body: { nome: 'Gula (javali)' }, headers: adm });
  assert.equal(r.data.nome, 'Gula (javali)');
});

test('símbolos: adiciona e remove; símbolo já escolhido não sai', async () => {
  const novo = await call('POST', '/api/admin/simbolos', { body: { nome: 'Estrela Ação', imagem: { src: 'media/uniformes/simbolos/caos.png', w: 480, h: 480 } }, headers: adm });
  assert.equal(novo.status, 201);
  assert.equal(novo.data.id, 'estrela-acao');
  assert.ok((await call('GET', '/api/catalogo')).data.simbolos.some((s) => s.id === 'estrela-acao'));
  assert.equal((await call('POST', '/api/admin/simbolos', { body: { nome: 'Outro', id: 'caos' }, headers: adm })).status, 409);
  assert.equal((await call('POST', '/api/admin/simbolos', { body: { nome: '' }, headers: adm })).status, 400);
  assert.equal((await call('POST', '/api/admin/simbolos', { body: { nome: 'X', imagem: { src: 'https://fora.example/x.png' } }, headers: adm })).status, 400);
  assert.equal((await call('DELETE', '/api/admin/simbolos/estrela-acao', { headers: adm })).status, 200);
  assert.ok(!(await call('GET', '/api/catalogo')).data.simbolos.some((s) => s.id === 'estrela-acao'));
  const usado = await call('DELETE', '/api/admin/simbolos/ira', { headers: adm });
  assert.equal(usado.status, 409, 'ira foi escolhido por um aluno');
  assert.ok((await call('GET', '/api/catalogo')).data.simbolos.some((s) => s.id === 'ira'));
  assert.equal((await call('DELETE', '/api/admin/simbolos/nao-existe', { headers: adm })).status, 404);
});

test('prévia: guarda a foto sem o exemplo e recusa endereço de fora', async () => {
  const id = 'jaqueta-preta-vinho';
  const base = { src: 'media/uniformes/modelos/jaqueta-preta-vinho-frente.webp', w: 627, h: 850 };
  const atual = (await call('GET', '/api/admin/dados', { headers: adm })).data.catalogo.modelos.find((m) => m.id === id);
  const preview = { ...atual.preview, simbolo: { ...atual.preview.simbolo, base } };
  const r = await call('PUT', `/api/admin/modelos/${id}`, { body: { preview }, headers: adm });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.preview.simbolo.base, base);
  assert.equal((await call('GET', '/api/catalogo')).data.modelos.find((m) => m.id === id).preview.simbolo.base.src, base.src);
  const ruim = { ...preview, simbolo: { ...preview.simbolo, base: { src: 'https://fora.example/x.webp' } } };
  assert.equal((await call('PUT', `/api/admin/modelos/${id}`, { body: { preview: ruim }, headers: adm })).status, 400);
});

test('votação encerrada bloqueia novos envios', async () => {
  await call('PUT', '/api/admin/ajustes', { body: { votacaoAberta: false }, headers: adm });
  const r = await call('POST', '/api/respostas', { body: { codigo: alunos[2].codigo, avaliacoes: [{ modeloId: 'jaqueta-preta-vinho', opiniao: 'gostei' }] } });
  assert.equal(r.status, 403);
  await call('PUT', '/api/admin/ajustes', { body: { votacaoAberta: true }, headers: adm });
});

test('painel pode liberar um novo envio e trocar o código de um aluno', async () => {
  assert.equal((await call('DELETE', `/api/admin/respostas/${alunos[0].id}`, { headers: adm })).status, 200);
  const novo = await call('PUT', `/api/admin/alunos/${alunos[0].id}`, { body: { novoCodigo: true }, headers: adm });
  assert.notEqual(novo.data.codigo, alunos[0].codigo);
  assert.equal((await call('POST', '/api/participacao', { body: { codigo: alunos[0].codigo } })).status, 404);
});

test('limita tentativas de senha por IP', async () => {
  let ultimo;
  for (let i = 0; i < 11; i += 1) ultimo = await call('POST', '/api/admin/login', { body: { senha: 'x' }, ip: '192.168.9.9', comCookie: false });
  assert.equal(ultimo.status, 429);
});

test('logout encerra a sessão no navegador', async () => {
  const r = await call('POST', '/api/admin/logout', { headers: adm });
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
});

test('IP do cliente no Render não pode ser forjado', async () => {
  const { ipCliente } = await import('../server/http.mjs');
  // Pelo site (rewrite): o visitante vem antes dos saltos do Cloudflare e do proxy do Render.
  assert.equal(ipCliente({ 'true-client-ip': '74.220.48.251', 'x-forwarded-for': '10.1.1.1,198.51.100.7, 172.71.146.131, 172.71.146.131,74.220.48.251, 104.23.209.109, 10.29.215.5' }), '198.51.100.7');
  assert.equal(ipCliente({ 'true-client-ip': '74.220.48.251', 'x-forwarded-for': '198.51.100.8, 172.71.146.130, 172.71.146.130,74.220.48.251, 172.71.190.235, 10.28.177.12' }), '198.51.100.8');
  // Direto na API: vale o True-Client-IP, mesmo com X-Forwarded-For forjado.
  assert.equal(ipCliente({ 'true-client-ip': '198.51.100.9', 'x-forwarded-for': '10.2.2.2,198.51.100.9, 162.158.79.81, 10.29.219.141' }), '198.51.100.9');
  // Forjando uma cadeia "de proxy" direto na API: continua valendo o IP real.
  assert.equal(ipCliente({ 'true-client-ip': '198.51.100.9', 'x-forwarded-for': '1.1.1.1, 172.71.0.1, 172.71.0.1,198.51.100.9, 162.158.79.81, 10.29.219.141' }), '198.51.100.9');
  // Desenvolvimento local (sem Cloudflare).
  assert.equal(ipCliente({}, '127.0.0.1'), '127.0.0.1');
});

test('cópia no Google Drive: manda planilha e dados completos, a cada resposta, e registra falhas', async () => {
  const http = await import('node:http');
  const recebidos = [];
  let resposta = () => ({ ok: true, planilha: 'https://docs.google.com/spreadsheets/d/abc/edit', pasta: 'https://drive.google.com/drive/folders/xyz' });
  const google = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (c) => { corpo += c; });
    req.on('end', () => {
      recebidos.push(JSON.parse(corpo));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(resposta()));
    });
  });
  await new Promise((ok) => { google.listen(0, '127.0.0.1', ok); });
  const esperar = async (cond) => {
    for (let i = 0; i < 100 && !cond(); i += 1) await new Promise((ok) => { setTimeout(ok, 30); });
    assert.ok(cond(), 'a cópia não chegou');
  };
  assert.equal((await call('POST', '/api/admin/copia-drive', { headers: adm })).status, 503, 'sem configuração, avisa');
  process.env.DRIVE_BACKUP_URL = `http://127.0.0.1:${google.address().port}/exec`;
  process.env.DRIVE_BACKUP_TOKEN = 'k'.repeat(48);
  process.env.DRIVE_BACKUP_ESPERA_MS = '20';
  try {
    const s = await call('POST', '/api/admin/copia-drive', { headers: adm });
    assert.equal(s.status, 200);
    assert.equal(s.data.ultimaTentativa.ok, true);
    assert.equal(s.data.ultimaOk.planilha, 'https://docs.google.com/spreadsheets/d/abc/edit');
    const ultimo = recebidos.at(-1);
    assert.equal(ultimo.token, 'k'.repeat(48));
    assert.deepEqual(Object.keys(ultimo.abas), ['Resumo', 'Avaliações', 'Alunos', 'Sobre']);
    assert.equal(ultimo.copia.respostas.length, s.data.ultimaOk.respostas);
    assert.equal(ultimo.abas['Avaliações'].length - 1, ultimo.copia.respostas.reduce((n, r) => n + r.avaliacoes.length, 0));
    assert.ok(ultimo.copia.alunos.every((a) => a.codigo), 'o JSON guarda tudo para restaurar');

    // Resposta nova vai sozinha para o Drive; texto que viraria fórmula chega protegido.
    const antes = recebidos.length;
    const { criados } = (await call('POST', '/api/admin/alunos', { body: { nomes: ['Aluno da Cópia'] }, headers: adm })).data;
    const r = await call('POST', '/api/respostas', { body: { codigo: criados[0].codigo, avaliacoes: [{ modeloId: 'jaqueta-preta-vinho', opiniao: 'gostei', gostou: '=HYPERLINK("http://x")' }, { modeloId: 'jaqueta-branca-vinho', opiniao: 'parcial', quero: true }] } });
    assert.equal(r.status, 201);
    await esperar(() => recebidos.length > antes && recebidos.at(-1).copia.respostas.some((x) => x.aluno === 'Aluno da Cópia'));
    const abas = recebidos.at(-1).abas;
    const linha = abas['Avaliações'].find((l) => l[0] === 'Aluno da Cópia' && l[2] === 'J2');
    assert.equal(abas['Avaliações'].find((l) => l[0] === 'Aluno da Cópia' && l[2] === 'J1')[5], 'Sim');
    assert.equal(abas['Avaliações'][0][5], 'Quer o modelo');
    assert.equal(linha[5], 'Não');
    assert.equal(linha[6], `'=HYPERLINK("http://x")`);
    const resumoJ1 = abas.Resumo.find((l) => l[1] === 'J1');
    assert.equal(abas.Resumo[0][7], 'Querem o modelo');
    assert.equal(resumoJ1[7], 1, 'conta quem marcou "Quero este modelo"');

    // Espera a cópia automática terminar de registrar o resultado antes de testar a falha.
    for (let i = 0; i < 100; i += 1) {
      const st = (await call('GET', '/api/admin/copia-drive', { headers: adm })).data;
      if (st.ultimaOk && st.ultimaOk.respostas === recebidos.at(-1).copia.respostas.length) break;
      await new Promise((ok) => { setTimeout(ok, 30); });
    }
    await new Promise((ok) => { setTimeout(ok, 50); });

    // Google recusou: a falha fica registrada e a última cópia boa continua valendo.
    resposta = () => ({ ok: false, erro: 'Chave não confere.' });
    const f = await call('POST', '/api/admin/copia-drive', { headers: adm });
    assert.equal(f.data.ultimaTentativa.ok, false);
    assert.match(f.data.ultimaTentativa.erro, /Chave não confere/);
    assert.ok(f.data.ultimaOk);
    const painel = await call('GET', '/api/admin/dados');
    assert.equal(painel.data.copiaDrive.configurada, true);
    assert.equal(painel.data.copiaDrive.ultimaTentativa.ok, false);
  } finally {
    delete process.env.DRIVE_BACKUP_URL;
    delete process.env.DRIVE_BACKUP_TOKEN;
    google.close();
  }
});
