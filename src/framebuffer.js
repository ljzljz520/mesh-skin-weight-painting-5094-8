// 离屏帧缓冲（零依赖）：让并排视图的像素级渲染结果可在 Node 中复核
export function createFramebuffer(width, height) {
  return {
    width,
    height,
    pixels: new Array(width * height).fill(null).map(() => null),
  };
}

export function setPixel(fb, x, y, color) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= fb.width || iy >= fb.height) return;
  fb.pixels[iy * fb.width + ix] = color.slice();
}

export function getPixel(fb, x, y) {
  return fb.pixels[Math.round(y) * fb.width + Math.round(x)];
}

export function fillTriangle(fb, a, b, c, color) {
  const minX = Math.floor(Math.min(a.x, b.x, c.x));
  const maxX = Math.ceil(Math.max(a.x, b.x, c.x));
  const minY = Math.floor(Math.min(a.y, b.y, c.y));
  const maxY = Math.ceil(Math.max(a.y, b.y, c.y));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (pointIn({ x: x + 0.5, y: y + 0.5 }, a, b, c)) setPixel(fb, x, y, color);
    }
  }
}

export function fillCircle(fb, cx, cy, r, color) {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) setPixel(fb, x, y, color);
    }
  }
}

function pointIn(p, a, b, c) {
  const d1 = sign(p, a, b);
  const d2 = sign(p, b, c);
  const d3 = sign(p, c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

function sign(p1, p2, p3) {
  return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
}

export function paintedCount(fb) {
  return fb.pixels.filter(Boolean).length;
}
