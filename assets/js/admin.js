/* ==========================================================================
   MEC 3 — 2027 · Painel da comissão
   Tudo vem de /api/admin/* (sessão validada no servidor). Conteúdo digitado
   por alunos é sempre inserido como texto, nunca como HTML.
   ========================================================================== */
(() => {
  'use strict';

  const doc = document;
  const $ = (sel, ctx = doc) => ctx.querySelector(sel);
  const $$ = (sel, ctx = doc) => Array.from(ctx.querySelectorAll(sel));
  const OPINIAO = { gostei: 'Gostei', parcial: 'Gostei parcialmente', nao: 'Não gostei' };
  const CATEGORIA = { jaqueta: 'Jaqueta', camiseta: 'Camiseta' };

  const S = { dados: null, aba: 'geral', filtros: { modelo: '', opiniao: '', quero: '', busca: '' }, comparar: [] };

  function h(tag, props, ...filhos) {
    const n = doc.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'style') n.style.cssText = v;
      else if (k === 'sym') n.style.setProperty('--sym', `url("${new URL(v, doc.baseURI).href}")`);
      else n.setAttribute(k, v === true ? '' : v);
    });
    filhos.flat(Infinity).forEach((f) => {
      if (f === null || f === undefined || f === false) return;
      n.append(f instanceof Node ? f : doc.createTextNode(String(f)));
    });
    return n;
  }
  const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const pct = (v) => `${Math.round(v * 100)}%`;
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  /* ------------------------------------------------------------------- API */
  class SessaoExpirada extends Error {}
  async function api(caminho, { metodo = 'GET', corpo, bruto, tipo } = {}) {
    const headers = {};
    if (metodo !== 'GET') headers['x-mec3'] = '1';
    if (corpo !== undefined) headers['content-type'] = 'application/json';
    if (bruto) headers['content-type'] = tipo;
    let res;
    // No plano gratuito o servidor "dorme"; a primeira resposta pode levar até um minuto.
    const lento = setTimeout(() => { $('#sync').textContent = 'Conectando ao servidor…'; const e = $('#login-erro'); if (!$('#login-view').hidden) { e.textContent = 'Conectando ao servidor… na primeira vez pode levar até um minuto.'; e.hidden = false; } }, 2500);
    try {
      res = await fetch(`api/admin/${caminho}`, {
        method: metodo, headers, credentials: 'same-origin',
        body: bruto || (corpo !== undefined ? JSON.stringify(corpo) : undefined),
      });
    } catch (e) {
      throw new Error('Sem conexão com o servidor. Tente de novo.');
    } finally {
      clearTimeout(lento);
    }
    const dados = await res.json().catch(() => ({}));
    if (res.status === 401 && caminho !== 'login') {
      mostrarLogin(caminho === 'sessao' ? '' : 'Sua sessão terminou. Entre novamente.');
      throw new SessaoExpirada();
    }
    if (!res.ok) throw new Error(dados.erro || 'Não foi possível concluir.');
    return dados;
  }
  const falhou = (e) => { if (!(e instanceof SessaoExpirada)) window.alert(e.message); };

  /* ------------------------------------------------------------- entrada */
  function mostrarLogin(msg) {
    $('#app').hidden = true;
    $('#login-view').hidden = false;
    const erro = $('#login-erro');
    erro.hidden = !msg;
    erro.textContent = msg || '';
    ($('#usuario').value ? $('#senha') : $('#usuario')).focus();
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const botao = $('#login-btn');
    botao.disabled = true;
    try {
      await api('login', { metodo: 'POST', corpo: { usuario: $('#usuario').value.trim(), senha: $('#senha').value } });
      $('#senha').value = '';
      $('#login-view').hidden = true;
      $('#app').hidden = false;
      await carregar();
    } catch (err) {
      $('#login-erro').textContent = err.message;
      $('#login-erro').hidden = false;
    } finally {
      botao.disabled = false;
    }
  });
  $('#sair').addEventListener('click', async () => {
    await api('logout', { metodo: 'POST' }).catch(() => {});
    S.dados = null;
    mostrarLogin();
  });

  /* ------------------------------------------------------------- dados */
  async function carregar() {
    $('#sync').textContent = 'Atualizando…';
    try {
      S.dados = await api('dados');
      $('#sync').textContent = `Atualizado às ${new Date(S.dados.geradoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
      render();
    } catch (e) {
      $('#sync').textContent = '';
      falhou(e);
    }
  }
  $('#atualizar').addEventListener('click', carregar);

  function estatisticas() {
    const { catalogo, respostas } = S.dados;
    const mapa = new Map();
    const novo = (m) => ({ m, gostei: 0, parcial: 0, nao: 0, total: 0, quero: 0, positivos: [], negativos: [], pers: [] });
    catalogo.modelos.forEach((m) => mapa.set(m.id, novo(m)));
    respostas.forEach((r) => r.avaliacoes.forEach((a) => {
      if (!mapa.has(a.modeloId)) mapa.set(a.modeloId, novo({ id: a.modeloId, nome: `${a.modelo} (removido)`, codigo: a.codigo, categoria: a.categoria }));
      const e = mapa.get(a.modeloId);
      e[a.opiniao] += 1;
      e.total += 1;
      if (a.quero) e.quero += 1;
      if (a.gostou) e.positivos.push({ aluno: r.aluno, texto: a.gostou });
      if (a.naoGostou) e.negativos.push({ aluno: r.aluno, texto: a.naoGostou });
      if (a.personalizacao) e.pers.push({ aluno: r.aluno, ...a.personalizacao });
    }));
    mapa.forEach((e) => {
      e.aprovacao = e.total ? (e.gostei + e.parcial * 0.5) / e.total : 0;
      e.rejeicao = e.total ? e.nao / e.total : 0;
    });
    return [...mapa.values()];
  }

  function linhasAvaliacoes() {
    const linhas = [];
    S.dados.respostas.forEach((r) => r.avaliacoes.forEach((a) => linhas.push({ r, a })));
    return linhas;
  }

  /* -------------------------------------------------------------- abas */
  $$('.a-tabs button').forEach((b) => b.addEventListener('click', () => {
    S.aba = b.dataset.aba;
    render();
    $('#main').focus({ preventScroll: true });
  }));

  function render() {
    $$('.a-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === S.aba)));
    const main = $('#main');
    main.textContent = '';
    if (!S.dados) return;
    const abas = { geral, avaliacoes, comentarios, comparar, personalizacoes, uniformes, simbolos, turma };
    main.append(...[].concat(abas[S.aba]()));
  }

  const imgModelo = (m) => (m && m.frente ? h('img', { src: m.frente.src, alt: '', loading: 'lazy' }) : h('img', { alt: '' }));

  /* ---------------------------------------------------------- visão geral */
  function graficoAprovacao(est) {
    const comDados = est.filter((e) => e.total).sort((a, b) => b.aprovacao - a.aprovacao);
    if (!comDados.length) return h('p', { class: 'a-empty', text: 'Ainda não há avaliações. Os gráficos aparecem assim que os alunos enviarem respostas.' });
    return h('div', null,
      h('div', { class: 'a-legend' },
        h('span', { style: '--c: var(--gold)', text: 'Gostei' }),
        h('span', { style: '--c: var(--cream-deep)', text: 'Gostei parcialmente' }),
        h('span', { style: '--c: var(--wine-bright)', text: 'Não gostei' })),
      h('div', { class: 'a-chart', role: 'list' }, comDados.map((e) => {
        const seg = (k) => (e[k] ? h('span', { class: `is-${k}`, style: `width:${(e[k] / e.total) * 100}%`, title: `${OPINIAO[k]}: ${e[k]}` }, e[k]) : null);
        return h('div', { class: 'a-bar-row', role: 'listitem', 'aria-label': `${e.m.nome}: ${e.gostei} gostaram, ${e.parcial} gostaram parcialmente, ${e.nao} não gostaram` },
          imgModelo(e.m),
          h('p', { class: 'a-bar-row__name' }, e.m.nome, h('small', { text: `${e.m.codigo ? `${e.m.codigo} · ` : ''}${plural(e.total, 'avaliação', 'avaliações')}` })),
          h('div', { class: 'a-bar' }, seg('gostei'), seg('parcial'), seg('nao')),
          h('p', { class: 'a-bar-row__pct' }, pct(e.aprovacao), h('small', { text: `rejeição ${pct(e.rejeicao)}` })));
      })));
  }

  /** Quantos alunos marcaram "Quero este modelo" em cada modelo (cada aluno marca quantos quiser). */
  function graficoQuero(est, participaram) {
    if (!participaram) return h('p', { class: 'a-empty', text: 'Ainda não há respostas. Aqui aparece quantos alunos querem cada modelo.' });
    const linhas = est.filter((e) => e.m.ativo !== false || e.quero).sort((a, b) => b.quero - a.quero);
    return h('div', { class: 'a-chart', role: 'list' }, linhas.map((e) => h('div', { class: 'a-bar-row', role: 'listitem', 'aria-label': `${e.m.nome}: ${plural(e.quero, 'aluno quer', 'alunos querem')}` },
      imgModelo(e.m),
      h('p', { class: 'a-bar-row__name' }, e.m.nome, h('small', { text: `${e.m.codigo ? `${e.m.codigo} · ` : ''}${plural(e.quero, 'aluno quer', 'alunos querem')}` })),
      h('div', { class: 'a-bar' }, e.quero ? h('span', { class: 'is-gostei', style: `width:${(e.quero / participaram) * 100}%` }, e.quero) : null),
      h('p', { class: 'a-bar-row__pct' }, pct(e.quero / participaram), h('small', { text: 'de quem votou' })))));
  }

  function geral() {
    const { alunos, respostas, ajustes } = S.dados;
    const est = estatisticas();
    const totalAval = est.reduce((s, e) => s + e.total, 0);
    const totalPers = est.reduce((s, e) => s + e.pers.length, 0);
    const totalQuero = est.reduce((s, e) => s + e.quero, 0);
    const part = alunos.filter((a) => a.participou).length;
    const sw = h('input', { type: 'checkbox', checked: ajustes.votacaoAberta });
    sw.addEventListener('change', async () => {
      try {
        await api('ajustes', { metodo: 'PUT', corpo: { votacaoAberta: sw.checked } });
        S.dados.ajustes.votacaoAberta = sw.checked;
        render();
      } catch (e) { sw.checked = !sw.checked; falhou(e); }
    });
    return [
      h('h2', { class: 'a-h2', text: 'Visão geral' }),
      h('p', { class: 'a-sub', text: 'Participação da turma e aprovação de cada modelo. O índice de aprovação conta “gostei” como 1 e “gostei parcialmente” como ½.' }),
      h('div', { class: 'a-kpis' },
        h('div', { class: 'a-kpi' }, h('div', { class: 'a-kpi__v', text: alunos.length }), h('div', { class: 'a-kpi__l', text: 'Alunos cadastrados' })),
        h('div', { class: 'a-kpi' }, h('div', { class: 'a-kpi__v', text: part }), h('div', { class: 'a-kpi__l', text: 'Participaram' }), h('div', { class: 'a-kpi__x', text: alunos.length ? pct(part / alunos.length) : '—' })),
        h('div', { class: 'a-kpi' }, h('div', { class: 'a-kpi__v', text: totalAval }), h('div', { class: 'a-kpi__l', text: 'Avaliações' })),
        h('div', { class: 'a-kpi' }, h('div', { class: 'a-kpi__v', text: totalQuero }), h('div', { class: 'a-kpi__l', text: 'Marcações “Quero”' })),
        h('div', { class: 'a-kpi' }, h('div', { class: 'a-kpi__v', text: totalPers }), h('div', { class: 'a-kpi__l', text: 'Personalizações' })),
        h('div', { class: 'a-kpi' }, h('div', { class: 'a-kpi__v', text: respostas.length ? new Date(respostas[respostas.length - 1].enviadoEm).toLocaleDateString('pt-BR') : '—' }), h('div', { class: 'a-kpi__l', text: 'Última resposta' }))),
      h('div', { class: 'a-section' },
        h('label', { class: 'a-switch' }, sw, h('i'), ajustes.votacaoAberta ? 'Votação aberta para os alunos' : 'Votação encerrada (alunos não podem enviar)')),
      h('div', { class: 'a-section' }, h('h3', { text: 'Aprovação e rejeição por modelo' }), graficoAprovacao(est)),
      h('div', { class: 'a-section' }, h('h3', { text: 'Quantos alunos querem cada modelo' }),
        h('p', { class: 'a-sub', text: 'Cada aluno marca “Quero este modelo” em quantos modelos quiser.' }), graficoQuero(est, part)),
      secaoCopia(),
    ];
  }

  /** Situação da cópia automática da votação no Google Drive. */
  function secaoCopia() {
    const c = S.dados.copiaDrive || { configurada: false };
    const titulo = h('h3', { text: 'Cópia no Google Drive' });
    if (!c.configurada) return h('div', { class: 'a-section a-copia' }, titulo, h('p', { text: 'Ainda não configurada.' }));
    const ok = c.ultimaOk;
    const t = c.ultimaTentativa;
    const botao = h('button', { class: 'u-btn u-btn--ghost a-btn-sm', type: 'button' }, 'Fazer cópia agora');
    botao.addEventListener('click', async () => {
      botao.disabled = true;
      botao.textContent = 'Enviando…';
      try {
        S.dados.copiaDrive = await api('copia-drive', { metodo: 'POST' });
        render();
      } catch (e) {
        falhou(e);
        botao.disabled = false;
        botao.textContent = 'Fazer cópia agora';
      }
    });
    const link = (href, rotulo) => (href ? h('a', { class: 'u-btn u-btn--gold a-btn-sm', href, target: '_blank', rel: 'noopener noreferrer' }, rotulo) : null);
    return h('div', { class: 'a-section a-copia' }, titulo,
      h('p', { text: ok ? `Última cópia: ${dataHora(ok.quando)} · ${plural(ok.respostas, 'resposta', 'respostas')} · ${plural(ok.alunos, 'aluno', 'alunos')}. Cada resposta nova é copiada sozinha.` : 'Nenhuma cópia feita ainda.' }),
      t && !t.ok ? h('p', { class: 'is-erro', text: `A última tentativa (${dataHora(t.quando)}) falhou: ${t.erro} O sistema tenta de novo sozinho.` }) : null,
      h('div', { class: 'a-copia__acoes' }, botao, link(ok && ok.planilha, 'Abrir planilha'), link(ok && ok.pasta, 'Abrir pasta')));
  }

  /* ----------------------------------------------------------- avaliações */
  function avaliacoes() {
    const f = S.filtros;
    const modelos = S.dados.catalogo.modelos;
    const busca = f.busca.trim().toLocaleLowerCase('pt-BR');
    const linhas = linhasAvaliacoes().filter(({ r, a }) => (!f.modelo || a.modeloId === f.modelo) && (!f.opiniao || a.opiniao === f.opiniao)
      && (!f.quero || (f.quero === 'sim') === Boolean(a.quero))
      && (!busca || `${r.aluno} ${a.gostou} ${a.naoGostou}`.toLocaleLowerCase('pt-BR').includes(busca)));
    const selModelo = h('select', { 'aria-label': 'Filtrar por modelo', onchange: (e) => { f.modelo = e.target.value; render(); } },
      h('option', { value: '', text: 'Todos os modelos' }), modelos.map((m) => h('option', { value: m.id, selected: f.modelo === m.id, text: `${m.codigo ? `${m.codigo} · ` : ''}${m.nome}` })));
    const selOp = h('select', { 'aria-label': 'Filtrar por opinião', onchange: (e) => { f.opiniao = e.target.value; render(); } },
      h('option', { value: '', text: 'Todas as opiniões' }), Object.entries(OPINIAO).map(([k, v]) => h('option', { value: k, selected: f.opiniao === k, text: v })));
    const selQuero = h('select', { 'aria-label': 'Filtrar por “Quero este modelo”', onchange: (e) => { f.quero = e.target.value; render(); } },
      [['', 'Quer ou não'], ['sim', 'Quer o modelo'], ['nao', 'Não marcou “Quero”']].map(([v, t]) => h('option', { value: v, selected: f.quero === v, text: t })));
    const campo = h('input', { type: 'search', placeholder: 'Buscar aluno ou comentário', value: f.busca, 'aria-label': 'Buscar' });
    let t = 0;
    campo.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.busca = campo.value; render(); $('.a-filters input').focus(); }, 250); });
    return [
      h('h2', { class: 'a-h2', text: 'Avaliações' }),
      h('p', { class: 'a-sub', text: 'Cada linha é a opinião de um aluno sobre um modelo.' }),
      h('div', { class: 'a-filters' }, selModelo, selOp, selQuero, campo, h('span', { class: 'a-count', text: plural(linhas.length, 'avaliação', 'avaliações') })),
      linhas.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
        h('thead', null, h('tr', null, ['Aluno', 'Modelo', 'Opinião', 'Quer?', 'O que gostou', 'O que não gostou', 'Enviado em'].map((c) => h('th', { scope: 'col', text: c })))),
        h('tbody', null, linhas.map(({ r, a }) => h('tr', null,
          h('td', { text: r.aluno }),
          h('td', { text: `${a.codigo ? `${a.codigo} · ` : ''}${a.modelo}` }),
          h('td', null, h('span', { class: `a-pill is-${a.opiniao}`, text: OPINIAO[a.opiniao] })),
          celulaQuero(a),
          h('td', { class: a.gostou ? '' : 'is-muted', text: a.gostou || '—' }),
          h('td', { class: a.naoGostou ? '' : 'is-muted', text: a.naoGostou || '—' }),
          h('td', { class: 'is-muted', text: dataHora(r.enviadoEm) })))))) : h('p', { class: 'a-empty', text: 'Nenhuma avaliação com esses filtros.' }),
    ];
  }

  function celulaQuero(a) {
    return a.quero ? h('td', null, h('span', { class: 'a-pill is-quero', text: 'Quero' })) : h('td', { class: 'is-muted', text: '—' });
  }

  /* ---------------------------------------------------------- comentários */
  function comentarios() {
    const est = estatisticas().filter((e) => e.positivos.length || e.negativos.length);
    const lista = (itens, vazio) => (itens.length ? h('ul', null, itens.map((c) => h('li', null, c.texto, h('small', { text: c.aluno })))) : h('p', { class: 'a-sub', text: vazio }));
    return [
      h('h2', { class: 'a-h2', text: 'Comentários' }),
      h('p', { class: 'a-sub', text: 'O que os alunos escreveram em “O que você gostou?” e “O que você não gostou?”, por modelo.' }),
      est.length ? h('div', { class: 'a-comments' }, est.map((e) => h('section', { class: 'a-comment-model' },
        h('h4', { text: `${e.m.codigo ? `${e.m.codigo} · ` : ''}${e.m.nome}` }),
        h('div', { class: 'a-cols' },
          h('div', { class: 'a-col is-pos' }, h('h5', { text: `Pontos positivos (${e.positivos.length})` }), lista(e.positivos, 'Nenhum comentário positivo.')),
          h('div', { class: 'a-col is-neg' }, h('h5', { text: `Pontos negativos (${e.negativos.length})` }), lista(e.negativos, 'Nenhum comentário negativo.')))))) : h('p', { class: 'a-empty', text: 'Ainda não há comentários.' }),
    ];
  }

  /* ------------------------------------------------------------ comparar */
  function comparar() {
    const est = estatisticas();
    if (!S.comparar.length) S.comparar = est.filter((e) => e.m.frente).slice(0, 3).map((e) => e.m.id);
    const escolhidos = est.filter((e) => S.comparar.includes(e.m.id));
    return [
      h('h2', { class: 'a-h2', text: 'Comparar modelos' }),
      h('p', { class: 'a-sub', text: 'Escolha até 4 modelos para ver lado a lado.' }),
      h('div', { class: 'a-pick' }, est.map((e) => {
        const cb = h('input', { type: 'checkbox', checked: S.comparar.includes(e.m.id) });
        cb.addEventListener('change', () => {
          if (cb.checked && S.comparar.length >= 4) { cb.checked = false; return; }
          S.comparar = cb.checked ? [...S.comparar, e.m.id] : S.comparar.filter((id) => id !== e.m.id);
          render();
        });
        return h('label', null, cb, `${e.m.codigo ? `${e.m.codigo} · ` : ''}${e.m.nome}`);
      })),
      escolhidos.length ? h('div', { class: 'a-compare' }, escolhidos.map((e) => h('article', { class: 'a-card' },
        imgModelo(e.m),
        h('h4', { text: e.m.nome }),
        h('div', { class: 'a-big', text: e.total ? pct(e.aprovacao) : '—' }),
        h('div', { class: 'a-bar', style: 'margin-top:10px' },
          ['gostei', 'parcial', 'nao'].map((k) => (e[k] ? h('span', { class: `is-${k}`, style: `width:${(e[k] / e.total) * 100}%` }, e[k]) : null))),
        h('dl', null,
          h('dt', { text: 'Gostei' }), h('dd', { text: e.gostei }),
          h('dt', { text: 'Gostei parcialmente' }), h('dd', { text: e.parcial }),
          h('dt', { text: 'Não gostei' }), h('dd', { text: e.nao }),
          h('dt', { text: 'Querem o modelo' }), h('dd', { text: e.quero }),
          h('dt', { text: 'Rejeição' }), h('dd', { text: e.total ? pct(e.rejeicao) : '—' }),
          h('dt', { text: 'Personalizações' }), h('dd', { text: e.pers.length })),
        e.positivos[0] ? h('p', null, h('b', { text: '+ ' }), e.positivos[0].texto) : null,
        e.negativos[0] ? h('p', null, h('b', { text: '− ' }), e.negativos[0].texto) : null))) : h('p', { class: 'a-empty', text: 'Selecione modelos acima.' }),
    ];
  }

  /* ------------------------------------------------------ personalizações */
  function personalizacoes() {
    const { catalogo } = S.dados;
    const linhas = linhasAvaliacoes().filter(({ a }) => a.personalizacao);
    const contagem = new Map(catalogo.simbolos.map((s) => [s.id, 0]));
    const nomes = new Map();
    linhas.forEach(({ a }) => {
      const p = a.personalizacao;
      if (p.simboloId) contagem.set(p.simboloId, (contagem.get(p.simboloId) || 0) + 1);
      if (p.nome) nomes.set(p.nome.toLocaleUpperCase('pt-BR'), (nomes.get(p.nome.toLocaleUpperCase('pt-BR')) || 0) + 1);
    });
    const sem = linhas.filter(({ a }) => !a.personalizacao.simboloId).length;
    return [
      h('h2', { class: 'a-h2', text: 'Personalizações' }),
      h('p', { class: 'a-sub', text: 'Nomes, símbolos e observações escolhidos por quem gostou (ou gostou parcialmente) de um modelo.' }),
      h('div', { class: 'a-section' }, h('h3', { text: 'Símbolos escolhidos' }),
        h('div', { class: 'a-syms' },
          catalogo.simbolos.map((s) => h('div', { class: 'a-sym' }, h('i', { sym: s.imagem && s.imagem.src, class: s.imagem ? '' : 'is-none' }), h('div', null, h('b', { text: s.nome }), h('span', { text: plural(contagem.get(s.id) || 0, 'escolha', 'escolhas') })))),
          h('div', { class: 'a-sym' }, h('i', { class: 'is-none' }), h('div', null, h('b', { text: 'Sem símbolo' }), h('span', { text: plural(sem, 'personalização', 'personalizações') }))))),
      h('div', { class: 'a-section' }, h('h3', { text: `Nomes escolhidos (${nomes.size})` }),
        nomes.size ? h('div', { class: 'a-names' }, [...nomes].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).map(([n, q]) => h('span', null, n, q > 1 ? h('small', { text: `×${q}` }) : null))) : h('p', { class: 'a-empty', text: 'Nenhum nome escolhido ainda.' })),
      h('div', { class: 'a-section' }, h('h3', { text: 'Todas as personalizações' }),
        linhas.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
          h('thead', null, h('tr', null, ['Aluno', 'Modelo', 'Nome no uniforme', 'Símbolo', 'Observações', 'Opinião', 'Quer?'].map((c) => h('th', { scope: 'col', text: c })))),
          h('tbody', null, linhas.map(({ r, a }) => h('tr', null,
            h('td', { text: r.aluno }),
            h('td', { text: `${a.codigo ? `${a.codigo} · ` : ''}${a.modelo}` }),
            h('td', { class: a.personalizacao.nome ? 'a-mono' : 'is-muted', text: a.personalizacao.nome ? a.personalizacao.nome.toLocaleUpperCase('pt-BR') : '—' }),
            h('td', { class: a.personalizacao.simbolo ? '' : 'is-muted', text: a.personalizacao.simbolo || '—' }),
            h('td', { class: a.personalizacao.observacoes ? '' : 'is-muted', text: a.personalizacao.observacoes || '—' }),
            h('td', null, h('span', { class: `a-pill is-${a.opiniao}`, text: OPINIAO[a.opiniao] })),
            celulaQuero(a)))))) : h('p', { class: 'a-empty', text: 'Nenhuma personalização ainda.' })),
    ];
  }

  /* ----------------------------------------------------- imagens (envio) */
  async function enviarImagem(arquivo, { transparencia } = {}) {
    if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) throw new Error('Use uma imagem JPG, PNG ou WebP.');
    const bmp = await createImageBitmap(arquivo);
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k);
    const hgt = Math.round(bmp.height * k);
    const c = doc.createElement('canvas');
    c.width = w;
    c.height = hgt;
    c.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
    let blob = await new Promise((ok) => c.toBlob(ok, 'image/webp', 0.88));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise((ok) => c.toBlob(ok, transparencia ? 'image/png' : 'image/jpeg', 0.9));
    if (blob.size > 4.8 * 1024 * 1024) throw new Error('A imagem continua grande demais. Tente uma menor.');
    const r = await api('imagens', { metodo: 'POST', bruto: blob, tipo: blob.type });
    return { src: r.src, w, h: hgt };
  }

  /* ------------------------------------------------------------ uniformes */
  function uniformes() {
    const modelos = S.dados.catalogo.modelos;
    const mover = async (i, d) => {
      const ids = modelos.map((m) => m.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      try { await api('modelos/ordem', { metodo: 'PUT', corpo: { ids } }); await carregar(); } catch (e) { falhou(e); }
    };
    return [
      h('h2', { class: 'a-h2', text: 'Uniformes' }),
      h('p', { class: 'a-sub', text: 'Modelos mostrados aos alunos. Modelos ocultos continuam com as avaliações já recebidas.' }),
      h('div', { class: 'a-filters' }, h('button', { class: 'u-btn u-btn--gold a-btn-sm', type: 'button', onclick: () => editarModelo(null) }, '+ Adicionar modelo')),
      modelos.length ? h('div', { class: 'a-models' }, modelos.map((m, i) => h('div', { class: 'a-model-row' },
        imgModelo(m),
        m.costas ? h('img', { src: m.costas.src, alt: '', loading: 'lazy' }) : h('img', { alt: '' }),
        h('div', null,
          h('h4', { text: `${m.codigo ? `${m.codigo} · ` : ''}${m.nome}` }),
          h('p', null, `${CATEGORIA[m.categoria] || m.categoria} · ${plural((m.detalhes || []).length, 'detalhe', 'detalhes')} · `, h('span', { class: `a-pill ${m.ativo !== false ? 'is-ok' : 'is-wait'}`, text: m.ativo !== false ? 'Visível' : 'Oculto' }))),
        h('div', { class: 'a-actions' },
          h('button', { class: 'a-link', type: 'button', disabled: i === 0, 'aria-label': 'Subir', onclick: () => mover(i, -1) }, '↑'),
          h('button', { class: 'a-link', type: 'button', disabled: i === modelos.length - 1, 'aria-label': 'Descer', onclick: () => mover(i, 1) }, '↓'),
          h('button', { class: 'a-link', type: 'button', onclick: () => editarModelo(m) }, 'Editar'),
          h('button', { class: 'a-link is-danger', type: 'button', onclick: async () => {
            if (!window.confirm(`Remover “${m.nome}”? As avaliações já enviadas continuam no painel e nas exportações.`)) return;
            try { await api(`modelos/${encodeURIComponent(m.id)}`, { metodo: 'DELETE' }); await carregar(); } catch (e) { falhou(e); }
          } }, 'Remover'))))) : h('p', { class: 'a-empty', text: 'Nenhum modelo cadastrado.' }),
    ];
  }

  // Diálogo de criação/edição
  const dlg = $('#modelo-dlg');
  const fm = $('#modelo-form');
  let editando = null;
  let rascunho = null;
  $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));

  const CAIXA_PADRAO = { nome: { x: 0.25, y: 0.77, w: 0.5, h: 0.065, cor: '#5c1a2b' }, simbolo: { x: 0.62, y: 0.27, w: 0.17, h: 0.12, cor: '#5c1a2b' } };

  function desenharSlots() {
    ['frente', 'costas'].forEach((lado) => {
      const box = $(`[data-slot="${lado}"] .a-slot__img`, dlg);
      box.textContent = '';
      if (rascunho[lado]) box.appendChild(h('img', { src: rascunho[lado].src, alt: lado }));
    });
    const lista = $('#detalhes');
    lista.textContent = '';
    rascunho.detalhes.forEach((d, i) => {
      const legenda = h('input', { type: 'text', value: d.legenda || '', placeholder: 'Legenda', maxlength: 60, 'aria-label': `Legenda do detalhe ${i + 1}` });
      legenda.addEventListener('input', () => { d.legenda = legenda.value; });
      lista.appendChild(h('div', { class: 'a-det' }, h('img', { src: d.src, alt: '' }), legenda,
        h('button', { class: 'a-link is-danger', type: 'button', onclick: () => { rascunho.detalhes.splice(i, 1); desenharSlots(); } }, 'Remover')));
    });
    $('#detalhe-add').closest('label').hidden = rascunho.detalhes.length >= 6;
    desenharPrevia();
  }

  function desenharPrevia() {
    [['nome', 'costas', '#pv-costas'], ['simbolo', 'frente', '#pv-frente']].forEach(([tipo, lado, sel]) => {
      const caixa = $(sel, dlg);
      $('img', caixa).src = rascunho[lado] ? rascunho[lado].src : '';
      const c = rascunho.preview[tipo];
      const marca = $('.a-box', caixa);
      marca.hidden = !c;
      if (c) marca.style.cssText = `left:${c.x * 100}%;top:${c.y * 100}%;width:${c.w * 100}%;height:${c.h * 100}%`;
      const sliders = $(`[data-box="${tipo}"]`, dlg);
      sliders.textContent = '';
      const ativa = h('input', { type: 'checkbox', checked: !!c });
      ativa.addEventListener('change', () => { rascunho.preview[tipo] = ativa.checked ? { ...CAIXA_PADRAO[tipo] } : null; desenharPrevia(); });
      sliders.appendChild(h('label', { class: 'a-check' }, ativa, tipo === 'nome' ? 'Usar prévia do nome' : 'Usar prévia do símbolo'));
      if (!c) return;
      [['x', 'Esquerda'], ['y', 'Topo'], ['w', 'Largura'], ['h', 'Altura']].forEach(([k, rotulo]) => {
        const r = h('input', { type: 'range', min: 0, max: 1000, value: Math.round(c[k] * 1000) });
        const v = h('span', { text: pct(c[k]) });
        r.addEventListener('input', () => { c[k] = Number(r.value) / 1000; v.textContent = pct(c[k]); marca.style.cssText = `left:${c.x * 100}%;top:${c.y * 100}%;width:${c.w * 100}%;height:${c.h * 100}%`; });
        sliders.appendChild(h('label', null, rotulo, r, v));
      });
      const cor = h('input', { type: 'color', value: c.cor || '#5c1a2b' });
      cor.addEventListener('input', () => { c.cor = cor.value; });
      sliders.appendChild(h('label', null, 'Cor', cor, h('span')));
      // Opcional: a mesma foto sem o exemplo; a prévia desenha por cima dela em vez de apagar a área.
      const base = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
      base.addEventListener('change', () => aoEscolher(base, (img) => { c.base = img; }));
      sliders.appendChild(h('div', { class: 'a-base' },
        c.base ? h('img', { src: c.base.src, alt: '' }) : null,
        h('span', { text: c.base ? `Foto ${tipo === 'nome' ? 'das costas sem o nome' : 'da frente sem o símbolo'} enviada` : `Foto ${tipo === 'nome' ? 'das costas sem o nome' : 'da frente sem o símbolo'} (opcional)` }),
        h('label', { class: 'a-link' }, c.base ? 'Trocar' : 'Enviar', base),
        c.base ? h('button', { class: 'a-link is-danger', type: 'button', onclick: () => { delete c.base; desenharPrevia(); } }, 'Tirar') : null));
    });
  }

  function editarModelo(m) {
    editando = m;
    rascunho = m ? JSON.parse(JSON.stringify({ frente: m.frente, costas: m.costas, detalhes: m.detalhes || [], preview: m.preview || {} }))
      : { frente: null, costas: null, detalhes: [], preview: { nome: null, simbolo: null } };
    rascunho.preview = { nome: rascunho.preview.nome || null, simbolo: rascunho.preview.simbolo || null };
    $('#modelo-titulo').textContent = m ? `Editar ${m.nome}` : 'Novo modelo';
    fm.elements.categoria.value = m ? m.categoria : 'jaqueta';
    fm.elements.codigo.value = m ? m.codigo || '' : '';
    fm.elements.nome.value = m ? m.nome : '';
    fm.elements.descricao.value = m ? m.descricao || '' : '';
    fm.elements.ativo.checked = m ? m.ativo !== false : true;
    $('#modelo-erro').hidden = true;
    desenharSlots();
    dlg.showModal();
  }

  async function aoEscolher(input, aplicar) {
    const arquivo = input.files && input.files[0];
    input.value = '';
    if (!arquivo) return;
    const erro = $('#modelo-erro');
    erro.hidden = true;
    const salvar = $('#modelo-salvar');
    salvar.disabled = true;
    salvar.textContent = 'Enviando imagem…';
    try {
      aplicar(await enviarImagem(arquivo));
      desenharSlots();
    } catch (e) {
      if (!(e instanceof SessaoExpirada)) { erro.textContent = e.message; erro.hidden = false; }
    } finally {
      salvar.disabled = false;
      salvar.textContent = 'Salvar modelo';
    }
  }
  ['frente', 'costas'].forEach((lado) => {
    const input = $(`[data-slot="${lado}"] input[type="file"]`, dlg);
    input.addEventListener('change', () => aoEscolher(input, (img) => { rascunho[lado] = img; }));
  });
  $('#detalhe-add').addEventListener('change', (e) => aoEscolher(e.target, (img) => { rascunho.detalhes.push({ ...img, legenda: '' }); }));

  fm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = $('#modelo-erro');
    if (!fm.elements.nome.value.trim()) { erro.textContent = 'Dê um nome ao modelo.'; erro.hidden = false; return; }
    if (!rascunho.frente || !rascunho.costas) { erro.textContent = 'Envie as imagens da frente e das costas.'; erro.hidden = false; return; }
    const corpo = {
      categoria: fm.elements.categoria.value,
      codigo: fm.elements.codigo.value.trim(),
      nome: fm.elements.nome.value.trim(),
      descricao: fm.elements.descricao.value.trim(),
      ativo: fm.elements.ativo.checked,
      frente: rascunho.frente,
      costas: rascunho.costas,
      detalhes: rascunho.detalhes,
      preview: rascunho.preview,
    };
    try {
      if (editando) await api(`modelos/${encodeURIComponent(editando.id)}`, { metodo: 'PUT', corpo });
      else await api('modelos', { metodo: 'POST', corpo });
      dlg.close();
      await carregar();
    } catch (err) {
      if (!(err instanceof SessaoExpirada)) { erro.textContent = err.message; erro.hidden = false; }
    }
  });

  /* ------------------------------------------------------------- símbolos */
  function simbolos() {
    const lista = S.dados.catalogo.simbolos;
    const novoNome = h('input', { type: 'text', maxlength: 30, placeholder: 'Nome do novo símbolo', 'aria-label': 'Nome do novo símbolo' });
    const novoArq = h('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true });
    const novoImg = h('div', { class: 'a-symcard__img' }, h('span', { class: 'a-sub', text: 'Imagem (PNG transparente)' }));
    novoArq.addEventListener('change', () => {
      const f = novoArq.files[0];
      novoImg.textContent = '';
      novoImg.appendChild(f ? h('img', { src: URL.createObjectURL(f), alt: '' }) : h('span', { class: 'a-sub', text: 'Imagem (PNG transparente)' }));
    });
    const adicionar = async (e) => {
      const botao = e.currentTarget;
      if (!novoNome.value.trim()) { window.alert('Dê um nome ao símbolo.'); novoNome.focus(); return; }
      botao.disabled = true;
      try {
        const f = novoArq.files[0];
        const imagem = f ? await enviarImagem(f, { transparencia: true }) : null;
        await api('simbolos', { metodo: 'POST', corpo: { nome: novoNome.value, imagem } });
        await carregar();
      } catch (err) { falhou(err); botao.disabled = false; }
    };
    return [
      h('h2', { class: 'a-h2', text: 'Símbolos' }),
      h('p', { class: 'a-sub', text: `${plural(lista.length, 'símbolo', 'símbolos')} que os alunos escolhem na personalização. Prefira PNG com fundo transparente: a cor é aplicada automaticamente na prévia.` }),
      h('div', { class: 'a-symcards' }, lista.map((s) => {
        const nome = h('input', { type: 'text', value: s.nome, maxlength: 30, 'aria-label': `Nome do símbolo ${s.nome}` });
        const arquivo = h('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true });
        arquivo.addEventListener('change', async () => {
          const f = arquivo.files[0];
          arquivo.value = '';
          if (!f) return;
          try {
            const img = await enviarImagem(f, { transparencia: true });
            await api(`simbolos/${encodeURIComponent(s.id)}`, { metodo: 'PUT', corpo: { imagem: img } });
            await carregar();
          } catch (e) { falhou(e); }
        });
        return h('div', { class: 'a-symcard' },
          h('div', { class: 'a-symcard__img' }, s.imagem ? h('i', { sym: s.imagem.src }) : h('span', { class: 'a-sub', text: 'Sem imagem' })),
          nome,
          h('div', { class: 'a-actions' },
            h('button', { class: 'a-link', type: 'button', onclick: async () => {
              try { await api(`simbolos/${encodeURIComponent(s.id)}`, { metodo: 'PUT', corpo: { nome: nome.value } }); await carregar(); } catch (e) { falhou(e); }
            } }, 'Salvar nome'),
            h('label', { class: 'a-link' }, 'Trocar imagem', arquivo),
            s.imagem ? h('button', { class: 'a-link is-danger', type: 'button', onclick: async () => {
              if (!window.confirm(`Remover a imagem de ${s.nome}?`)) return;
              try { await api(`simbolos/${encodeURIComponent(s.id)}`, { metodo: 'PUT', corpo: { imagem: null } }); await carregar(); } catch (e) { falhou(e); }
            } }, 'Remover imagem') : null,
            h('button', { class: 'a-link is-danger', type: 'button', onclick: async () => {
              if (!window.confirm(`Remover o símbolo ${s.nome} da lista? Só é possível se nenhum aluno o escolheu.`)) return;
              try { await api(`simbolos/${encodeURIComponent(s.id)}`, { metodo: 'DELETE' }); await carregar(); } catch (e) { falhou(e); }
            } }, 'Remover símbolo')));
      }),
      h('div', { class: 'a-symcard a-symcard--novo' },
        novoImg,
        novoNome,
        h('div', { class: 'a-actions' },
          h('label', { class: 'a-link' }, 'Escolher imagem', novoArq),
          h('button', { class: 'a-link', type: 'button', onclick: adicionar }, '+ Adicionar símbolo')))),
    ];
  }

  /* ---------------------------------------------------------------- turma */
  function turma() {
    const { alunos } = S.dados;
    const area = h('textarea', { rows: 5, placeholder: 'Um nome por linha', 'aria-label': 'Nomes dos alunos' });
    const acao = async (fn) => { try { await fn(); await carregar(); } catch (e) { falhou(e); } };
    return [
      h('h2', { class: 'a-h2', text: 'Turma e códigos' }),
      h('p', { class: 'a-sub', text: 'Cada aluno recebe um código individual para votar uma vez. Entregue o código só ao próprio aluno.' }),
      h('div', { class: 'a-roster' },
        h('label', { class: 'u-field' }, 'Adicionar alunos', area),
        h('div', { class: 'a-actions' },
          h('button', { class: 'u-btn u-btn--gold a-btn-sm', type: 'button', onclick: () => acao(async () => {
            const nomes = area.value.split('\n').map((n) => n.trim()).filter(Boolean);
            if (!nomes.length) throw new Error('Digite pelo menos um nome.');
            const r = await api('alunos', { metodo: 'POST', corpo: { nomes } });
            if (r.criados.length < nomes.length) window.alert(`${r.criados.length} aluno(s) adicionado(s). Nomes repetidos foram ignorados.`);
          }) }, 'Gerar códigos'),
          h('button', { class: 'u-btn u-btn--ghost a-btn-sm', type: 'button', onclick: () => exportar('csv-turma') }, 'Exportar códigos (.csv)'),
          h('button', { class: 'u-btn u-btn--ghost a-btn-sm', type: 'button', onclick: () => window.print() }, 'Imprimir lista'))),
      alunos.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
        h('thead', null, h('tr', null, ['Aluno', 'Código', 'Situação', 'Ações'].map((c) => h('th', { scope: 'col', text: c })))),
        h('tbody', null, alunos.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((a) => h('tr', null,
          h('td', { text: a.nome }),
          h('td', { class: 'a-mono', text: `${a.codigo.slice(0, 4)}-${a.codigo.slice(4)}` }),
          h('td', null, h('span', { class: `a-pill ${a.participou ? 'is-ok' : 'is-wait'}`, text: a.participou ? `Participou · ${dataHora(a.enviadoEm)}` : 'Pendente' })),
          h('td', null, h('div', { class: 'a-actions' },
            h('button', { class: 'a-link', type: 'button', onclick: () => window.confirm(`Gerar um novo código para ${a.nome}? O código atual deixa de valer.`) && acao(() => api(`alunos/${encodeURIComponent(a.id)}`, { metodo: 'PUT', corpo: { novoCodigo: true } })) }, 'Novo código'),
            a.participou ? h('button', { class: 'a-link', type: 'button', onclick: () => window.confirm(`Apagar as respostas de ${a.nome} e liberar um novo envio?`) && acao(() => api(`respostas/${encodeURIComponent(a.id)}`, { metodo: 'DELETE' })) }, 'Liberar novo envio') : null,
            h('button', { class: 'a-link is-danger', type: 'button', onclick: () => window.confirm(`Remover ${a.nome} da turma? As respostas dessa pessoa também serão apagadas.`) && acao(() => api(`alunos/${encodeURIComponent(a.id)}`, { metodo: 'DELETE' })) }, 'Remover')))))))) : h('p', { class: 'a-empty', text: 'Nenhum aluno cadastrado. Cole os nomes acima para gerar os códigos.' }),
    ];
  }

  /* ------------------------------------------------------------- exportar */
  const menu = $('#exportar-menu');
  $('#exportar').addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    $('#exportar').setAttribute('aria-expanded', String(!menu.hidden));
  });
  doc.addEventListener('click', (e) => {
    if (!menu.hidden && !e.target.closest('.a-menu')) { menu.hidden = true; $('#exportar').setAttribute('aria-expanded', 'false'); }
  });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-export]');
    if (!b) return;
    menu.hidden = true;
    exportar(b.dataset.export);
  });

  function tabelaAvaliacoes() {
    return [['Aluno', 'Modelo', 'Código do modelo', 'Categoria', 'Opinião', 'Quer o modelo', 'O que gostou', 'O que não gostou', 'Nome no uniforme', 'Símbolo', 'Observações', 'Enviado em'],
      ...linhasAvaliacoes().map(({ r, a }) => [r.aluno, a.modelo, a.codigo || '', CATEGORIA[a.categoria] || a.categoria, OPINIAO[a.opiniao], a.quero ? 'Sim' : 'Não', a.gostou, a.naoGostou,
        a.personalizacao ? a.personalizacao.nome : '', a.personalizacao ? a.personalizacao.simbolo : '', a.personalizacao ? a.personalizacao.observacoes : '', dataHora(r.enviadoEm)])];
  }
  function tabelaPersonalizacoes() {
    return [['Aluno', 'Modelo', 'Código do modelo', 'Nome no uniforme', 'Símbolo', 'Observações', 'Opinião', 'Quer o modelo'],
      ...linhasAvaliacoes().filter(({ a }) => a.personalizacao).map(({ r, a }) => [r.aluno, a.modelo, a.codigo || '', a.personalizacao.nome, a.personalizacao.simbolo, a.personalizacao.observacoes, OPINIAO[a.opiniao], a.quero ? 'Sim' : 'Não'])];
  }
  function tabelaTurma() {
    return [['Aluno', 'Código', 'Situação', 'Enviado em'],
      ...S.dados.alunos.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((a) => [a.nome, `${a.codigo.slice(0, 4)}-${a.codigo.slice(4)}`, a.participou ? 'Participou' : 'Pendente', dataHora(a.enviadoEm)])];
  }
  function tabelaResumo() {
    return [['Modelo', 'Código', 'Categoria', 'Gostei', 'Gostei parcialmente', 'Não gostei', 'Total', 'Querem o modelo', 'Índice de aprovação (%)', 'Rejeição (%)', 'Personalizações'],
      ...estatisticas().map((e) => [e.m.nome, e.m.codigo || '', CATEGORIA[e.m.categoria] || '', e.gostei, e.parcial, e.nao, e.total, e.quero, Math.round(e.aprovacao * 100), Math.round(e.rejeicao * 100), e.pers.length])];
  }

  function baixar(blob, nome) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: nome });
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  // CSV no padrão do Excel em português: separador ";" e BOM para acentos.
  const csv = (linhas) => `\uFEFF${linhas.map((l) => l.map((v) => {
    const s = String(v ?? '');
    const seguro = /^[=+\-@]/.test(s) ? `'${s}` : s; // evita fórmulas maliciosas no Excel
    return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  }).join(';')).join('\r\n')}`;

  function exportar(tipo) {
    if (!S.dados) return;
    const dia = new Date().toISOString().slice(0, 10);
    if (tipo === 'xlsx') {
      baixar(window.MEC3XLSX.gerar([
        { nome: 'Resumo', linhas: tabelaResumo() },
        { nome: 'Avaliações', linhas: tabelaAvaliacoes() },
        { nome: 'Personalizações', linhas: tabelaPersonalizacoes() },
        { nome: 'Turma', linhas: tabelaTurma() },
      ]), `mec3-2027-uniformes-${dia}.xlsx`);
      return;
    }
    const mapa = { 'csv-avaliacoes': ['avaliacoes', tabelaAvaliacoes], 'csv-personalizacoes': ['personalizacoes', tabelaPersonalizacoes], 'csv-turma': ['turma-codigos', tabelaTurma] };
    const [nome, fn] = mapa[tipo];
    baixar(new Blob([csv(fn())], { type: 'text/csv;charset=utf-8' }), `mec3-2027-${nome}-${dia}.csv`);
  }

  /* --------------------------------------------------------------- início */
  (async () => {
    try {
      await api('sessao');
      $('#app').hidden = false;
      await carregar();
    } catch (e) {
      if (!(e instanceof SessaoExpirada)) mostrarLogin(e.message);
    }
  })();
})();
