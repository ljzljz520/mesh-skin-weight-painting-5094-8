// 各骨权重色带：骨身份色 + 按权重混合的顶点颜色 + 色带图例
// 下骨=红、中骨=绿、上骨=蓝，三色按权重加性混合，权重和为 1 时颜色确定

export const BONE_HUES = [0, 130, 220]; // lower / middle / upper

export function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

export function boneColor(boneId) {
  return hslToRgb(BONE_HUES[boneId], 0.85, 0.55);
}

export function rgbCss([r, g, b]) {
  return `rgb(${r}, ${g}, ${b})`;
}

// 顶点权重色：各骨身份色按权重加权混合
export function weightColor(weights) {
  const rgb = [0, 0, 0];
  weights.forEach((w, b) => {
    const c = boneColor(b);
    for (let k = 0; k < 3; k++) rgb[k] += w * c[k];
  });
  return rgb.map((v) => Math.round(v));
}

// 单骨色带：权重 0 -> 浅灰，权重 1 -> 骨身份色
export function bandStops(boneId, steps = 11) {
  const base = boneColor(boneId);
  const neutral = [235, 235, 235];
  const stops = [];
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    stops.push({
      weight: t,
      rgb: neutral.map((n, k) => Math.round(n + (base[k] - n) * t)),
    });
  }
  return stops;
}

export function nearestBandColor(boneId, weight) {
  const stops = bandStops(boneId);
  let best = stops[0];
  let bestD = Infinity;
  for (const s of stops) {
    const d = Math.abs(s.weight - weight);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best.rgb;
}
