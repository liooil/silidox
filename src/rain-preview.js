// A stand-alone reading of the chapter. Never load the game or its saves.
(function preview(global) {
  const rain = global.SilidoxRain.create();
  global.SilidoxRainView.create(document.getElementById("rainPreview"), {
    preview: true,
    rain,
    send: (input) => global.SilidoxRain.act(rain, input),
    exit: () => global.location.assign("./index.html"),
  });
})(globalThis);
