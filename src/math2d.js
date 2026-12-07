// 2D 向量与 3x3 仿射矩阵（行主序，仅使用前两行做仿射变换）

export const vec = (x = 0, y = 0) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a, s) => ({ x: a.x * s, y: a.y * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const length = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function distToSegment(p, a, b) {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 === 0) return dist(p, a);
  const t = clamp(dot(sub(p, a), ab) / len2, 0, 1);
  return dist(p, lerp(a, b, t));
}

export function identity() {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

export function translate(x, y) {
  return [1, 0, x, 0, 1, y, 0, 0, 1];
}

export function rotate(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

export function multiply(a, b) {
  const out = new Array(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] =
        a[row * 3] * b[col] +
        a[row * 3 + 1] * b[3 + col] +
        a[row * 3 + 2] * b[6 + col];
    }
  }
  return out;
}

export function apply(m, p) {
  return {
    x: m[0] * p.x + m[1] * p.y + m[2],
    y: m[3] * p.x + m[4] * p.y + m[5],
  };
}

// 仅针对仿射矩阵求逆
export function invert(m) {
  const a = m[0], b = m[1], c = m[2];
  const d = m[3], e = m[4], f = m[5];
  const det = a * e - b * d;
  const id = 1 / det;
  return [
    e * id, -b * id, (b * f - c * e) * id,
    -d * id, a * id, (c * d - a * f) * id,
    0, 0, 1,
  ];
}

// 以 head 为原点、x 轴沿 head->tail 的刚体坐标系
export function frame(head, tail) {
  const angle = Math.atan2(tail.y - head.y, tail.x - head.x);
  return multiply(translate(head.x, head.y), rotate(angle));
}

export function barycentric(p, a, b, c) {
  const denom = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  const l1 = ((b.y - c.y) * (p.x - c.x) + (c.x - b.x) * (p.y - c.y)) / denom;
  const l2 = ((c.y - a.y) * (p.x - c.x) + (a.x - c.x) * (p.y - c.y)) / denom;
  const l3 = 1 - l1 - l2;
  return [l1, l2, l3];
}

export function pointInTriangle(p, a, b, c) {
  const [l1, l2, l3] = barycentric(p, a, b, c);
  const eps = 1e-9;
  return l1 >= -eps && l2 >= -eps && l3 >= -eps;
}
