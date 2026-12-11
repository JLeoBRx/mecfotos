# MEC 3 — 2027

> Os melhores anos das nossas vidas.

Dois sites separados, no mesmo repositório:

| Site | Onde | Conteúdo |
| ---- | ---- | -------- |
| **Galeria** | Netlify — <https://lembrancasmecatronicas.netlify.app> | introdução cinematográfica, álbuns por tema, busca, filtros, lightbox, vídeos, trilha e final (`index.html`) |
| **Uniformes** | Render — <https://mec3-2027.onrender.com> | votação dos modelos de camisetas e jaquetas (`uniformes.html`) |
| **Painel (adm)** | Render — <https://mec3-2027-adm.onrender.com> | painel privado da comissão, com login por usuário e senha (`admin.html`) |

Na votação, cada aluno vê os modelos de frente e costas com zoom, avalia, marca “Quero este modelo” em quantos modelos quiser, personaliza (nome e símbolo) e envia uma única vez com o seu código individual. O painel tem estatísticas, comentários, comparação, personalizações, cadastro de modelos e símbolos, turma/códigos e exportação CSV/Excel.

`node tools/dist.mjs galeria | uniformes | admin` monta em `dist/` só os arquivos de cada site. A galeria e a votação ligam uma para a outra pelo menu.

O front-end é HTML, CSS e JavaScript puro. A API (`server/`) é Node sem framework e grava em PostgreSQL. A versão original do Netlify está guardada em `legado/netlify-original/`.

## Como adicionar as mídias

1. Coloque os arquivos nas pastas:

   | Pasta            | O que vai nela                                   | Formatos                         |
   | ---------------- | ------------------------------------------------ | -------------------------------- |
   | `media/fotos/`   | fotografias (pode usar subpastas)                | jpg, jpeg, png, webp, avif, gif  |
   | `media/videos/`  | vídeos                                           | mp4, webm, mov, m4v              |
   | `media/musicas/` | trilhas do player                                | mp3, m4a, aac, ogg, opus, wav    |

2. Gere o manifesto (requer [Node.js](https://nodejs.org) 20+):

   ```bash
   npm install        # opcional, mas recomendado: instala o "sharp" para otimizar as fotos
   npm run build      # lê as pastas e atualiza media/manifest.js
   ```

3. Faça commit de `media/` inteira (incluindo `media/manifest.js` e `media/_gerado/`).

O site só mostra o que estiver no manifesto. Por isso, **rode `npm run build` sempre que adicionar, trocar ou remover mídias**. Os números da seção "Em números" (fotografias, vídeos) são contados a partir desses arquivos reais.

### O que o build faz

- **Fotos:** lê as dimensões e a rotação EXIF. Com `sharp` instalado, também gera versões WebP leves de 640, 1280 e 1920 px em `media/_gerado/fotos/` e a cor média de cada foto (usada enquanto a imagem carrega). Sem `sharp`, o site usa os arquivos originais.
- **Vídeos:** com `ffmpeg` instalado, gera a capa e lê duração e proporção. Com `sharp`, a capa é o quadro mais nítido e bem exposto entre cinco momentos do vídeo. Uma imagem com o mesmo nome do vídeo (`formatura.mp4` + `formatura.jpg`) é usada como capa no lugar da gerada.
- **Vídeos de celular (.mov / HEVC):** nem todo navegador toca. Rode `npm run build:videos` para converter para MP4 H.264 leve, com no máximo 1920 px e reprodução que começa antes do download terminar.
- **Músicas:** o título vem das tags do arquivo (com `ffmpeg`) ou do nome do arquivo (`01 - Nossa música.mp3` → "Nossa música"). Nomes genéricos viram só o número (`musica-de-fundo01.mp3` → "Trilha 01").
- **Efeito do projetor:** um áudio em `media/musicas/` cujo nome começa com `projetor` não entra na playlist. Ele toca uma vez, quando a cortina da introdução se abre, e a trilha entra logo depois.
- **Álbuns:** `media/categorias.json` define os álbuns da galeria (nome e capa) e o álbum de cada foto. Uma foto pode estar em mais de um álbum.
- **Avisos:** formatos que não abrem no navegador (HEIC, por exemplo) e referências inválidas no `config.json` aparecem no final da execução.

Arquivos gerados para mídias que não existem mais são removidos automaticamente.

Para **tirar uma foto do site sem apagá-la**, mova o arquivo para `fotos-fora-do-site/` (essa pasta não é publicada), apague a linha dela em `media/categorias.json` e rode `npm run build`. O `LEIA-ME.md` dessa pasta lista as fotos retiradas e como devolvê-las.

### Escolher as fotos de destaque (opcional)

Sem configuração, o site escolhe sozinho. A capa é a primeira foto horizontal; se alguma tiver "capa" ou "turma" no nome, ela tem preferência. Para escolher manualmente, crie `media/config.json`:

```json
{
  "capa": "turma.jpg",
  "abertura": "primeiro-dia.jpg",
  "final": "ultima-aula.jpg",
  "destaques": ["foto1.jpg", "foto2.jpg", "foto3.jpg", "foto4.jpg", "foto5.jpg"],
  "videos": { "VID_20250312.mp4": "Apresentação do projeto" },
  "musicas": { "musica-de-fundo01.mp3": "Nome da música" }
}
```

- `capa`: fundo da introdução e do hero
- `abertura`: foto em tela cheia depois de "Foi aqui que tudo começou."
- `final`: última fotografia, com "Obrigado por fazer parte dessa história."
- `destaques`: até 5 fotos da seção Memórias
- `videos`: títulos para os vídeos. Sem título, o vídeo aparece como "Momento 01", "Momento 02"…
- `musicas`: títulos para as faixas do player

Rode `npm run build` depois de editar o arquivo.

## Ver o site no computador

```bash
npm install
ADMIN_USER=comissao ADMIN_PASSWORD=uma-senha-local npm run dev
                     # galeria em http://localhost:8888, votação em /uniformes, painel em /admin
npm test                                       # testes da API
```

Sem `DATABASE_URL`, os dados ficam num banco local temporário (emulação do Netlify Blobs). Com `DATABASE_URL=postgresql://…`, a API usa o PostgreSQL, como no Render.

- **Pré-visualização do layout:** `index.html?demo` preenche a página com imagens abstratas de demonstração, útil para ver galeria, lightbox e vídeos antes de ter as mídias. Nada disso aparece no site normal.

## Publicação

### Galeria (Netlify)

`netlify.toml` publica só a galeria (`node tools/dist.mjs galeria`) e manda `/uniformes` e `/admin` para o site do Render. O site que está hoje no Netlify é a versão original (cópia em `legado/netlify-original/`); para publicar esta galeria lá, conecte este repositório ao site no Netlify (*Site configuration → Build & deploy → Link repository*), escolhendo esta branch.

### Uniformes e painel (Render)

Votação: **<https://mec3-2027.onrender.com>** · Painel: **<https://mec3-2027-adm.onrender.com>** (o antigo `/admin` da votação redireciona para ele).

`render.yaml` descreve os três serviços, todos com deploy automático a cada commit na branch publicada:

| Serviço          | Tipo           | Função |
| ---------------- | -------------- | ------ |
| `mec3-2027`      | Static Site    | Votação (CDN). Build: `node tools/dist.mjs uniformes` → `dist/`. Encaminha `/api/*` para a API. |
| `mec3-2027-adm`  | Static Site    | Painel. Build: `node tools/dist.mjs admin` → `dist/`. Encaminha `/api/*` para a API. Não é indexado por buscadores. |
| `mec3-2027-api`  | Web Service    | API (`node server/index.mjs`), health check em `/api/saude`. |
| `mec3-2027-db`   | PostgreSQL     | Avaliações, turma, catálogo e imagens enviadas pelo painel (tabela `mec3_kv`). |

Variáveis da API (definidas no painel do Render, nunca no Git): `DATABASE_URL`, `ADMIN_USER` e `ADMIN_PASSWORD` (usuário e senha do painel), `SESSION_SECRET` e `ALLOWED_ORIGINS` (endereços dos sites). Para trocar o usuário ou a senha, altere a variável em *mec3-2027-api → Environment* e salve (o serviço reinicia); as sessões abertas expiram em até 8 horas.

### Cópia automática no Google Drive

A cada resposta enviada (e a cada alteração feita pelo painel), a API manda um retrato completo da votação para um Google Apps Script publicado na conta Google da comissão. O script grava, numa pasta do Drive, a planilha *Votação dos uniformes — MEC 3 · 2027* (abas Resumo, Avaliações, Alunos e Sobre) e um arquivo `votacao-AAAA-MM-DD.json` por dia, com todos os dados (serve para restaurar a votação num banco novo). Se o Google falhar, a API tenta de novo em 1, 5 e 15 minutos e sempre que o painel é aberto; a *Visão geral* do painel mostra a última cópia e tem o botão **Fazer cópia agora**.

Configuração (uma vez): siga as instruções no topo de [`tools/copia-drive.gs`](tools/copia-drive.gs) para publicar o script como *App da Web* e defina na API `DRIVE_BACKUP_URL` (o endereço que termina em `/exec`) e `DRIVE_BACKUP_TOKEN` (um segredo aleatório, que o script guarda no primeiro envio).

No plano gratuito a API "dorme" após 15 minutos sem uso; o primeiro acesso depois disso leva até um minuto, e as páginas avisam "Conectando ao servidor…". O site em si não dorme.

**Domínio próprio (opcional):** em *mec3-2027 → Settings → Custom Domains*, adicione o domínio (ex.: um subdomínio só para a votação) e crie no DNS o registro que o Render indicar (CNAME para `mec3-2027.onrender.com`).

**Limites do plano gratuito (compartilhados com os outros serviços da conta):** 5 GB de banda por mês (este site tem cerca de 1,4 MB) e 750 horas de serviço web. O PostgreSQL gratuito expira 30 dias após a criação; antes disso, mude para um plano pago em *mec3-2027-db* ou exporte os dados pelo painel (CSV/Excel).

## Votação dos uniformes

1. No painel, aba **Turma**, cole a lista de nomes: cada aluno recebe um código individual (ex.: `K7MP-2QXA`). Entregue os códigos em particular.
2. O aluno abre o site dos uniformes, vê os modelos sem precisar de código e, para votar, informa o código. Avaliar todos os modelos é opcional; a personalização só aparece em "Gostei" ou "Gostei parcialmente". Em cada modelo, o aluno pode marcar "Quero este modelo" (quantos quiser); o painel mostra quantos alunos querem cada um.
3. Antes de enviar há uma revisão. Cada código envia uma vez só; o rascunho fica salvo no aparelho até o envio.
4. As respostas só podem ser lidas no painel, com sessão válida. Os alunos nunca veem respostas de outros.

**Prévia da personalização.** O nome escolhido aparece bordado nas costas e o símbolo no peito, seguindo as dobras do tecido. O lugar do nome e do símbolo é fixo (centralizado na peça) e não muda pelo painel. Em Uniformes → Editar → *Nome e símbolo na prévia* a comissão escolhe a cor e pode enviar a mesma foto **sem o exemplo** (costas sem o nome, frente sem o símbolo); com ela a prévia desenha por cima e não fica remendo. Na aba **Símbolos** a comissão adiciona, renomeia, troca a imagem ou remove símbolos (um símbolo que algum aluno já escolheu não pode ser removido).

Proteções: senha comparada em tempo constante, sessão assinada em cookie `HttpOnly`/`SameSite=Strict`, verificação de origem nas alterações, limite de tentativas por IP e validação de tudo no servidor (nomes, textos, imagens).

## Experiência

1. **Introdução:** tela preta, um brilho, "MEC 3", "2027" e a frase surgem em sequência. O botão **Entrar na memória** abre a cena como a cortina de um filme. Um clique antes do fim adianta a sequência.
2. **Hero:** a capa ocupa a tela, com parallax discreto.
3. **Capítulos I–IV:** frases que aparecem palavra por palavra entre as seções.
4. **Memórias:** até 5 fotos com bastante espaço vazio.
5. **Fotografias:** galeria editorial em lotes ("Ver mais fotografias"), com álbuns por tema, busca (por tema, número `12` ou arquivo `foto12`), filtro horizontal/vertical, estados de carregamento e de "nada encontrado".
6. **Lightbox:** tela cheia com contador (`12 / 231`), legenda, download, ← → e ESC no teclado, arrastar para os lados no celular, arrastar para baixo para fechar, e o botão "voltar" do celular fecha o visualizador.
7. **Momentos em movimento:** vídeos em uma faixa horizontal (deslizar ou arrastar). Cada vídeo só carrega quando é aberto, e a música pausa enquanto ele toca.
8. **Em números:** contagem animada a partir dos arquivos reais.
9. **Final:** "O ano acabou." → "Mas a história continua." → título → "Para nunca esquecer." → **Reviver a experiência ↻**, que volta ao início.

**Música:** player compacto no canto inferior direito. Nunca toca sozinha. Com "Som ligado" na introdução, o clique em "Entrar na memória" toca o projetor e, em seguida, a trilha entra em fade. A escolha fica salva no navegador.

## Leveza e acessibilidade

- Animações só com `transform`, `opacity` e blur pontual. Não há bibliotecas de animação.
- `IntersectionObserver` para revelar seções, fazer parallax só do que está na tela e carregar mídia sob demanda.
- Imagens com `loading="lazy"`, `srcset`/`sizes`, dimensões fixas (sem pulos de layout) e fallback automático para o original.
- `prefers-reduced-motion`: sem parallax, zoom, blur ou deslizamentos. Tudo continua funcionando, só com fades curtos.
- Cursor personalizado apenas em desktop com mouse (desligado no toque e no modo de movimento reduzido).
- Navegação por teclado, foco visível, diálogos com `aria-modal` e conteúdo de fundo inerte enquanto a introdução, o lightbox ou o player de vídeo estão abertos.
- Sem JavaScript, a introdução é pulada e o texto aparece normalmente.

## Estrutura

```
index.html · uniformes.html · admin.html     páginas
assets/css/  assets/js/                      estilos e scripts (main, uniformes, admin, xlsx)
assets/fonts/                                Cormorant Garamond, Inter e Cinzel (SIL OFL, incluída)
media/                                       mídias, manifest.js e _gerado/ (gerados), categorias.json
media/uniformes/                             fotos dos modelos (e as versões sem o exemplo, para a prévia) e os símbolos
server/app.mjs                               API (rotas, validação, autenticação)
server/storage.mjs                           PostgreSQL (ou Netlify Blobs local, nos testes)
server/index.mjs · server/http.mjs           servidor Node (Render) e adaptador HTTP
server/seed.mjs                              catálogo inicial (modelos e símbolos)
tests/api.test.mjs                           testes da API
tools/build.mjs · tools/dist.mjs             manifesto/otimização e pacote de cada site (dist/)
tools/dev-server.mjs                         servidor local
render.yaml · netlify.toml                   publicação (uniformes no Render, galeria no Netlify)
legado/netlify-original/                     cópia do site original
fotos-fora-do-site/                          fotos retiradas da galeria (guardadas, não publicadas)
```
