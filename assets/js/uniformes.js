/* ==========================================================================
   MEC 3 — 2027 · Uniformes
   Catálogo (API), visualizador com zoom, avaliação, personalização com prévia
   desenhada sobre a peça, revisão e envio. O rascunho fica só neste aparelho
   até o envio; depois disso, as respostas ficam visíveis apenas no painel.
   ========================================================================== */
(() => {
  'use strict';

  const doc = document;
  const $ = (sel, ctx = doc) => ctx.querySelector(sel);
  const $$ = (sel, ctx = doc) => Array.from(ctx.querySelectorAll(sel));
  const CHAVE = 'mec3-uniformes-v1';
  const OPINIAO = { gostei: 'Gostei', parcial: 'Gostei parcialmente', nao: 'Não gostei' };
  const ICONE = { gostei: 'i-like', parcial: 'i-half', nao: 'i-no' };
  const NOME_OK = /^[\p{L}\p{M} .'-]*$/u;
  const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const estado = {
    catalogo: null,
    categoria: 'jaqueta',
    lista: [],
    aluno: null, // { codigo, nome }
    rascunho: {}, // modeloId -> { opiniao, gostou, naoGostou, personalizacao }
    enviado: null, // { enviadoEm, resumo }
  };

  function el(tag, cls, texto) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }
  function icone(id) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = doc.createElementNS(ns, 'use');
    use.setAttribute('href', `#${id}`);
    svg.appendChild(use);
    return svg;
  }
  const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });

  /* ------------------------------------------------------ rascunho local */
  const local = {
    ler() { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (e) { return null; } },
    salvar() {
      try { localStorage.setItem(CHAVE, JSON.stringify({ aluno: estado.aluno, rascunho: estado.rascunho })); } catch (e) { /* sem armazenamento */ }
    },
    limpar() { try { localStorage.removeItem(CHAVE); } catch (e) { /* sem armazenamento */ } },
  };

  /* --------------------------------------------------------------- aviso */
  let avisoEl = null;
  let avisoTimer = 0;
  function aviso(texto, ms = 3800) {
    if (!avisoEl) {
      avisoEl = el('div', 'u-toast');
      avisoEl.setAttribute('role', 'status');
      doc.body.appendChild(avisoEl);
    }
    avisoEl.textContent = texto;
    avisoEl.classList.add('is-on');
    clearTimeout(avisoTimer);
    if (ms) avisoTimer = setTimeout(() => avisoEl.classList.remove('is-on'), ms);
  }
  const esconderAviso = () => avisoEl && avisoEl.classList.remove('is-on');

  /* ----------------------------------------------------------------- API */
  async function api(caminho, { metodo = 'GET', corpo } = {}) {
    // No plano gratuito o servidor "dorme": avisamos se a primeira resposta demorar.
    const lento = setTimeout(() => aviso('Conectando ao servidor… na primeira visita isso pode levar até um minuto.', 0), 2500);
    try {
      const res = await fetch(`api/${caminho}`, {
        method: metodo,
        headers: corpo ? { 'content-type': 'application/json' } : {},
        body: corpo ? JSON.stringify(corpo) : undefined,
        credentials: 'same-origin',
      });
      const dados = await res.json().catch(() => ({}));
      if (!res.ok) {
        const erro = new Error(dados.erro || 'Não foi possível concluir agora. Tente de novo.');
        erro.status = res.status;
        erro.dados = dados;
        throw erro;
      }
      return dados;
    } catch (e) {
      if (!e.status) e.message = 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
      throw e;
    } finally {
      clearTimeout(lento);
      esconderAviso();
    }
  }

  /* ------------------------------------------------------------- catálogo */
  const grid = $('#grid');
  const vazio = $('#state');

  function atualizarStatus() {
    const s = $('#status');
    const aberta = estado.catalogo && estado.catalogo.votacaoAberta;
    s.classList.toggle('is-open', !!aberta);
    s.classList.toggle('is-closed', !aberta);
    $('#status-text').textContent = aberta ? 'Votação aberta' : 'Votação encerrada';
    const botao = $('#participar');
    if (estado.enviado) botao.textContent = 'Ver minha participação';
    else if (estado.aluno) botao.textContent = 'Revisar e enviar';
    else botao.textContent = aberta ? 'Participar da votação' : 'Votação encerrada';
    botao.disabled = !aberta && !estado.enviado;
    const me = $('#me');
    me.hidden = !estado.aluno;
    if (estado.aluno) me.textContent = `${estado.aluno.nome.split(' ')[0]} · sair`;
    atualizarBarra();
  }

  function atualizarBarra() {
    const n = Object.keys(estado.rascunho).filter((id) => estado.catalogo && estado.catalogo.modelos.some((m) => m.id === id)).length;
    const barra = $('#bar');
    barra.hidden = !estado.aluno || !!estado.enviado || !estado.catalogo || !estado.catalogo.votacaoAberta;
    $('#bar-n').textContent = n;
    $('#bar-label').textContent = n === 1 ? 'modelo avaliado' : 'modelos avaliados';
    $('#revisar').disabled = n === 0;
  }

  function cartao(m, i) {
    const b = el('button', 'u-card');
    b.type = 'button';
    b.dataset.i = i;
    b.setAttribute('aria-label', `${m.codigo ? `${m.codigo}, ` : ''}${m.nome}. Ver frente, costas e detalhes${estado.aluno ? ' e avaliar' : ''}.`);
    const media = el('span', 'u-card__media');
    [['is-front', m.frente], ['is-back', m.costas]].forEach(([cls, ref]) => {
      const img = el('img', cls);
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = ref.src;
      if (ref.w) { img.width = ref.w; img.height = ref.h; }
      media.appendChild(img);
    });
    media.appendChild(el('span', 'u-card__flip', estado.aluno ? 'Ver e avaliar' : 'Ver de perto'));
    const corpo = el('span', 'u-card__body');
    if (m.codigo) corpo.appendChild(el('span', 'u-code', m.codigo));
    corpo.appendChild(el('span', 'u-card__name', m.nome));
    const a = estado.rascunho[m.id];
    if (a && a.opiniao) {
      const selos = el('span', 'u-card__badges');
      const badge = el('span', 'u-card__badge');
      badge.append(icone(ICONE[a.opiniao]), doc.createTextNode(OPINIAO[a.opiniao]));
      selos.appendChild(badge);
      if (a.quero) {
        const quero = el('span', 'u-card__badge is-quero');
        quero.append(icone('i-check'), doc.createTextNode('Quero'));
        selos.appendChild(quero);
      }
      corpo.appendChild(selos);
    }
    b.append(media, corpo);
    return b;
  }

  function renderGrade() {
    estado.lista = estado.catalogo.modelos.filter((m) => m.categoria === estado.categoria);
    grid.textContent = '';
    grid.setAttribute('aria-busy', 'false');
    grid.setAttribute('aria-labelledby', `tab-${estado.categoria}`);
    $$('.u-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.cat === estado.categoria)));
    $$('[data-n]').forEach((n) => { n.textContent = estado.catalogo.modelos.filter((m) => m.categoria === n.dataset.n).length; });
    if (!estado.lista.length) {
      vazio.hidden = false;
      vazio.innerHTML = '<h3>Nenhum modelo nesta categoria ainda</h3><p>Os modelos aparecem aqui assim que a comissão publicar.</p>';
      return;
    }
    vazio.hidden = true;
    const frag = doc.createDocumentFragment();
    estado.lista.forEach((m, i) => frag.appendChild(cartao(m, i)));
    grid.appendChild(frag);
  }

  function erroCatalogo(msg) {
    grid.textContent = '';
    grid.setAttribute('aria-busy', 'false');
    vazio.hidden = false;
    vazio.innerHTML = '<h3>Não foi possível carregar os modelos</h3><p></p><button class="u-btn u-btn--gold" type="button">Tentar de novo</button>';
    $('p', vazio).textContent = msg;
    $('button', vazio).addEventListener('click', carregarCatalogo);
  }

  async function carregarCatalogo() {
    vazio.hidden = true;
    grid.setAttribute('aria-busy', 'true');
    try {
      estado.catalogo = await api('catalogo');
      if (!estado.catalogo.modelos.some((m) => m.categoria === estado.categoria)) {
        const outra = estado.catalogo.modelos[0];
        if (outra) estado.categoria = outra.categoria;
      }
      renderGrade();
      montarSimbolos();
      atualizarStatus();
    } catch (e) {
      $('#status-text').textContent = 'Indisponível';
      erroCatalogo(e.message);
    }
  }

  $$('.u-tab').forEach((t) => t.addEventListener('click', () => {
    estado.categoria = t.dataset.cat;
    renderGrade();
  }));
  grid.addEventListener('click', (e) => {
    const c = e.target.closest('.u-card');
    if (c && c.dataset.i !== undefined) abrirModelo(Number(c.dataset.i));
  });

  /* ------------------------------------------------------- prévia (canvas) */
  const Previa = (() => {
    const cache = new Map();
    const carregar = (src) => {
      if (!cache.has(src)) {
        cache.set(src, new Promise((ok, falha) => {
          const im = new Image();
          im.decoding = 'async';
          im.onload = () => ok(im);
          im.onerror = falha;
          im.src = src;
        }));
      }
      return cache.get(src);
    };

    // Apaga o texto/símbolo de exemplo da peça: preenche a área interpolando o tecido de cima e de baixo.
    function apagar(ctx, x, y, w, h) {
      const W = ctx.canvas.width;
      const H = ctx.canvas.height;
      const faixa = 3;
      x = Math.max(0, Math.round(x));
      y = Math.max(faixa, Math.round(y));
      w = Math.min(W - x, Math.round(w));
      h = Math.min(H - y - faixa, Math.round(h));
      if (w < 2 || h < 2) return;
      const media = (dados) => {
        const soma = new Float32Array(w * 3);
        for (let r = 0; r < faixa; r += 1) for (let i = 0; i < w; i += 1) for (let c = 0; c < 3; c += 1) soma[i * 3 + c] += dados[(r * w + i) * 4 + c] / faixa;
        const suave = new Float32Array(w * 3);
        const R = 6;
        for (let i = 0; i < w; i += 1) {
          for (let c = 0; c < 3; c += 1) {
            let s = 0;
            let n = 0;
            for (let k = -R; k <= R; k += 1) {
              const j = i + k;
              if (j >= 0 && j < w) { s += soma[j * 3 + c]; n += 1; }
            }
            suave[i * 3 + c] = s / n;
          }
        }
        return suave;
      };
      const cima = media(ctx.getImageData(x, y - faixa, w, faixa).data);
      const baixo = media(ctx.getImageData(x, y + h, w, faixa).data);
      const out = ctx.createImageData(w, h);
      for (let j = 0; j < h; j += 1) {
        const t = (j + 0.5) / h;
        for (let i = 0; i < w; i += 1) {
          const o = (j * w + i) * 4;
          const ruido = (Math.random() - 0.5) * 3;
          for (let c = 0; c < 3; c += 1) out.data[o + c] = cima[i * 3 + c] * (1 - t) + baixo[i * 3 + c] * t + ruido;
          out.data[o + 3] = 255;
        }
      }
      ctx.putImageData(out, x, y);
    }

    const rgb = (hex) => {
      const v = /^#([0-9a-f]{6})$/i.exec(hex || '') ? parseInt(hex.slice(1), 16) : 0x5c1a2b;
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    };

    // Desfoque de caixa separável (raio r) de um mapa w×h, para o relevo.
    function borrar(src, w, h, r) {
      const tmp = new Float32Array(w * h);
      const out = new Float32Array(w * h);
      const n = 2 * r + 1;
      for (let y = 0; y < h; y += 1) {
        let s = 0;
        for (let k = -r; k <= r; k += 1) s += src[y * w + Math.min(w - 1, Math.max(0, k))];
        for (let x = 0; x < w; x += 1) {
          tmp[y * w + x] = s / n;
          s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
        }
      }
      for (let x = 0; x < w; x += 1) {
        let s = 0;
        for (let k = -r; k <= r; k += 1) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
        for (let y = 0; y < h; y += 1) {
          out[y * w + x] = s / n;
          s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
        }
      }
      return out;
    }

    // Aplica uma máscara (canvas com transparência) na peça como estampa bordada:
    // a cor escolhida acompanha as dobras do tecido, com luz de cima à esquerda e uma sombra curta.
    function estampar(ctx, masc, x, y, cor, px) {
      const w = masc.width;
      const h = masc.height;
      x = Math.round(x);
      y = Math.round(y);
      const a = masc.getContext('2d').getImageData(0, 0, w, h).data;
      const fundo = ctx.getImageData(x, y, w, h).data;
      const n = w * h;
      const alfa = new Float32Array(n);
      let soma = 0;
      let conta = 0;
      for (let i = 0; i < n; i += 1) {
        alfa[i] = Math.max(0, (a[i * 4 + 3] / 255 - 0.06) / 0.94); // ignora a névoa quase transparente do PNG
        if (fundo[i * 4 + 3]) { soma += 0.299 * fundo[i * 4] + 0.587 * fundo[i * 4 + 1] + 0.114 * fundo[i * 4 + 2]; conta += 1; }
      }
      const media = conta ? soma / conta : 128;
      const escuro = media < 70;
      const relevo = borrar(alfa, w, h, Math.max(1, Math.round(px * 1.2)));
      const forca = escuro ? 0.5 : 0.42;
      const [r0, g0, b0] = rgb(cor);
      const tinta = doc.createElement('canvas');
      tinta.width = w;
      tinta.height = h;
      const t = tinta.getContext('2d');
      const out = t.createImageData(w, h);
      for (let yy = 1; yy < h - 1; yy += 1) {
        for (let xx = 1; xx < w - 1; xx += 1) {
          const i = yy * w + xx;
          if (alfa[i] <= 0) continue;
          const l = 0.299 * fundo[i * 4] + 0.587 * fundo[i * 4 + 1] + 0.114 * fundo[i * 4 + 2];
          let dobra = Math.min(1.15, Math.max(0.82, l / media));
          if (escuro) dobra = Math.sqrt(dobra);
          const luz = (relevo[i + 1] - relevo[i - 1] + relevo[i + w] - relevo[i - w]) * 0.7071 * px;
          const f = dobra * (1 + forca * Math.max(-1, Math.min(1, luz)));
          out.data[i * 4] = r0 * f;
          out.data[i * 4 + 1] = g0 * f;
          out.data[i * 4 + 2] = b0 * f;
          out.data[i * 4 + 3] = alfa[i] * 255;
        }
      }
      t.putImageData(out, 0, 0);
      ctx.save();
      ctx.shadowColor = escuro ? 'rgba(0, 0, 0, 0.55)' : 'rgba(0, 0, 0, 0.24)';
      ctx.shadowOffsetX = 0.6 * px;
      ctx.shadowOffsetY = 1 * px;
      ctx.shadowBlur = 1.4 * px;
      ctx.drawImage(tinta, x, y);
      ctx.restore();
    }

    async function desenhar(canvas, modelo, vista, p) {
      const cfg = modelo.preview || {};
      const foto = await carregar(vista === 'frente' ? modelo.frente.src : modelo.costas.src);
      const W = foto.naturalWidth;
      const H = foto.naturalHeight;
      const tela = doc.createElement('canvas');
      tela.width = W;
      tela.height = H;
      const ctx = tela.getContext('2d', { willReadFrequently: true });
      // Se houver a mesma foto sem o exemplo, desenha sobre ela; senão, apaga a área do exemplo.
      const usar = vista === 'frente' ? cfg.simbolo : cfg.nome;
      let limpa = null;
      if (usar && usar.base && usar.base.src) {
        try { limpa = await carregar(usar.base.src); } catch (e) { limpa = null; }
      }
      ctx.drawImage(limpa || foto, 0, 0, W, H);
      const px = Math.max(1, W / 640);

      if (vista === 'costas' && p.nome && cfg.nome) {
        const c = cfg.nome;
        if (!limpa) {
          const folga = H * 0.006;
          apagar(ctx, c.x * W - folga, c.y * H - folga, c.w * W + folga * 2, c.h * H + folga * 2);
        }
        try { await doc.fonts.load('700 40px Cinzel'); } catch (e) { /* usa a fonte reserva */ }
        const texto = p.nome.toLocaleUpperCase('pt-BR');
        const medir = doc.createElement('canvas').getContext('2d');
        let tamanho = c.h * H * 1.42;
        medir.font = `700 ${tamanho}px Cinzel, Georgia, serif`;
        const max = c.w * W * 1.12;
        const largura = medir.measureText(texto).width;
        if (largura > max) {
          tamanho *= max / largura;
          medir.font = `700 ${tamanho}px Cinzel, Georgia, serif`;
        }
        const m = medir.measureText(texto);
        const margem = Math.ceil(4 * px);
        const sobe = Math.ceil(m.actualBoundingBoxAscent || tamanho * 0.8);
        const desce = Math.ceil(m.actualBoundingBoxDescent || tamanho * 0.1);
        const masc = doc.createElement('canvas');
        masc.width = Math.ceil(m.width + margem * 2);
        masc.height = sobe + desce + margem * 2;
        const o = masc.getContext('2d');
        o.font = medir.font;
        o.textAlign = 'center';
        o.textBaseline = 'alphabetic';
        o.fillStyle = '#000';
        o.fillText(texto, masc.width / 2, margem + sobe);
        const cx = (c.x + c.w / 2) * W;
        const linha = (c.y + c.h) * H;
        estampar(ctx, masc, cx - masc.width / 2, linha - margem - sobe, c.cor || '#5c1a2b', px);
      }

      if (vista === 'frente' && p.simboloId && cfg.simbolo) {
        const s = estado.catalogo.simbolos.find((x) => x.id === p.simboloId);
        if (s && s.imagem) {
          const c = cfg.simbolo;
          if (!limpa) {
            const folga = W * 0.012;
            apagar(ctx, c.x * W - folga, c.y * H - folga, c.w * W + folga * 2, c.h * H + folga * 2);
          }
          const sim = await carregar(s.imagem.src);
          const lado = Math.round(Math.max(c.w * W, c.h * H) * 1.08);
          const off = doc.createElement('canvas');
          off.width = lado + 4;
          off.height = lado + 4;
          const o = off.getContext('2d');
          const k = Math.min(lado / sim.naturalWidth, lado / sim.naturalHeight);
          o.drawImage(sim, 2 + (lado - sim.naturalWidth * k) / 2, 2 + (lado - sim.naturalHeight * k) / 2, sim.naturalWidth * k, sim.naturalHeight * k);
          estampar(ctx, off, (c.x + c.w / 2) * W - off.width / 2, (c.y + c.h / 2) * H - off.height / 2, c.cor || '#5c1a2b', px);
        }
      }
      canvas.width = W;
      canvas.height = H;
      canvas.getContext('2d').drawImage(tela, 0, 0);
    }
    return { desenhar, carregar };
  })();

  /* ------------------------------------------------------------------ zoom */
  const Zoom = (() => {
    const palco = $('#stage');
    const alvo = $('#zoom');
    const rotulo = $('#z-val');
    const MAX = 4;
    let s = 1;
    let x = 0;
    let y = 0;
    const toques = new Map();
    let pinca = null;
    let arrasto = null;

    const limitar = () => {
      const mx = ((s - 1) * alvo.offsetWidth) / 2;
      const my = ((s - 1) * alvo.offsetHeight) / 2;
      x = Math.min(mx, Math.max(-mx, x));
      y = Math.min(my, Math.max(-my, y));
    };
    function aplicar(animar) {
      limitar();
      alvo.classList.toggle('is-animated', !!animar && !reduzido);
      alvo.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`;
      rotulo.textContent = `${Math.round(s * 100)}%`;
      $('#z-out').disabled = s <= 1.001;
      $('#z-in').disabled = s >= MAX - 0.001;
    }
    function relativo(cx, cy) {
      const r = palco.getBoundingClientRect();
      return [cx - (r.left + r.width / 2), cy - (r.top + r.height / 2)];
    }
    function zoomEm(novo, px, py, animar) {
      novo = Math.min(MAX, Math.max(1, novo));
      const k = novo / s;
      x = px - (px - x) * k;
      y = py - (py - y) * k;
      s = novo;
      aplicar(animar);
      $('#v-hint').style.opacity = '0';
    }
    const resetar = () => { s = 1; x = 0; y = 0; aplicar(true); };

    palco.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [px, py] = relativo(e.clientX, e.clientY);
      zoomEm(s * Math.exp(-e.deltaY * 0.0018), px, py, false);
    }, { passive: false });
    palco.addEventListener('dblclick', (e) => {
      const [px, py] = relativo(e.clientX, e.clientY);
      zoomEm(s > 1.2 ? 1 : 2.5, px, py, true);
    });
    palco.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      palco.setPointerCapture(e.pointerId);
      toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (toques.size === 2) {
        const [a, b] = [...toques.values()];
        pinca = { d: Math.hypot(a.x - b.x, a.y - b.y), s };
        arrasto = null;
      } else {
        arrasto = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: performance.now() };
      }
    });
    palco.addEventListener('pointermove', (e) => {
      if (!toques.has(e.pointerId)) return;
      toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (toques.size === 2 && pinca) {
        const [a, b] = [...toques.values()];
        const [px, py] = relativo((a.x + b.x) / 2, (a.y + b.y) / 2);
        zoomEm(pinca.s * (Math.hypot(a.x - b.x, a.y - b.y) / pinca.d), px, py, false);
      } else if (arrasto && s > 1) {
        x += e.clientX - arrasto.x;
        y += e.clientY - arrasto.y;
        arrasto.x = e.clientX;
        arrasto.y = e.clientY;
        aplicar(false);
      } else if (arrasto) {
        arrasto.x = e.clientX;
        arrasto.y = e.clientY;
      }
    });
    const soltar = (e) => {
      if (!toques.has(e.pointerId)) return;
      toques.delete(e.pointerId);
      if (toques.size < 2) pinca = null;
      // Sem zoom, arrastar para o lado troca de modelo (celular).
      if (arrasto && s <= 1.01 && toques.size === 0 && e.type === 'pointerup') {
        const dx = arrasto.x - arrasto.x0;
        const dy = arrasto.y - arrasto.y0;
        if (Math.abs(dx) > 70 && Math.abs(dy) < 60) navegar(dx < 0 ? 1 : -1);
      }
      if (toques.size === 0) arrasto = null;
    };
    palco.addEventListener('pointerup', soltar);
    palco.addEventListener('pointercancel', soltar);
    $('#z-in').addEventListener('click', () => zoomEm(s * 1.5, 0, 0, true));
    $('#z-out').addEventListener('click', () => zoomEm(s / 1.5, 0, 0, true));
    $('#z-fit').addEventListener('click', resetar);
    return { resetar, mais: () => zoomEm(s * 1.5, 0, 0, true), menos: () => zoomEm(s / 1.5, 0, 0, true) };
  })();

  /* --------------------------------------------------------- visualizador */
  const viewer = $('#viewer');
  const img = $('#v-img');
  const canvas = $('#v-canvas');
  const form = $('#form');
  const V = { i: 0, vista: 'frente', seq: 0 };
  const modeloAtual = () => estado.lista[V.i];

  function vistasDe(m) {
    return [
      { id: 'frente', rotulo: 'Frente', ref: m.frente },
      { id: 'costas', rotulo: 'Costas', ref: m.costas },
      ...(m.detalhes || []).map((d, k) => ({ id: `d${k}`, rotulo: d.legenda || `Detalhe ${k + 1}`, ref: d })),
    ];
  }

  function personalizacaoAtiva(m) {
    const a = estado.rascunho[m.id];
    if (!a || a.opiniao === 'nao' || !a.personalizacao) return null;
    const p = a.personalizacao;
    const cfg = m.preview || {};
    const temNome = p.nome && cfg.nome;
    const temSimbolo = p.simboloId && cfg.simbolo;
    return temNome || temSimbolo ? p : null;
  }

  async function desenharPalco() {
    const m = modeloAtual();
    if (!m) return;
    const vista = vistasDe(m).find((v) => v.id === V.vista) || vistasDe(m)[0];
    const p = personalizacaoAtiva(m);
    $('#v-preview-wrap').hidden = !p;
    const usar = p && $('#v-preview').checked
      && ((vista.id === 'frente' && p.simboloId && m.preview.simbolo) || (vista.id === 'costas' && p.nome && m.preview.nome));
    const seq = (V.seq += 1);
    if (usar) {
      try {
        await Previa.desenhar(canvas, m, vista.id, p);
        if (seq !== V.seq) return;
        canvas.setAttribute('aria-label', `${m.nome}, ${vista.rotulo.toLowerCase()}, com a sua personalização`);
        canvas.hidden = false;
        img.hidden = true;
        return;
      } catch (e) { /* se a prévia falhar, mostra a foto original */ }
    }
    if (seq !== V.seq) return;
    img.src = vista.ref.src;
    img.alt = `${m.nome}, ${vista.rotulo.toLowerCase()}`;
    img.hidden = false;
    canvas.hidden = true;
  }

  function mostrarVista(id) {
    V.vista = id;
    $$('.u-view', $('#v-views')).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vista === id)));
    Zoom.resetar();
    desenharPalco();
  }

  function montarVistas(m) {
    const caixa = $('#v-views');
    caixa.textContent = '';
    vistasDe(m).forEach((v) => {
      const b = el('button', 'u-view');
      b.type = 'button';
      b.dataset.vista = v.id;
      b.setAttribute('aria-pressed', 'false');
      const mini = el('img');
      mini.src = v.ref.src;
      mini.alt = '';
      mini.loading = 'lazy';
      b.append(mini, doc.createTextNode(v.rotulo));
      b.addEventListener('click', () => mostrarVista(v.id));
      caixa.appendChild(b);
    });
  }

  function abrirModelo(i) {
    V.i = (i + estado.lista.length) % estado.lista.length;
    const m = modeloAtual();
    $('#v-code').textContent = m.codigo || '';
    $('#v-title').textContent = m.nome;
    $('#v-pos').textContent = `${V.i + 1} de ${estado.lista.length} ${estado.categoria === 'jaqueta' ? 'jaquetas' : 'camisetas'}`;
    $('#v-prev').disabled = $('#v-next').disabled = estado.lista.length < 2;
    montarVistas(m);
    preencherFormulario(m);
    if (!viewer.open) viewer.showModal();
    mostrarVista('frente');
    vistasDe(m).forEach((v) => Previa.carregar(v.ref.src).catch(() => {}));
    // Quem está personalizando este modelo já recebe as fotos sem o exemplo usadas na prévia.
    if (personalizacaoAtiva(m)) {
      [m.preview && m.preview.simbolo, m.preview && m.preview.nome].forEach((c) => { if (c && c.base) Previa.carregar(c.base.src).catch(() => {}); });
    }
  }
  function navegar(d) {
    if (estado.lista.length > 1) abrirModelo(V.i + d);
  }
  $('#v-prev').addEventListener('click', () => navegar(-1));
  $('#v-next').addEventListener('click', () => navegar(1));
  $('#v-close').addEventListener('click', () => viewer.close());
  $('#v-preview').addEventListener('change', desenharPalco);
  viewer.addEventListener('close', () => renderGrade());
  viewer.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'ArrowRight') navegar(1);
    else if (e.key === 'ArrowLeft') navegar(-1);
    else if (e.key === '+' || e.key === '=') Zoom.mais();
    else if (e.key === '-') Zoom.menos();
    else if (e.key === '0') Zoom.resetar();
  });

  /* ----------------------------------------------------------- formulário */
  function montarSimbolos() {
    const caixa = $('#symbols-grid');
    caixa.textContent = '';
    const opcao = (valor, nome, src) => {
      const l = el('label', 'u-sym');
      const r = el('input');
      r.type = 'radio';
      r.name = 'simboloId';
      r.value = valor;
      const s = el('span');
      const i = el('i', src ? '' : 'is-none');
      i.setAttribute('aria-hidden', 'true');
      if (src) i.style.setProperty('--sym', `url("${new URL(src, doc.baseURI).href}")`);
      s.append(i, doc.createTextNode(nome));
      l.append(r, s);
      return l;
    };
    caixa.appendChild(opcao('', 'Nenhum', null));
    estado.catalogo.simbolos.forEach((s) => caixa.appendChild(opcao(s.id, s.nome, s.imagem && s.imagem.src)));
    // Grade equilibrada: com 9 opções fica 3×3 em vez de sobrar uma sozinha na última linha.
    const n = estado.catalogo.simbolos.length + 1;
    caixa.style.setProperty('--cols', String(n % 4 !== 0 && n % 3 === 0 ? 3 : 4));
  }

  function preencherFormulario(m) {
    const participando = Boolean(estado.aluno) && !estado.enviado && estado.catalogo.votacaoAberta;
    form.hidden = !participando;
    const cta = $('#eval-cta');
    cta.hidden = participando;
    if (estado.enviado) cta.textContent = 'Você já enviou suas respostas. Obrigado por participar!';
    else if (!estado.catalogo.votacaoAberta) cta.textContent = 'A votação está encerrada.';
    else cta.innerHTML = 'Para avaliar, toque em <strong>Participar da votação</strong> e digite seu código.';
    form.reset();
    const a = estado.rascunho[m.id] || {};
    if (a.opiniao) form.elements.opiniao.value = a.opiniao;
    form.elements.quero.checked = Boolean(a.quero);
    form.elements.gostou.value = a.gostou || '';
    form.elements.naoGostou.value = a.naoGostou || '';
    const p = a.personalizacao || {};
    form.elements.nome.value = p.nome || '';
    form.elements.observacoes.value = p.observacoes || '';
    const sim = form.querySelector(`input[name="simboloId"][value="${CSS.escape(p.simboloId || '')}"]`);
    if (sim) sim.checked = true;
    $('#custom').hidden = !(a.opiniao === 'gostei' || a.opiniao === 'parcial');
    $('#limpar').hidden = !a.opiniao;
    $('#saved').textContent = a.opiniao ? 'Avaliação salva neste aparelho' : '';
    $('#saved').classList.toggle('is-ok', !!a.opiniao);
  }

  let salvarTimer = 0;
  function coletar() {
    const m = modeloAtual();
    const f = form.elements;
    const opiniao = f.opiniao.value;
    $('#custom').hidden = !(opiniao === 'gostei' || opiniao === 'parcial');
    const nome = f.nome.value.replace(/\s+/g, ' ').trimStart();
    const nomeOk = NOME_OK.test(nome);
    f.nome.setCustomValidity(nomeOk ? '' : 'Use só letras, espaços, ponto, hífen e apóstrofo.');
    if (!opiniao) {
      $('#saved').textContent = 'Escolha uma opinião para salvar.';
      $('#saved').classList.remove('is-ok');
      return;
    }
    estado.rascunho[m.id] = {
      opiniao,
      quero: f.quero.checked,
      gostou: f.gostou.value.trim(),
      naoGostou: f.naoGostou.value.trim(),
      personalizacao: opiniao === 'nao' ? null : {
        nome: nomeOk ? nome.trim() : '',
        simboloId: (form.querySelector('input[name="simboloId"]:checked') || {}).value || '',
        observacoes: f.observacoes.value.trim(),
      },
    };
    local.salvar();
    $('#limpar').hidden = false;
    $('#saved').textContent = nomeOk ? 'Avaliação salva neste aparelho' : 'Use só letras no nome do uniforme.';
    $('#saved').classList.toggle('is-ok', nomeOk);
    atualizarBarra();
  }

  form.addEventListener('input', (e) => {
    coletar();
    // A prévia acompanha o que está sendo personalizado.
    if (e.target.name === 'nome' && V.vista !== 'costas' && e.target.value) mostrarVista('costas');
    else if (e.target.name === 'simboloId' && V.vista !== 'frente' && e.target.value) mostrarVista('frente');
    else {
      clearTimeout(salvarTimer);
      salvarTimer = setTimeout(desenharPalco, 120);
    }
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  $('#limpar').addEventListener('click', () => {
    delete estado.rascunho[modeloAtual().id];
    local.salvar();
    preencherFormulario(modeloAtual());
    atualizarBarra();
    desenharPalco();
  });

  /* ------------------------------------------------------- participação */
  const login = $('#login');
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  function formatarCodigo(v) {
    const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
  }
  $('#login-code').addEventListener('input', (e) => { e.target.value = formatarCodigo(e.target.value); });

  $('#participar').addEventListener('click', () => {
    if (estado.enviado) { mostrarConfirmacao(); return; }
    if (estado.aluno) { abrirRevisao(); return; }
    $('#login-error').hidden = true;
    login.showModal();
    $('#login-code').focus();
  });

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const codigo = $('#login-code').value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const erro = $('#login-error');
    if (codigo.length !== 8) {
      erro.textContent = 'O código tem 8 caracteres (ex.: ABCD-2345).';
      erro.hidden = false;
      return;
    }
    const botao = $('#login-go');
    botao.disabled = true;
    try {
      const r = await api('participacao', { metodo: 'POST', corpo: { codigo } });
      login.close();
      if (r.jaParticipou) {
        estado.enviado = { enviadoEm: r.enviadoEm, resumo: r.resumo, nome: r.aluno.nome };
        estado.aluno = null;
        local.limpar();
        atualizarStatus();
        renderGrade();
        mostrarConfirmacao(true);
        return;
      }
      estado.aluno = { codigo, nome: r.aluno.nome };
      local.salvar();
      atualizarStatus();
      renderGrade();
      aviso(`Olá, ${r.aluno.nome.split(' ')[0]}! Abra um modelo para avaliar.`);
    } catch (err) {
      erro.textContent = err.message;
      erro.hidden = false;
    } finally {
      botao.disabled = false;
    }
  });

  $('#me').addEventListener('click', () => {
    if (!window.confirm('Sair? O rascunho não enviado será apagado deste aparelho.')) return;
    estado.aluno = null;
    estado.rascunho = {};
    local.limpar();
    atualizarStatus();
    renderGrade();
  });

  /* --------------------------------------------------------- revisão/envio */
  const revisao = $('#review');

  function itemResumo(m, a, comEditar) {
    const li = el('li');
    if (m) {
      const mini = el('img');
      mini.src = m.frente.src;
      mini.alt = '';
      li.appendChild(mini);
    }
    const info = el('div');
    info.appendChild(el('p', 'u-review__name', m ? `${m.codigo ? `${m.codigo} · ` : ''}${m.nome}` : a.modelo));
    info.appendChild(el('span', `u-review__op${a.opiniao === 'nao' ? ' is-nao' : ''}`, OPINIAO[a.opiniao]));
    if (a.quero) info.appendChild(el('span', 'u-review__op is-quero', 'Quero este modelo'));
    const linhas = [];
    if (a.gostou) linhas.push(['Gostou', a.gostou]);
    if (a.naoGostou) linhas.push(['Não gostou', a.naoGostou]);
    const p = a.personalizacao;
    if (p && (p.nome || p.simboloId || p.simbolo || p.observacoes)) {
      const simbolo = p.simbolo || (estado.catalogo.simbolos.find((s) => s.id === p.simboloId) || {}).nome;
      const partes = [p.nome && `nome “${p.nome}”`, simbolo && `símbolo ${simbolo}`, p.observacoes && `obs.: ${p.observacoes}`].filter(Boolean);
      linhas.push(['Personalização', partes.join(' · ')]);
    }
    linhas.forEach(([rotulo, valor]) => {
      const t = el('p', 'u-review__txt');
      t.append(el('b', '', `${rotulo}: `), doc.createTextNode(valor));
      info.appendChild(t);
    });
    li.appendChild(info);
    if (comEditar && m) {
      const ed = el('button', 'u-btn u-btn--ghost', 'Editar');
      ed.type = 'button';
      ed.addEventListener('click', () => {
        revisao.close();
        estado.categoria = m.categoria;
        renderGrade();
        abrirModelo(estado.lista.findIndex((x) => x.id === m.id));
      });
      li.appendChild(ed);
    }
    return li;
  }

  function avaliacoesParaEnvio() {
    return estado.catalogo.modelos
      .filter((m) => estado.rascunho[m.id] && estado.rascunho[m.id].opiniao)
      .map((m) => ({ modeloId: m.id, ...estado.rascunho[m.id] }));
  }

  function abrirRevisao() {
    const lista = $('#review-list');
    lista.textContent = '';
    const itens = avaliacoesParaEnvio();
    const querQtd = itens.filter((a) => a.quero).length;
    const quer = querQtd ? ` Você quer ${querQtd === 1 ? '1 modelo' : `${querQtd} modelos`}.` : '';
    $('#review-who').textContent = `${estado.aluno.nome} · ${itens.length} ${itens.length === 1 ? 'modelo avaliado' : 'modelos avaliados'}.${quer} Você pode enviar sem avaliar todos.`;
    itens.forEach((a) => lista.appendChild(itemResumo(estado.catalogo.modelos.find((m) => m.id === a.modeloId), a, true)));
    $('#review-error').hidden = true;
    $('#enviar').disabled = itens.length === 0;
    revisao.showModal();
  }
  $('#revisar').addEventListener('click', abrirRevisao);

  $('#enviar').addEventListener('click', async () => {
    const botao = $('#enviar');
    const erro = $('#review-error');
    botao.disabled = true;
    botao.textContent = 'Enviando…';
    try {
      const r = await api('respostas', { metodo: 'POST', corpo: { codigo: estado.aluno.codigo, avaliacoes: avaliacoesParaEnvio() } });
      estado.enviado = { enviadoEm: r.enviadoEm, resumo: r.resumo, nome: estado.aluno.nome };
      estado.aluno = null;
      estado.rascunho = {};
      local.limpar();
      revisao.close();
      atualizarStatus();
      renderGrade();
      mostrarConfirmacao();
    } catch (e) {
      if (e.status === 409) {
        estado.enviado = { enviadoEm: e.dados.enviadoEm, resumo: null, nome: estado.aluno.nome };
        estado.aluno = null;
        local.limpar();
        revisao.close();
        atualizarStatus();
        mostrarConfirmacao(true);
        return;
      }
      erro.textContent = e.message;
      erro.hidden = false;
    } finally {
      botao.disabled = false;
      botao.textContent = 'Enviar respostas';
    }
  });

  function mostrarConfirmacao(anterior) {
    const d = $('#done');
    const e = estado.enviado;
    $('#done-title').textContent = anterior ? 'Você já participou' : 'Participação confirmada';
    $('#done-text').textContent = `${e.nome ? `${e.nome.split(' ')[0]}, suas` : 'Suas'} respostas foram registradas${e.enviadoEm ? ` em ${dataHora(e.enviadoEm)}` : ''}.`;
    const lista = $('#done-list');
    lista.textContent = '';
    (e.resumo || []).forEach((a) => lista.appendChild(itemResumo(null, a, false)));
    d.showModal();
  }

  /* ----------------------------------------------------------------- início */
  async function iniciar() {
    const salvo = local.ler();
    if (salvo && salvo.aluno && salvo.aluno.codigo) {
      estado.aluno = salvo.aluno;
      estado.rascunho = salvo.rascunho || {};
    }
    await carregarCatalogo();
    if (!estado.aluno) return;
    // Confere se o código ainda vale e se as respostas já foram enviadas de outro aparelho.
    try {
      const r = await api('participacao', { metodo: 'POST', corpo: { codigo: estado.aluno.codigo } });
      if (r.jaParticipou) {
        estado.enviado = { enviadoEm: r.enviadoEm, resumo: r.resumo, nome: r.aluno.nome };
        estado.aluno = null;
        local.limpar();
      } else {
        estado.aluno.nome = r.aluno.nome;
      }
    } catch (e) {
      if (e.status === 404) {
        estado.aluno = null;
        estado.rascunho = {};
        local.limpar();
        aviso('Seu código mudou. Peça o novo código à comissão.');
      }
    }
    atualizarStatus();
    if (estado.catalogo) renderGrade();
  }

  iniciar();
})();
