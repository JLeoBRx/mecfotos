/* ==========================================================================
   MEC 3 — 2027 · API dos uniformes
   Roda no Render (server/index.mjs, com PostgreSQL; nos testes locais, com
   Netlify Blobs emulado): catálogo, imagens enviadas
   pelo painel, lista da turma, respostas e ajustes, com cópia automática
   no Google Drive (server/copia.mjs). Nada aqui é lido pelo
   navegador sem passar por estas rotas; as do painel exigem a sessão de
   administrador, validada no servidor.
   ========================================================================== */
import { store, verificarBanco } from './storage.mjs';
import { MODELOS_INICIAIS, SIMBOLOS_INICIAIS } from './seed.mjs';
import { enviarCopia } from './copia.mjs';

const STORE = 'mec3-uniformes';
const db = () => store(STORE);

const CATEGORIAS = ['camiseta', 'jaqueta'];
const OPINIOES = ['gostei', 'parcial', 'nao'];
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COOKIE = 'mec3_admin';
const SESSAO_MS = 8 * 60 * 60 * 1000;
const MAX_JSON = 256 * 1024;
const MAX_IMAGEM = 5 * 1024 * 1024;

/* ------------------------------------------------------------- respostas */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const falha = (status, mensagem) => { throw new HttpError(status, mensagem); };

const BASE_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...BASE_HEADERS, ...extra },
  });
}

/* ------------------------------------------------------------ utilidades */

const enc = new TextEncoder();
const agoraISO = () => new Date().toISOString();
const aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n));
const novoId = () => Buffer.from(aleatorio(9)).toString('base64url');
// 32 símbolos sem caracteres ambíguos (0/O, 1/I); 256 % 32 = 0, então a distribuição é uniforme.
const novoCodigo = () => Array.from(aleatorio(8), (v) => ALFABETO[v % 32]).join('');
const normalizarCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function hmac(chave, dados) {
  const key = await crypto.subtle.importKey('raw', enc.encode(chave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(dados)));
}
async function sha256(texto) {
  return Buffer.from(await crypto.subtle.digest('SHA-256', enc.encode(texto))).toString('hex');
}
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i += 1) r |= a[i] ^ b[i];
  return r === 0;
}

/** Texto do usuário: sem caracteres de controle, espaços aparados e tamanho máximo. */
function texto(valor, max, rotulo, obrigatorio = false) {
  // Remove caracteres de controle invisíveis (mantém quebras de linha).
  // eslint-disable-next-line no-control-regex
  const v = String(valor ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/\r\n?/g, '\n').trim();
  if (obrigatorio && !v) falha(400, `${rotulo} é obrigatório.`);
  if (v.length > max) falha(400, `${rotulo} pode ter no máximo ${max} caracteres.`);
  return v;
}

async function lerJSON(req) {
  const tamanho = Number(req.headers.get('content-length') || 0);
  if (tamanho > MAX_JSON) falha(413, 'Conteúdo grande demais.');
  const bruto = await req.text();
  if (bruto.length > MAX_JSON) falha(413, 'Conteúdo grande demais.');
  try {
    const dados = JSON.parse(bruto || '{}');
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Error();
    return dados;
  } catch {
    return falha(400, 'Formato inválido.');
  }
}

function ipDe(req, ctx) {
  return ctx.ip || req.headers.get('x-nf-client-connection-ip')
    || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconhecido';
}

/** Limite de tentativas por IP (o IP é guardado só como hash). */
async function limitar(req, ctx, tipo, max, minutos) {
  const chave = `limites/${tipo}/${(await sha256(`mec3:${ipDe(req, ctx)}`)).slice(0, 24)}`;
  const store = db();
  const agora = Date.now();
  let reg = await store.get(chave, { type: 'json' });
  if (!reg || reg.ate < agora) reg = { n: 0, ate: agora + minutos * 60 * 1000 };
  reg.n += 1;
  await store.setJSON(chave, reg);
  if (reg.n > max) falha(429, 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.');
}

/** Pedidos que alteram dados só valem vindos do próprio site. */
function verificarOrigem(req, url) {
  const origem = req.headers.get('origin');
  if (!origem) return;
  const permitidas = (process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  let host;
  try {
    host = new URL(origem).host;
  } catch {
    falha(403, 'Origem não permitida.');
  }
  if (host !== url.host && !permitidas.some((p) => p === origem || p === host)) falha(403, 'Origem não permitida.');
}

/** Leitura-alteração-escrita com proteção contra edições simultâneas (etag). */
async function atualizarJSON(chave, padrao, alterar) {
  const store = db();
  for (let tentativa = 0; tentativa < 5; tentativa += 1) {
    const atual = await store.getWithMetadata(chave, { type: 'json' });
    const dados = atual ? atual.data : structuredClone(padrao);
    const resultado = await alterar(dados);
    const condicao = atual && atual.etag ? { onlyIfMatch: atual.etag } : { onlyIfNew: true };
    const escrita = await store.setJSON(chave, dados, condicao);
    if (escrita.modified !== false) return resultado === undefined ? dados : resultado;
  }
  return falha(409, 'Outra alteração aconteceu ao mesmo tempo. Tente de novo.');
}

/* --------------------------------------------------------------- dados */

async function catalogo() {
  const store = db();
  let cat = await store.get('catalogo', { type: 'json' });
  if (!cat) {
    await store.setJSON('catalogo', { modelos: MODELOS_INICIAIS, simbolos: SIMBOLOS_INICIAIS, atualizadoEm: agoraISO() }, { onlyIfNew: true });
    cat = await store.get('catalogo', { type: 'json' });
  }
  return cat;
}
const catalogoPadrao = () => ({ modelos: MODELOS_INICIAIS, simbolos: SIMBOLOS_INICIAIS, atualizadoEm: agoraISO() });
const ajustes = async () => (await db().get('ajustes', { type: 'json' })) || { votacaoAberta: true };
const turma = async () => (await db().get('turma', { type: 'json' })) || { alunos: [] };

async function todasRespostas() {
  const store = db();
  const { blobs } = await store.list({ prefix: 'respostas/' });
  const lista = await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' })));
  return lista.filter(Boolean).sort((a, b) => String(a.enviadoEm).localeCompare(String(b.enviadoEm)));
}

async function alunoPorCodigo(codigo) {
  const c = normalizarCodigo(codigo);
  if (c.length !== 8) return null;
  const { alunos } = await turma();
  return alunos.find((a) => a.codigo === c) || null;
}

const ordenar = (modelos) => modelos.slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));

/* ----------------------------------------------------- rotas públicas */

async function catalogoPublico() {
  const [cat, aj] = await Promise.all([catalogo(), ajustes()]);
  return { modelos: ordenar(cat.modelos.filter((m) => m.ativo !== false)), simbolos: cat.simbolos, votacaoAberta: aj.votacaoAberta !== false };
}

async function imagem(id) {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) falha(404, 'Imagem não encontrada.');
  const r = await db().getWithMetadata(`imagens/${id}`, { type: 'arrayBuffer' });
  if (!r) falha(404, 'Imagem não encontrada.');
  return new Response(r.data, {
    headers: {
      'content-type': r.metadata.tipo || 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
      'content-security-policy': "default-src 'none'",
      ...BASE_HEADERS,
    },
  });
}

function resumoDe(resposta) {
  return resposta.avaliacoes.map((a) => ({
    modelo: a.modelo, opiniao: a.opiniao, quero: Boolean(a.quero),
    personalizacao: a.personalizacao ? { nome: a.personalizacao.nome, simbolo: a.personalizacao.simbolo } : null,
  }));
}

async function participacao(req, ctx) {
  // Limites folgados: uma turma inteira pode votar da mesma rede (mesmo IP público).
  await limitar(req, ctx, 'codigo', 300, 10);
  const { codigo } = await lerJSON(req);
  const aluno = await alunoPorCodigo(codigo);
  if (!aluno) falha(404, 'Código não encontrado. Confira com a comissão.');
  const resposta = await db().get(`respostas/${aluno.id}`, { type: 'json' });
  return {
    aluno: { nome: aluno.nome },
    jaParticipou: Boolean(resposta),
    enviadoEm: resposta ? resposta.enviadoEm : null,
    resumo: resposta ? resumoDe(resposta) : null,
  };
}

function validarAvaliacoes(lista, cat) {
  if (!Array.isArray(lista) || !lista.length) falha(400, 'Avalie pelo menos um modelo antes de enviar.');
  if (lista.length > 60) falha(400, 'Avaliações demais.');
  const modelos = new Map(cat.modelos.filter((m) => m.ativo !== false).map((m) => [m.id, m]));
  const simbolos = new Map(cat.simbolos.map((s) => [s.id, s]));
  const vistos = new Set();
  return lista.map((a) => {
    const m = modelos.get(a && a.modeloId);
    if (!m) falha(400, 'Um dos modelos avaliados não está mais disponível. Recarregue a página.');
    if (vistos.has(m.id)) falha(400, 'O mesmo modelo foi avaliado duas vezes.');
    vistos.add(m.id);
    if (!OPINIOES.includes(a.opiniao)) falha(400, `Escolha uma opinião para "${m.nome}".`);
    const item = {
      modeloId: m.id, modelo: m.nome, codigo: m.codigo || '', categoria: m.categoria, opiniao: a.opiniao,
      // "Quero este modelo": o aluno marca quantos modelos quiser.
      quero: a.quero === true,
      gostou: texto(a.gostou, 600, '"O que você gostou?"'),
      naoGostou: texto(a.naoGostou, 600, '"O que você não gostou?"'),
      personalizacao: null,
    };
    const p = a.personalizacao;
    if (p && typeof p === 'object' && a.opiniao !== 'nao') {
      const nome = texto(p.nome, 24, 'O nome do uniforme');
      if (nome && !/^[\p{L}\p{M} .'-]+$/u.test(nome)) falha(400, 'O nome do uniforme aceita só letras, espaços, ponto, hífen e apóstrofo.');
      const simboloId = p.simboloId ? String(p.simboloId) : '';
      if (simboloId && !simbolos.has(simboloId)) falha(400, 'Símbolo inválido.');
      const observacoes = texto(p.observacoes, 400, 'As observações');
      if (nome || simboloId || observacoes) {
        item.personalizacao = { nome, simboloId, simbolo: simboloId ? simbolos.get(simboloId).nome : '', observacoes };
      }
    }
    return item;
  });
}

async function enviarRespostas(req, ctx) {
  await limitar(req, ctx, 'envio', 200, 10);
  const corpo = await lerJSON(req);
  const [aj, cat] = await Promise.all([ajustes(), catalogo()]);
  if (aj.votacaoAberta === false) falha(403, 'A votação está encerrada.');
  const aluno = await alunoPorCodigo(corpo.codigo);
  if (!aluno) falha(404, 'Código não encontrado. Confira com a comissão.');
  const avaliacoes = validarAvaliacoes(corpo.avaliacoes, cat);
  const resposta = { alunoId: aluno.id, aluno: aluno.nome, enviadoEm: agoraISO(), avaliacoes };
  // Uma resposta por aluno: a gravação só acontece se ainda não existir nenhuma.
  const escrita = await db().setJSON(`respostas/${aluno.id}`, resposta, { onlyIfNew: true });
  if (escrita.modified === false) {
    const anterior = await db().get(`respostas/${aluno.id}`, { type: 'json' });
    return json({ erro: 'Você já enviou suas respostas.', enviadoEm: anterior && anterior.enviadoEm }, 409);
  }
  return json({ ok: true, enviadoEm: resposta.enviadoEm, total: avaliacoes.length, resumo: resumoDe(resposta) }, 201);
}

/* --------------------------------------------------------- administrador */

function segredoSessao() {
  const senha = process.env.ADMIN_PASSWORD;
  if (!senha) return null;
  return process.env.SESSION_SECRET || `mec3-sessao:${senha}`;
}
async function criarToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSAO_MS })).toString('base64url');
  const assinatura = Buffer.from(await hmac(segredoSessao(), payload)).toString('base64url');
  return `${payload}.${assinatura}`;
}
async function tokenValido(token) {
  const segredo = segredoSessao();
  if (!segredo || !token) return false;
  const [payload, assinatura] = token.split('.');
  if (!payload || !assinatura) return false;
  if (!iguais(Buffer.from(assinatura, 'base64url'), await hmac(segredo, payload))) return false;
  try {
    return Date.now() < JSON.parse(Buffer.from(payload, 'base64url').toString()).exp;
  } catch {
    return false;
  }
}
function cookieDe(req, nome) {
  const par = (req.headers.get('cookie') || '').split(/;\s*/).find((p) => p.startsWith(`${nome}=`));
  return par ? decodeURIComponent(par.slice(nome.length + 1)) : '';
}
function cookieSessao(valor, url, maxAge) {
  const seguro = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${valor}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${seguro}`;
}
/** Confere usuário (ADMIN_USER, sem diferenciar maiúsculas) e senha (ADMIN_PASSWORD) em
    tempo constante, sem revelar qual dos dois está errado. Sem ADMIN_USER, vale só a senha. */
async function credenciaisConferem(usuario, tentativa) {
  const senha = process.env.ADMIN_PASSWORD || '';
  if (!senha) return false;
  const esperado = (process.env.ADMIN_USER || '').trim().toLowerCase();
  const senhaOk = iguais(await hmac('mec3-comparacao', String(tentativa || '')), await hmac('mec3-comparacao', senha));
  const usuarioOk = !esperado || iguais(
    await hmac('mec3-usuario', String(usuario || '').trim().toLowerCase()), await hmac('mec3-usuario', esperado));
  return senhaOk && usuarioOk;
}

const HEX = /^#[0-9a-f]{6}$/i;
const num01 = (v) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : null);

function refImagem(v, rotulo, obrigatorio = true) {
  if (!v || typeof v !== 'object' || !v.src) {
    if (obrigatorio) falha(400, `${rotulo} é obrigatória.`);
    return null;
  }
  const src = String(v.src);
  if (!/^(api\/imagens\/[A-Za-z0-9_-]{8,40}|media\/uniformes\/[A-Za-z0-9/_.-]+\.(webp|png|jpe?g))$/.test(src)) falha(400, `${rotulo}: endereço inválido.`);
  const ref = { src };
  if (Number(v.w) > 0 && Number(v.h) > 0) { ref.w = Math.round(Number(v.w)); ref.h = Math.round(Number(v.h)); }
  if (v.legenda) ref.legenda = texto(v.legenda, 60, 'A legenda');
  return ref;
}

function caixa(v) {
  if (!v || typeof v !== 'object') return null;
  const c = { x: num01(v.x), y: num01(v.y), w: num01(v.w), h: num01(v.h) };
  if (Object.values(c).some((n) => n === null) || c.w < 0.02 || c.h < 0.01) return null;
  if (HEX.test(v.fundo || '')) c.fundo = v.fundo;
  if (HEX.test(v.cor || '')) c.cor = v.cor;
  // Foto da mesma vista sem o exemplo (sem o nome ou sem o símbolo): a prévia desenha sobre ela, sem remendo.
  const base = refImagem(v.base, 'A foto sem o exemplo', false);
  if (base) c.base = base;
  return c;
}

function validarModelo(dados, atual = {}) {
  const v = (k) => (dados[k] !== undefined ? dados[k] : atual[k]);
  const categoria = v('categoria');
  if (!CATEGORIAS.includes(categoria)) falha(400, 'Escolha a categoria: camiseta ou jaqueta.');
  const detalhes = Array.isArray(v('detalhes')) ? v('detalhes').slice(0, 6).map((d, i) => refImagem(d, `Detalhe ${i + 1}`)) : [];
  const preview = v('preview') || {};
  return {
    id: atual.id || novoId(),
    categoria,
    codigo: texto(v('codigo'), 12, 'O código'),
    nome: texto(v('nome'), 60, 'O nome do modelo', true),
    descricao: texto(v('descricao'), 300, 'A descrição'),
    ativo: v('ativo') !== false,
    ordem: Number.isFinite(Number(v('ordem'))) ? Number(v('ordem')) : Date.now(),
    frente: refImagem(v('frente'), 'A imagem frontal'),
    costas: refImagem(v('costas'), 'A imagem traseira'),
    detalhes,
    preview: { nome: caixa(preview.nome), simbolo: caixa(preview.simbolo) },
  };
}

/** Apaga imagens enviadas pelo painel que deixaram de ser usadas no catálogo. */
async function limparImagens(antes, depois) {
  const ids = (cat) => new Set(JSON.stringify(cat).match(/api\/imagens\/[A-Za-z0-9_-]+/g) || []);
  const usadas = ids(depois);
  const orfas = [...ids(antes)].filter((src) => !usadas.has(src));
  await Promise.all(orfas.map((src) => db().delete(`imagens/${src.split('/').pop()}`)));
}

function tipoImagem(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  const riff = String.fromCharCode(...bytes.slice(0, 4));
  const webp = String.fromCharCode(...bytes.slice(8, 12));
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

async function enviarImagem(req) {
  const tamanho = Number(req.headers.get('content-length') || 0);
  if (tamanho > MAX_IMAGEM) falha(413, 'Imagem grande demais (máximo 5 MB).');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) falha(400, 'Nenhuma imagem recebida.');
  if (bytes.length > MAX_IMAGEM) falha(413, 'Imagem grande demais (máximo 5 MB).');
  const tipo = tipoImagem(bytes);
  if (!tipo) falha(415, 'Use uma imagem JPG, PNG ou WebP.');
  const id = novoId();
  await db().set(`imagens/${id}`, bytes.buffer, { metadata: { tipo, bytes: bytes.length, criadoEm: agoraISO() } });
  return json({ id, src: `api/imagens/${id}` }, 201);
}

async function dadosPainel() {
  const [cat, aj, t, respostas] = await Promise.all([catalogo(), ajustes(), turma(), todasRespostas()]);
  const porAluno = new Map(respostas.map((r) => [r.alunoId, r]));
  return {
    geradoEm: agoraISO(),
    ajustes: { votacaoAberta: aj.votacaoAberta !== false },
    catalogo: { modelos: ordenar(cat.modelos), simbolos: cat.simbolos },
    alunos: t.alunos.map((a) => ({ ...a, participou: porAluno.has(a.id), enviadoEm: porAluno.get(a.id)?.enviadoEm || null })),
    respostas,
  };
}

/* ------------------------------------------- cópia no Google Drive */

const copia = { timer: null, rodando: null, denovo: false, falhas: 0 };
const copiaConfigurada = () => Boolean(process.env.DRIVE_BACKUP_URL && process.env.DRIVE_BACKUP_TOKEN);

/** Agenda a cópia para alguns segundos depois da última mudança (junta mudanças seguidas). */
function agendarCopia(atraso = Number(process.env.DRIVE_BACKUP_ESPERA_MS || 5000)) {
  if (!copiaConfigurada()) return;
  clearTimeout(copia.timer);
  copia.timer = setTimeout(() => { fazerCopia().catch((e) => console.error('[mec3-copia]', e)); }, atraso);
  if (copia.timer.unref) copia.timer.unref();
}

async function fazerCopia() {
  if (!copiaConfigurada()) return;
  if (copia.rodando) {
    copia.denovo = true;
    return copia.rodando;
  }
  copia.rodando = (async () => {
    const dados = await dadosPainel();
    const quando = agoraISO();
    let ok = null;
    let tentativa;
    try {
      const r = await enviarCopia(process.env.DRIVE_BACKUP_URL, process.env.DRIVE_BACKUP_TOKEN, dados);
      ok = { quando, respostas: dados.respostas.length, alunos: dados.alunos.length, planilha: r.planilha, pasta: r.pasta };
      tentativa = { quando, ok: true };
      copia.falhas = 0;
    } catch (e) {
      tentativa = { quando, ok: false, erro: String((e && e.message) || e).slice(0, 200) };
      copia.falhas += 1;
      console.error('[mec3-copia]', tentativa.erro);
    }
    await atualizarJSON('copia-drive', { ultimaOk: null }, (s) => {
      if (ok) s.ultimaOk = ok;
      s.ultimaTentativa = tentativa;
    });
    // Falhou: tenta de novo em 1, 5 e 15 minutos (e sempre que o painel for aberto).
    if (!tentativa.ok && copia.falhas <= 3) agendarCopia([60e3, 5 * 60e3, 15 * 60e3][copia.falhas - 1]);
  })();
  try {
    return await copia.rodando;
  } finally {
    copia.rodando = null;
    if (copia.denovo) {
      copia.denovo = false;
      agendarCopia();
    }
  }
}

async function statusCopia() {
  const s = (await db().get('copia-drive', { type: 'json' })) || {};
  return { configurada: copiaConfigurada(), ultimaOk: s.ultimaOk || null, ultimaTentativa: s.ultimaTentativa || null };
}

const copiaAtrasada = (dados, s) => !s.ultimaOk || (s.ultimaTentativa && !s.ultimaTentativa.ok)
  || dados.respostas.some((r) => r.enviadoEm > s.ultimaOk.quando);

async function rotasAdmin(req, ctx, partes, metodo, url) {
  const [recurso, id, extra] = partes;

  if (recurso === 'login' && metodo === 'POST') {
    if (!process.env.ADMIN_PASSWORD) falha(503, 'O painel ainda não foi configurado: defina ADMIN_PASSWORD na hospedagem.');
    await limitar(req, ctx, 'login', 10, 15);
    const { usuario, senha } = await lerJSON(req);
    if (!(await credenciaisConferem(usuario, senha))) falha(401, 'Usuário ou senha incorretos.');
    return json({ ok: true }, 200, { 'set-cookie': cookieSessao(await criarToken(), url, SESSAO_MS / 1000) });
  }
  if (recurso === 'logout' && metodo === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': cookieSessao('', url, 0) });
  }

  // Daqui em diante, tudo exige sessão válida (verificada no servidor).
  if (!(await tokenValido(cookieDe(req, COOKIE)))) falha(401, 'Sessão expirada. Entre novamente.');
  if (metodo !== 'GET' && req.headers.get('x-mec3') !== '1') falha(403, 'Pedido sem a confirmação do painel.');

  if (recurso === 'sessao' && metodo === 'GET') return json({ ok: true });
  if (recurso === 'dados' && metodo === 'GET') {
    const [dados, copiaDrive] = await Promise.all([dadosPainel(), statusCopia()]);
    if (copiaDrive.configurada && copiaAtrasada(dados, copiaDrive)) agendarCopia(1000);
    return json({ ...dados, copiaDrive });
  }
  if (recurso === 'copia-drive' && !id) {
    if (metodo === 'GET') return json(await statusCopia());
    if (metodo === 'POST') {
      if (!copiaConfigurada()) falha(503, 'A cópia no Google Drive ainda não foi configurada.');
      await fazerCopia();
      return json(await statusCopia());
    }
  }

  if (recurso === 'ajustes' && metodo === 'PUT') {
    const { votacaoAberta } = await lerJSON(req);
    const novo = await atualizarJSON('ajustes', { votacaoAberta: true }, (a) => { a.votacaoAberta = votacaoAberta !== false; });
    return json(novo);
  }

  if (recurso === 'imagens' && metodo === 'POST' && !id) return enviarImagem(req);

  if (recurso === 'modelos') {
    await catalogo();
    if (metodo === 'POST' && !id) {
      const modelo = validarModelo(await lerJSON(req));
      await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
        modelo.ordem = Math.max(0, ...c.modelos.map((m) => m.ordem ?? 0)) + 1;
        c.modelos.push(modelo);
        c.atualizadoEm = agoraISO();
      });
      return json(modelo, 201);
    }
    if (id === 'ordem' && metodo === 'PUT') {
      const { ids } = await lerJSON(req);
      if (!Array.isArray(ids)) falha(400, 'Ordem inválida.');
      await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
        c.modelos.forEach((m) => { const i = ids.indexOf(m.id); if (i >= 0) m.ordem = i + 1; });
        c.atualizadoEm = agoraISO();
      });
      return json({ ok: true });
    }
    if (id && metodo === 'PUT') {
      const dados = await lerJSON(req);
      let antes;
      const depois = await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
        antes = structuredClone(c);
        const i = c.modelos.findIndex((m) => m.id === id);
        if (i < 0) falha(404, 'Modelo não encontrado.');
        c.modelos[i] = validarModelo(dados, c.modelos[i]);
        c.atualizadoEm = agoraISO();
        return c;
      });
      await limparImagens(antes, depois);
      return json(depois.modelos.find((m) => m.id === id));
    }
    if (id && metodo === 'DELETE') {
      let antes;
      const depois = await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
        antes = structuredClone(c);
        if (!c.modelos.some((m) => m.id === id)) falha(404, 'Modelo não encontrado.');
        c.modelos = c.modelos.filter((m) => m.id !== id);
        c.atualizadoEm = agoraISO();
        return c;
      });
      await limparImagens(antes, depois);
      return json({ ok: true });
    }
  }

  if (recurso === 'simbolos' && !id && metodo === 'POST') {
    await catalogo();
    const dados = await lerJSON(req);
    const nome = texto(dados.nome, 30, 'O nome do símbolo', true);
    const imagem = refImagem(dados.imagem, 'A imagem do símbolo', false);
    const novo = await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
      if (c.simbolos.length >= 24) falha(400, 'Limite de 24 símbolos.');
      const pedido = String(dados.id || '').trim().toLowerCase();
      if (pedido && !/^[a-z0-9-]{2,30}$/.test(pedido)) falha(400, 'Identificador inválido.');
      const raiz = pedido || nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'simbolo';
      if (pedido && c.simbolos.some((x) => x.id === pedido)) falha(409, 'Já existe um símbolo com esse identificador.');
      let sid = raiz;
      for (let n = 2; c.simbolos.some((x) => x.id === sid); n += 1) sid = `${raiz}-${n}`;
      const s = { id: sid, nome, imagem };
      c.simbolos.push(s);
      c.atualizadoEm = agoraISO();
      return s;
    });
    return json(novo, 201);
  }

  if (recurso === 'simbolos' && id && metodo === 'DELETE') {
    await catalogo();
    // Símbolo já escolhido por algum aluno não sai: as respostas continuam apontando para ele.
    const usos = (await todasRespostas()).filter((r) => (r.avaliacoes || []).some((a) => a.personalizacao && a.personalizacao.simboloId === id)).length;
    if (usos) falha(409, `Este símbolo já foi escolhido por ${usos} aluno(s) e não pode ser removido. Você pode renomeá-lo ou trocar a imagem.`);
    let antes;
    const depois = await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
      antes = structuredClone(c);
      if (!c.simbolos.some((x) => x.id === id)) falha(404, 'Símbolo não encontrado.');
      c.simbolos = c.simbolos.filter((x) => x.id !== id);
      c.atualizadoEm = agoraISO();
      return c;
    });
    await limparImagens(antes, depois);
    return json({ ok: true });
  }

  if (recurso === 'simbolos' && id && metodo === 'PUT') {
    await catalogo();
    const dados = await lerJSON(req);
    let antes;
    const depois = await atualizarJSON('catalogo', catalogoPadrao(), (c) => {
      antes = structuredClone(c);
      const s = c.simbolos.find((x) => x.id === id);
      if (!s) falha(404, 'Símbolo não encontrado.');
      if (dados.nome !== undefined) s.nome = texto(dados.nome, 30, 'O nome do símbolo', true);
      if (dados.imagem !== undefined) s.imagem = refImagem(dados.imagem, 'A imagem do símbolo', false);
      c.atualizadoEm = agoraISO();
      return c;
    });
    await limparImagens(antes, depois);
    return json(depois.simbolos.find((s) => s.id === id));
  }

  if (recurso === 'alunos') {
    if (metodo === 'POST' && !id) {
      const { nomes } = await lerJSON(req);
      if (!Array.isArray(nomes)) falha(400, 'Envie a lista de nomes.');
      const limpos = [...new Set(nomes.map((n) => texto(n, 80, 'O nome do aluno')).filter(Boolean))];
      if (!limpos.length) falha(400, 'Nenhum nome válido.');
      if (limpos.length > 300) falha(400, 'Lista grande demais.');
      const criados = await atualizarJSON('turma', { alunos: [] }, (t) => {
        const existentes = new Set(t.alunos.map((a) => a.nome.toLocaleLowerCase('pt-BR')));
        const usados = new Set(t.alunos.map((a) => a.codigo));
        const novos = [];
        for (const nome of limpos) {
          const chave = nome.toLocaleLowerCase('pt-BR');
          if (existentes.has(chave)) continue;
          existentes.add(chave);
          let codigo;
          do codigo = novoCodigo(); while (usados.has(codigo));
          usados.add(codigo);
          novos.push({ id: novoId(), nome, codigo, criadoEm: agoraISO() });
        }
        t.alunos.push(...novos);
        return novos;
      });
      return json({ criados }, 201);
    }
    if (id && metodo === 'PUT') {
      const dados = await lerJSON(req);
      const aluno = await atualizarJSON('turma', { alunos: [] }, (t) => {
        const a = t.alunos.find((x) => x.id === id);
        if (!a) falha(404, 'Aluno não encontrado.');
        if (dados.nome !== undefined) a.nome = texto(dados.nome, 80, 'O nome do aluno', true);
        if (dados.novoCodigo) {
          const usados = new Set(t.alunos.map((x) => x.codigo));
          do a.codigo = novoCodigo(); while (usados.has(a.codigo));
        }
        return a;
      });
      return json(aluno);
    }
    if (id && metodo === 'DELETE') {
      await atualizarJSON('turma', { alunos: [] }, (t) => {
        if (!t.alunos.some((a) => a.id === id)) falha(404, 'Aluno não encontrado.');
        t.alunos = t.alunos.filter((a) => a.id !== id);
      });
      await db().delete(`respostas/${id}`);
      return json({ ok: true });
    }
  }

  if (recurso === 'respostas' && id && !extra && metodo === 'DELETE') {
    await db().delete(`respostas/${id}`);
    return json({ ok: true });
  }

  return falha(404, 'Rota não encontrada.');
}

/* ---------------------------------------------------------------- entrada */

export async function handle(req, ctx = {}) {
  const url = new URL(req.url);
  const caminho = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const partes = caminho.split('/').map(decodeURIComponent);
  const metodo = req.method;
  try {
    if (metodo !== 'GET' && metodo !== 'HEAD') verificarOrigem(req, url);
    if (caminho === 'saude' && metodo === 'GET') return json({ ok: true, banco: await verificarBanco() });
    if (caminho === 'catalogo' && metodo === 'GET') return json(await catalogoPublico());
    if (partes[0] === 'imagens' && partes.length === 2 && metodo === 'GET') return await imagem(partes[1]);
    if (caminho === 'participacao' && metodo === 'POST') return json(await participacao(req, ctx));
    if (caminho === 'respostas' && metodo === 'POST') {
      const r = await enviarRespostas(req, ctx);
      if (r.status === 201) agendarCopia();
      return r;
    }
    if (partes[0] === 'admin') {
      const r = await rotasAdmin(req, ctx, partes.slice(1), metodo, url);
      // Toda alteração feita pelo painel também vai para a cópia no Drive.
      if (metodo !== 'GET' && r.status < 300 && !['login', 'logout', 'imagens', 'copia-drive'].includes(partes[1])) agendarCopia();
      return r;
    }
    return json({ erro: 'Não encontrado.' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ erro: e.message }, e.status);
    console.error('[mec3-api]', e);
    return json({ erro: 'Erro interno. Tente de novo em instantes.' }, 500);
  }
}
