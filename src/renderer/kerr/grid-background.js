// Deterministic star field plus the diagnostic source plane used by the Kerr lens.
(function defineSilidoxKerrGridBackground(global) {
  const namespace = (global.SilidoxKerr = global.SilidoxKerr || {});

  namespace.sourceModes = Object.freeze({
    stars: "stars",
    grid: "grid",
  });

  namespace.normalizeSourceMode = function normalizeSourceMode(mode) {
    return mode === namespace.sourceModes.grid
      ? namespace.sourceModes.grid
      : namespace.sourceModes.stars;
  };

  namespace.createSourceCanvas = function createSourceCanvas(width, height, mode = "stars") {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    namespace.paintSourceCanvas(canvas, width, height, mode);
    return canvas;
  };

  namespace.paintSourceCanvas = function paintSourceCanvas(canvas, width, height, mode = "stars") {
    const sourceMode = namespace.normalizeSourceMode(mode);
    if (sourceMode === namespace.sourceModes.grid) {
      namespace.paintGridCanvas(canvas, width, height);
      return sourceMode;
    }
    namespace.paintStarCanvas(canvas, width, height);
    return sourceMode;
  };

  namespace.createStarCanvas = function createStarCanvas(width, height) {
    return namespace.createSourceCanvas(width, height, namespace.sourceModes.stars);
  };

  // Value noise sampled once at resize. Keep all scales in the same plane
  // so a patch of dust and the stars behind it acquire the same lens image.
  function nebula(ctx, width, height) {
    const layer = document.createElement("canvas");
    const w = layer.width = Math.min(1050,width);
    const h = layer.height = Math.min(860,height);
    const buffer = layer.getContext("2d");
    const image = buffer.createImageData(w,h);
    const table = Float32Array.from({length:65536},(_,i)=>hash01(i*17.53));
    function noise(x,y) {
      const ix=Math.floor(x),iy=Math.floor(y);
      const k=ix+iy*513;
      let u=x-ix,v=y-iy;
      u=u*u*(3-2*u); v=v*v*(3-2*v);
      return (table[k&65535]*(1-u)+table[(k+1)&65535]*u)*(1-v)
        +(table[(k+513)&65535]*(1-u)+table[(k+514)&65535]*u)*v;
    }
    function cloud(x,y,count) {
      let sum=0, amplitude=0.52;
      for(let i=0;i<count;i++){
        sum+=noise(x,y)*amplitude;
        const p=x;
        x=1.86*x-0.95*y+31.3;
        y=0.95*p+1.86*y-14.8;
        amplitude*=0.53;
      }
      return sum;
    }
    for(let j=0;j<h;j++) for(let i=0;i<w;i++){
      const x=i/w, y=j/h;
      const v=y-0.68+x*0.42;
      const bend=cloud(4*x+13,v*4,4)-0.52;
      const haze=cloud(8*x+2*bend,v*11+2.5*bend,7);
      const vein=cloud(13*x+2.4*haze,v*24+4*bend,7);
      const dust=cloud(26*x+vein*4,v*51+haze*3,5);
      const axis=v+0.23*bend+0.1*(haze-0.52);
      const lane=Math.exp(-Math.abs(axis)*9.3);
      const knot=Math.exp(-Math.abs(axis+0.035)*24);
      const shadow=Math.max(0.0,Math.min(0.92, (0.9-vein-0.32*dust)*3.9));
      const light=(haze*haze*lane*1.75+knot*0.27)*(1.0-shadow*0.95)*(.35+dust*1.48);
      const gas=Math.max(0,haze-0.28)**2*0.94+0.24*lane;
      const warm=Math.max(0,Math.min(1,(cloud(x*3.2+4.4,y*3,3)-0.33)*3.65));
      const k=(i+j*w)*4;
      image.data[k]=3+gas*26+light*(65+117*warm);
      image.data[k+1]=5+gas*34+light*(98+11*warm);
      image.data[k+2]=12+gas*61+light*(171-92*warm);
      image.data[k+3]=255;
    }
    buffer.putImageData(image,0,0);
    ctx.drawImage(layer,0,0,width,height);
  }

  namespace.paintStarCanvas = function paintStarCanvas(canvas,width,height) {
    canvas.width=Math.max(1,width);
    canvas.height=Math.max(1,height);
    const ctx=canvas.getContext("2d",{alpha:false});
    if(!ctx) throw new Error("Kerr star field requires a 2D canvas context");
    const w=canvas.width,h=canvas.height;
    nebula(ctx,w,h);
    ctx.globalCompositeOperation="lighter";
    const amount=Math.min(85000,Math.max(12000,Math.round(w*h/15)));
    for(let i=0;i<amount;i++){
      const x=hash01(i+31.6)*w;
      const scatter=hash01(i+6351.2)+hash01(i+711.4)+hash01(i+0.9)-1.5;
      const y=h*(i%3 ? 0.68-0.42*x/w+scatter*0.162 : hash01(i+17.14));
      if(y<0 || y>=h)continue;
      const m=hash01(i+77.4);
      const size=0.34+0.37*m+Math.pow(m,96)*0.72;
      const c=hash01(i+52.7);
      ctx.fillStyle=c<0.23?"#ffca9e":c<0.58?"#8ebaff":"#e7f3ff";
      ctx.globalAlpha=0.12+0.36*m*m+0.52*Math.pow(m,13);
      ctx.fillRect(x,y,size,size);
      if(m>0.9994){
        const r=m>0.99994?16:6;
        const glow=ctx.createRadialGradient(x+1,y+1,0,x+1,y+1,r);
        glow.addColorStop(0,"#ffffffdb");
        glow.addColorStop(0.18,c<0.23?"#ffb3705e":"#84b8ff66");
        glow.addColorStop(1,"#294db800");
        ctx.fillStyle=glow;
        ctx.fillRect(x+1-r,y+1-r,r*2,r*2);
        ctx.fillRect(x-r,y+0.9,2*r,0.5);
      }
    }
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation="source-over";
  };

  namespace.createGridCanvas = function createGridCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    canvas.setAttribute("aria-hidden", "true");
    namespace.paintGridCanvas(canvas, width, height);
    return canvas;
  };

  namespace.paintGridCanvas = function paintGridCanvas(canvas, width, height) {
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Kerr diagnostic grid requires a 2D canvas context");

    const minimumDimension = Math.min(width, height);
    const centerX = Math.round(width * 0.5) + 0.5;
    const centerY = Math.round(height * 0.5) + 0.5;
    const minorStep = 24;
    const majorStep = minorStep * 4;
    const gradient = context.createRadialGradient(
      centerX,
      centerY,
      minimumDimension * 0.08,
      centerX,
      centerY,
      Math.max(width, height) * 0.76,
    );
    gradient.addColorStop(0, "#102234");
    gradient.addColorStop(0.48, "#07131f");
    gradient.addColorStop(1, "#02060b");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    context.lineWidth = 1;

    for (let x = centerX % minorStep; x <= width; x += minorStep) {
      const offset = Math.round((x - centerX) / minorStep);
      context.strokeStyle = offset % 4 === 0 ? "rgba(92, 211, 239, 0.34)" : "rgba(59, 151, 182, 0.16)";
      context.beginPath();
      context.moveTo(Math.round(x) + 0.5, 0);
      context.lineTo(Math.round(x) + 0.5, height);
      context.stroke();
    }
    for (let y = centerY % minorStep; y <= height; y += minorStep) {
      const offset = Math.round((y - centerY) / minorStep);
      context.strokeStyle = offset % 4 === 0 ? "rgba(92, 211, 239, 0.34)" : "rgba(59, 151, 182, 0.16)";
      context.beginPath();
      context.moveTo(0, Math.round(y) + 0.5);
      context.lineTo(width, Math.round(y) + 0.5);
      context.stroke();
    }

    context.strokeStyle = "rgba(145, 237, 255, 0.88)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(centerX, 0);
    context.lineTo(centerX, height);
    context.moveTo(0, centerY);
    context.lineTo(width, centerY);
    context.stroke();

    context.font = "600 11px ui-monospace, SFMono-Regular, Consolas, monospace";
    context.textBaseline = "top";
    for (let x = centerX + majorStep; x < width; x += majorStep) {
      context.fillStyle = "rgba(124, 219, 244, 0.72)";
      context.fillText(`X+${Math.round((x - centerX) / majorStep)}`, x + 6, centerY + 7);
    }
    for (let x = centerX - majorStep; x > 0; x -= majorStep) {
      context.fillStyle = "rgba(124, 219, 244, 0.72)";
      context.fillText(`X${Math.round((x - centerX) / majorStep)}`, x + 6, centerY + 7);
    }
    for (let y = centerY + majorStep; y < height; y += majorStep) {
      context.fillStyle = "rgba(124, 219, 244, 0.62)";
      context.fillText(`Y+${Math.round((y - centerY) / majorStep)}`, centerX + 8, y + 6);
    }
    for (let y = centerY - majorStep; y > 0; y -= majorStep) {
      context.fillStyle = "rgba(124, 219, 244, 0.62)";
      context.fillText(`Y${Math.round((y - centerY) / majorStep)}`, centerX + 8, y + 6);
    }

    const markers = [
      [width * 0.17, height * 0.24, "#ff9b45", "SOURCE A"],
      [width * 0.79, height * 0.22, "#83e7ff", "SOURCE B"],
      [width * 0.24, height * 0.78, "#d4ff77", "SOURCE C"],
      [width * 0.82, height * 0.73, "#e68cff", "SOURCE D"],
    ];
    for (const [x, y, color, label] of markers) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(x, y, 5, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = color;
      context.fillText(label, x + 10, y - 6);
    }

    context.fillStyle = "rgba(167, 235, 251, 0.92)";
    context.font = "700 12px ui-monospace, SFMono-Regular, Consolas, monospace";
    context.fillText("KERR LENS SOURCE PLANE", 18, 16);
  };

  function hash01(value) {
    const sine = Math.sin(value * 12.9898 + 78.233) * 43758.5453123;
    return sine - Math.floor(sine);
  }
})(globalThis);
