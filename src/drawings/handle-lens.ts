import type { Pixel } from './geometry';

// Лупа получает координаты уже вычисленной опоры. Никаких пересчётов свечей и повторного hit-test.
const zoom = 1.7;
const holdMs = 320;
export function holdLens(host:HTMLElement, initial:Pixel, event:PointerEvent) {
  let center = initial;
  let fingerY = event.clientY;
  let frame:number|undefined;
  let canvas:HTMLCanvasElement|undefined;
  let ctx:CanvasRenderingContext2D|null = null;
  let size = 0;
  let layers:HTMLCanvasElement[] = [];
  let below = false;

  function draw() {
    frame = undefined;
    if (!canvas || !ctx) return;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) { close(); return; }
    const top = Math.max(10,Math.min(rect.top+8,window.innerHeight*0.08));
    const bottom = Math.min(window.innerHeight-10,rect.bottom-8)-size;
    // При работе у верхнего края отводим линзу от пальца. Зазор предотвращает дрожание.
    const near = Math.min(fingerY,rect.top+center.y);
    if (near < top+size+32) below = true;
    else if (near > top+size+54) below = false;
    const clearY = Math.max(fingerY,rect.top+center.y)+40;
    const y = below ? Math.min(window.innerHeight-size-10,Math.max(bottom,clearY)) : top;
    const x = Math.max(6,Math.min(window.innerWidth-size-6,rect.left+(rect.width-size)/2));
    canvas.style.transform = 'translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0)';
    const radius = size/2;
    const span = size/zoom;
    const left = rect.left+center.x-span/2, upper = rect.top+center.y-span/2;
    ctx.fillStyle = '#101721';
    ctx.fillRect(0,0,size,size);
    // Копируем только пересечение увеличиваемой области с каждым слоем, в его собственном DPR.
    for (const layer of layers) {
      const box = layer.getBoundingClientRect();
      const x0 = Math.max(box.left,left), y0 = Math.max(box.top,upper);
      const w = Math.min(box.right,left+span)-x0, h = Math.min(box.bottom,upper+span)-y0;
      if (w<=0 || h<=0 || !layer.width || !layer.height) continue;
      const sx = layer.width/box.width, sy = layer.height/box.height;
      ctx.drawImage(layer,(x0-box.left)*sx,(y0-box.top)*sy,w*sx,h*sy,(x0-left)*zoom,(y0-upper)*zoom,w*zoom,h*zoom);
    }
    ctx.beginPath();
    for (const sign of [-1,1]) {
      ctx.moveTo(radius+sign*5,radius); ctx.lineTo(radius+sign*16,radius);
      ctx.moveTo(radius,radius+sign*5); ctx.lineTo(radius,radius+sign*16);
    }
    ctx.strokeStyle = '#080b10'; ctx.lineWidth = 3; ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke();
  }

  const timer = window.setTimeout(()=>{
    if (!host.isConnected) return;
    layers = Array.from(host.querySelectorAll('canvas'));
    if (!layers.length) return;
    size = Math.floor(Math.min(224,window.innerWidth*0.58,window.innerHeight*0.34));
    canvas = document.createElement('canvas');
    canvas.className = 'drawing-lens';
    canvas.setAttribute('aria-hidden','true');
    canvas.width = canvas.height = Math.round(size*Math.min(3,window.devicePixelRatio || 1));
    canvas.style.width = canvas.style.height = size+'px';
    ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(canvas.width/size,canvas.height/size);
    document.body.append(canvas);
    draw();
  },holdMs);
  function close() {
    window.clearTimeout(timer);
    if (frame !== undefined) cancelAnimationFrame(frame);
    canvas?.remove();
    canvas = undefined;
    ctx = null;
    layers = [];
  }
  return {
    close,
    move(point:Pixel|undefined, y:number) {
      if (point) center = point;
      fingerY = y;
      if (canvas && frame === undefined) frame = requestAnimationFrame(draw);
    },
  };
}
