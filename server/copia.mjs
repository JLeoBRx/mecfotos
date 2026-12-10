/* ==========================================================================
   MEC 3 — 2027 · Cópia da votação no Google Drive
   A cada mudança (resposta enviada, turma ou catálogo alterados), o servidor
   manda um retrato completo da votação para o Apps Script publicado na conta
   Google da comissão (tools/copia-drive.gs). O script grava uma planilha e um
   arquivo JSON por dia numa pasta do Drive.
   Configuração na hospedagem: DRIVE_BACKUP_URL (endereço do App da Web) e
   DRIVE_BACKUP_TOKEN (segredo; o script guarda o primeiro que receber).
   ========================================================================== */

const OPINIAO = { gostei: 'Gostei', parcial: 'Gostei parcialmente', nao: 'Não gostei' };
const CATEGORIA = { jaqueta: 'Jaqueta', camiseta: 'Camiseta' };

const dataHora = (iso) => (iso
  ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).replace(',', '')
  : '');
// Texto começando com = + - @ viraria fórmula na planilha; o apóstrofo força texto (e não aparece).
const seguro = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const limpar = (abas) => Object.fromEntries(Object.entries(abas).map(([nome, linhas]) => [nome, linhas.map((l) => l.map(seguro))]));

/** Tabelas da planilha, com as mesmas colunas das exportações do painel. */
export function montarAbas(d) {
  const linhas = d.respostas.flatMap((r) => r.avaliacoes.map((a) => ({ r, a })));
  const stats = new Map();
  const novo = (m) => ({ m, gostei: 0, parcial: 0, nao: 0, total: 0, quero: 0, pers: 0 });
  d.catalogo.modelos.forEach((m) => stats.set(m.id, novo(m)));
  linhas.forEach(({ a }) => {
    if (!stats.has(a.modeloId)) stats.set(a.modeloId, novo({ nome: `${a.modelo} (removido)`, codigo: a.codigo, categoria: a.categoria, ativo: false }));
    const e = stats.get(a.modeloId);
    e[a.opiniao] += 1;
    e.total += 1;
    if (a.quero) e.quero += 1;
    if (a.personalizacao) e.pers += 1;
  });
  const pct = (v, t) => (t ? Math.round((v / t) * 100) : 0);
  const resumo = [...stats.values()].filter((e) => e.m.ativo !== false || e.total)
    .map((e) => [e.m.nome, e.m.codigo || '', CATEGORIA[e.m.categoria] || '', e.gostei, e.parcial, e.nao, e.total, e.quero,
      pct(e.gostei + e.parcial * 0.5, e.total), pct(e.nao, e.total), e.pers]);
  const participaram = d.alunos.filter((a) => a.participou).length;
  return limpar({
    Resumo: [['Modelo', 'Código', 'Categoria', 'Gostei', 'Gostei parcialmente', 'Não gostei', 'Total', 'Querem o modelo', 'Índice de aprovação (%)', 'Rejeição (%)', 'Personalizações'], ...resumo],
    Avaliações: [['Aluno', 'Modelo', 'Código do modelo', 'Categoria', 'Opinião', 'Quer o modelo', 'O que gostou', 'O que não gostou', 'Nome no uniforme', 'Símbolo', 'Observações', 'Enviado em'],
      ...linhas.map(({ r, a }) => [r.aluno, a.modelo, a.codigo || '', CATEGORIA[a.categoria] || a.categoria, OPINIAO[a.opiniao], a.quero ? 'Sim' : 'Não', a.gostou, a.naoGostou,
        a.personalizacao ? a.personalizacao.nome : '', a.personalizacao ? a.personalizacao.simbolo : '', a.personalizacao ? a.personalizacao.observacoes : '', dataHora(r.enviadoEm)])],
    Alunos: [['Aluno', 'Código', 'Situação', 'Enviado em'],
      ...d.alunos.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        .map((a) => [a.nome, `${a.codigo.slice(0, 4)}-${a.codigo.slice(4)}`, a.participou ? 'Participou' : 'Pendente', dataHora(a.enviadoEm)])],
    Sobre: [['Cópia gerada em', dataHora(d.geradoEm)],
      ['Votação', d.ajustes.votacaoAberta ? 'Aberta' : 'Encerrada'],
      ['Alunos cadastrados', d.alunos.length],
      ['Participaram', participaram],
      ['Participação (%)', pct(participaram, d.alunos.length)],
      ['Avaliações', linhas.length],
      ['Marcações “Quero este modelo”', linhas.filter(({ a }) => a.quero).length],
      ['Arquivos JSON', 'Um por dia nesta pasta, com todos os dados: servem para restaurar a votação se precisar.']],
  });
}

const urlGoogle = (u) => (typeof u === 'string' && /^https:\/\/(docs|drive)\.google\.com\//.test(u) ? u : null);

/** Envia o retrato ao Apps Script. Devolve { planilha, pasta } ou lança um erro legível. */
export async function enviarCopia(url, token, dados, { tempoMs = 45000 } = {}) {
  const corpo = JSON.stringify({ token, versao: 1, geradoEm: dados.geradoEm, abas: montarAbas(dados), copia: dados });
  let r;
  try {
    // O Apps Script responde com um redirecionamento; o fetch segue e lê o resultado.
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo, redirect: 'follow', signal: AbortSignal.timeout(tempoMs) });
  } catch (e) {
    throw new Error(e && e.name === 'TimeoutError' ? 'O Google demorou demais para responder.' : 'Não foi possível falar com o Google.');
  }
  const texto = await r.text();
  let res;
  try {
    res = JSON.parse(texto);
  } catch {
    throw new Error(`Resposta inesperada do Google (HTTP ${r.status}). Confira se o script foi implantado como App da Web com acesso para qualquer pessoa.`);
  }
  if (!r.ok || !res || res.ok !== true) throw new Error(String((res && res.erro) || `HTTP ${r.status}`).slice(0, 200));
  return { planilha: urlGoogle(res.planilha), pasta: urlGoogle(res.pasta) };
}
