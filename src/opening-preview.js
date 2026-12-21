// Standalone replay. This page does not load the simulation or save adapters.
(function preview(global) {
  const poster = document.getElementById("poster");
  const play = document.getElementById("play");
  if (!global.AudioContext) play.textContent = "播放　▶";
  const film = global.SilidoxOpening.create({
    cinematicLayout: true,
    returnLabel: "返回序幕",
    onStart() { poster.inert = true; },
    onComplete() {
      poster.inert = false;
      poster.dataset.ended = "";
      document.getElementById("chapter").textContent = "硅基问道　／　巨构工程档案";
      play.textContent = "再看一次　▶";
      play.focus();
    },
  });
  play.addEventListener("click", () => film.play({ sound: true }));
})(globalThis);
