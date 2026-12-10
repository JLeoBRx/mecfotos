/**
 * MEC 3 · 2027 — Cópia da votação no Google Drive (Google Apps Script)
 *
 * Como instalar (uma vez só, logado na conta Google que vai guardar a cópia):
 *  1. Abra https://script.google.com e clique em "Novo projeto".
 *  2. Apague o que estiver no editor, cole este arquivo inteiro e salve (Ctrl+S).
 *  3. Clique em "Implantar" > "Nova implantação" > engrenagem > "App da Web".
 *     Executar como: "Eu". Quem pode acessar: "Qualquer pessoa". Clique em "Implantar".
 *  4. Autorize o acesso ao Drive. Se aparecer "O Google não verificou este app",
 *     clique em "Avançado" > "Acessar ... (não seguro)" > "Permitir" (o script é seu).
 *  5. Copie o "URL do app da Web" (termina em /exec) e passe para quem configura o site.
 *
 * A cada mudança na votação, o servidor do site manda um retrato completo. Este script
 * grava, na pasta "MEC 3 · 2027 — Votação (cópia)" do seu Drive, a planilha
 * "Votação dos uniformes — MEC 3 · 2027" (abas Resumo, Avaliações, Alunos e Sobre) e um
 * arquivo JSON por dia com todos os dados, que serve para restaurar a votação.
 * Só aceita pedidos com a chave secreta do servidor, guardada no primeiro envio.
 * Para aceitar uma chave nova, rode a função esquecerChave() uma vez.
 */
const PASTA = 'MEC 3 · 2027 — Votação (cópia)';
const PLANILHA = 'Votação dos uniformes — MEC 3 · 2027';
const FUSO = 'America/Sao_Paulo';

function doPost(e) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(30000)) return responder({ ok: false, erro: 'Ocupado; tente de novo.' });
  try {
    const dados = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const props = PropertiesService.getScriptProperties();
    const chave = String(dados.token || '');
    if (chave.length < 32) return responder({ ok: false, erro: 'Pedido sem chave.' });
    const guardada = props.getProperty('CHAVE');
    if (!guardada) props.setProperty('CHAVE', chave);
    else if (guardada !== chave) return responder({ ok: false, erro: 'Chave não confere. Rode esquecerChave() no script para aceitar a nova.' });
    if (!dados.abas || !dados.copia) return responder({ ok: false, erro: 'Pedido incompleto.' });

    const pasta = obterPasta(props);
    const planilha = obterPlanilha(props, pasta);
    const nomes = Object.keys(dados.abas);
    nomes.forEach((nome) => escreverAba(planilha, nome, dados.abas[nome]));
    removerAbasVazias(planilha, nomes);
    const dia = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
    salvarArquivo(pasta, 'votacao-' + dia + '.json', JSON.stringify(dados.copia, null, 1));
    return responder({ ok: true, planilha: planilha.getUrl(), pasta: pasta.getUrl() });
  } catch (err) {
    return responder({ ok: false, erro: String((err && err.message) || err) });
  } finally {
    trava.releaseLock();
  }
}

/** Abrir o endereço no navegador só confirma que o script está no ar (não mostra dados). */
function doGet() {
  return responder({ ok: true, servico: 'Cópia da votação MEC 3 · 2027' });
}

function esquecerChave() {
  PropertiesService.getScriptProperties().deleteProperty('CHAVE');
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function obterPasta(props) {
  const id = props.getProperty('PASTA_ID');
  if (id) {
    try {
      const pasta = DriveApp.getFolderById(id);
      if (!pasta.isTrashed()) return pasta;
    } catch (e) { /* pasta apagada: cria outra */ }
  }
  const nova = DriveApp.createFolder(PASTA);
  props.setProperty('PASTA_ID', nova.getId());
  return nova;
}

function obterPlanilha(props, pasta) {
  const id = props.getProperty('PLANILHA_ID');
  if (id) {
    try {
      if (!DriveApp.getFileById(id).isTrashed()) return SpreadsheetApp.openById(id);
    } catch (e) { /* planilha apagada: cria outra */ }
  }
  const nova = SpreadsheetApp.create(PLANILHA);
  DriveApp.getFileById(nova.getId()).moveTo(pasta);
  props.setProperty('PLANILHA_ID', nova.getId());
  return nova;
}

function escreverAba(planilha, nome, linhas) {
  const aba = planilha.getSheetByName(nome) || planilha.insertSheet(nome);
  aba.clearContents();
  if (!linhas || !linhas.length) return;
  const largura = Math.max.apply(null, linhas.map((l) => l.length));
  const valores = linhas.map((l) => {
    const c = l.slice();
    while (c.length < largura) c.push('');
    return c;
  });
  aba.getRange(1, 1, valores.length, largura).setValues(valores);
  if (nome !== 'Sobre') {
    aba.getRange(1, 1, 1, largura).setFontWeight('bold');
    aba.setFrozenRows(1);
  }
}

/** A planilha nova vem com uma aba vazia ("Página1"); some depois que as nossas existem. */
function removerAbasVazias(planilha, nomes) {
  planilha.getSheets().forEach((aba) => {
    if (nomes.indexOf(aba.getName()) < 0 && aba.getLastRow() === 0 && planilha.getSheets().length > 1) planilha.deleteSheet(aba);
  });
}

function salvarArquivo(pasta, nome, conteudo) {
  const existentes = pasta.getFilesByName(nome);
  if (existentes.hasNext()) existentes.next().setContent(conteudo);
  else pasta.createFile(nome, conteudo, 'application/json');
}
