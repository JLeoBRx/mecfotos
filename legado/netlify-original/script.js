/* =========================================================
   MECATRÔNICA 2025
   SCRIPT CINEMATOGRÁFICO
========================================================= */

/* =========================================================
   CONFIG
========================================================= */

const TOTAL_FOTOS = 500;

const TOTAL_VIDEOS = 100;

/* =========================================================
   ELEMENTOS
========================================================= */

const galleryLandscape =
document.getElementById(
"galleryLandscape"
);

const galleryPortrait =
document.getElementById(
"galleryPortrait"
);

const videosLandscape =
document.getElementById(
"videosLandscape"
);

const videosPortrait =
document.getElementById(
"videosPortrait"
);

const carouselTrack =
document.getElementById(
"carouselTrack"
);

const modal =
document.getElementById(
"modal"
);

const modalImage =
document.getElementById(
"modalImage"
);

const modalVideo =
document.getElementById(
"modalVideo"
);

const downloadBtn =
document.getElementById(
"downloadBtn"
);

const loadingScreen =
document.getElementById(
"loadingScreen"
);

const heroPhrase =
document.getElementById(
"heroPhrase"
);

const music =
document.getElementById(
"bgMusic"
);

const musicName =
document.getElementById(
"musicName"
);

const musicSelector =
document.getElementById(
"musicSelector"
);

const introSelector =
document.getElementById(
"introSelector"
);

const introVideo =
document.getElementById(
"introVideo"
);

const countdownText =
document.getElementById(
"countdownText"
);

/* =========================================================
   PLAYLIST
========================================================= */

const playlist = [

{
file:"./public/musica-de-fundo01.mp3",
name:"Aquarela"
},

{
file:"./public/musica-de-fundo02.mp3",
name:"Velha Infância"
},

{
file:"./public/musica-de-fundo03.mp3",
name:"Pra Você Guardei o Amor"
},

{
file:"./public/musica-de-fundo04.mp3",
name:"Trevo (Tu)"
},

{
file:"./public/musica-de-fundo05.mp3",
name:"Partilhar"
}

];

/* =========================================================
   FRASES
========================================================= */

const frases = [

"Os melhores anos das nossas vidas.",

"Momentos eternizados para sempre.",

"Mais do que colegas. Uma família.",

"Cada clique revive uma lembrança.",

"2025 ficará para sempre em nós.",

"Saudades de dias que não voltam.",

"Uma jornada inesquecível.",

"Como um filme antigo guardado no coração."

];

/* =========================================================
   MUSIC
========================================================= */

let musicaAtual = 0;

/* tocar */

function tocarMusica(index=0){

musicaAtual = index;

music.src =
playlist[index].file;

musicName.innerText =
playlist[index].name;

music.volume = 0.35;

music.play().catch(()=>{

document.addEventListener(
"click",
()=>{

music.play();

},
{ once:true }
);

});

}

/* próxima */

music.addEventListener(
"ended",
()=>{

musicaAtual++;

if(
musicaAtual >= playlist.length
){

musicaAtual = 0;

}

tocarMusica(
musicaAtual
);

}
);

/* selector */

musicSelector.addEventListener(
"change",
()=>{

tocarMusica(
musicSelector.value
);

}
);

/* =========================================================
   INTRO VIDEO
========================================================= */

introSelector.addEventListener(
"change",
()=>{

introVideo.src =

`./public/${introSelector.value}`;

introVideo.play();

}
);

/* =========================================================
   LOADING
========================================================= */

function iniciarCountdown(){

let tempo = 5;

countdownText.innerText =

`Carregando em ${tempo}...`;

const contador = setInterval(()=>{

tempo--;

countdownText.innerText =

`Carregando em ${tempo}...`;

if(tempo <= 0){

clearInterval(contador);

esconderLoading();

/* start */

carregarFotos();

carregarVideos();

}

},1000);

}

/* esconder */

function esconderLoading(){

loadingScreen.style.opacity =
"0";

setTimeout(()=>{

loadingScreen.style.display =
"none";

},1200);

}

/* =========================================================
   HERO FRASES
========================================================= */

setInterval(()=>{

heroPhrase.style.opacity =
"0";

setTimeout(()=>{

heroPhrase.innerText =

frases[
Math.floor(
Math.random()
* frases.length
)
];

heroPhrase.style.opacity =
"1";

},600);

},7000);

/* =========================================================
   ORIENTAÇÃO
========================================================= */

function orientacao(w,h){

return h > w
? "portrait"
: "landscape";

}

/* =========================================================
   CAROUSEL
========================================================= */

function carregarCarousel(){

for(let i=0;i<=30;i++){

const src =

`./public/fotos/foto${i}.jpg`;

const img =
document.createElement(
"img"
);

img.src = src;

img.loading =
"lazy";

img.onerror = ()=>{

img.remove();

};

img.onclick = ()=>{

abrirImagem(src);

};

carouselTrack.appendChild(
img
);

}

}

/* =========================================================
   FOTO
========================================================= */

function criarFoto(src,tipo){

const item =
document.createElement(
"div"
);

item.className =
`gallery-item ${tipo}`;

item.innerHTML = `

<div class="media-area">

<img
src="${src}"
loading="lazy">

</div>

`;

/* click */

item.querySelector("img")
.onclick = ()=>{

abrirImagem(src);

};

/* append */

if(tipo === "portrait"){

galleryPortrait.appendChild(
item
);

}else{

galleryLandscape.appendChild(
item
);

}

}

/* =========================================================
   VIDEO
========================================================= */

function criarVideo(src,tipo){

const item =
document.createElement(
"div"
);

item.className =
`gallery-item ${tipo}`;

item.innerHTML = `

<div class="media-area">

<video
src="${src}"
muted
playsinline>

</video>

</div>

`;

const video =
item.querySelector(
"video"
);

/* preview */

video.addEventListener(
"mouseenter",
()=>{

video.play();

}
);

video.addEventListener(
"mouseleave",
()=>{

video.pause();

video.currentTime = 0;

}
);

/* click */

video.onclick = ()=>{

abrirVideo(src);

};

/* append */

if(tipo === "portrait"){

videosPortrait.appendChild(
item
);

}else{

videosLandscape.appendChild(
item
);

}

}

/* =========================================================
   FOTOS
========================================================= */

function carregarFotos(){

let i = 0;

function lote(){

for(let c=0;c<15;c++){

if(i > TOTAL_FOTOS)
return;

const src =

`./public/fotos/foto${i}.jpg`;

const img =
new Image();

img.src = src;

/* loaded */

img.onload = ()=>{

criarFoto(
src,
orientacao(
img.naturalWidth,
img.naturalHeight
)
);

};

img.onerror = ()=>{};

i++;

}

requestAnimationFrame(
lote
);

}

lote();

}

/* =========================================================
   VIDEOS
========================================================= */

function carregarVideos(){

let i = 0;

function lote(){

for(let c=0;c<4;c++){

if(i > TOTAL_VIDEOS)
return;

const src =

`./public/videos/video${i}.mp4`;

const video =
document.createElement(
"video"
);

video.src = src;

video.preload =
"metadata";

/* loaded */

video.onloadedmetadata = ()=>{

criarVideo(
src,
orientacao(
video.videoWidth,
video.videoHeight
)
);

};

video.onerror = ()=>{};

i++;

}

requestAnimationFrame(
lote
);

}

lote();

}

/* =========================================================
   MODAL FOTO
========================================================= */

function abrirImagem(src){

modal.style.display =
"flex";

modalImage.style.display =
"block";

modalVideo.style.display =
"none";

modalImage.src =
src;

downloadBtn.href =
src;

}

/* =========================================================
   MODAL VIDEO
========================================================= */

function abrirVideo(src){

modal.style.display =
"flex";

modalImage.style.display =
"none";

modalVideo.style.display =
"block";

modalVideo.src =
src;

modalVideo.play();

downloadBtn.href =
src;

}

/* =========================================================
   FECHAR MODAL
========================================================= */

function fecharModal(){

modal.style.display =
"none";

modalVideo.pause();

modalVideo.src = "";

}

/* =========================================================
   ESC
========================================================= */

document.addEventListener(
"keydown",
(event)=>{

if(event.key === "Escape"){

fecharModal();

}

}
);

/* =========================================================
   SCROLL
========================================================= */

function irFotos(){

document
.getElementById(
"fotosSection"
)
.scrollIntoView({

behavior:"smooth"

});

}

function irVideos(){

document
.getElementById(
"videosSection"
)
.scrollIntoView({

behavior:"smooth"

});

}

/* =========================================================
   PARALLAX
========================================================= */

window.addEventListener(
"scroll",
()=>{

const y =
window.scrollY;

document.querySelector(
".background"
).style.transform =

`translateY(${y * .08}px) scale(1.05)`;

}
);

/* =========================================================
   START
========================================================= */

window.addEventListener(
"load",
()=>{

/* intro */

introVideo.play();

/* música */

tocarMusica(0);

/* carousel */

carregarCarousel();

/* loading */

iniciarCountdown();

}
);

/* =========================================================
   FINAL
========================================================= */

console.log(
"Mecatrônica 2025 carregado."
);