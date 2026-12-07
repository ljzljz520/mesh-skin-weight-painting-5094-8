// 割片成件 -> 独立 SVG 交付物（零依赖字符串生成，Node 与浏览器均可使用）

export function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fitTransform(artifact, width, height, padding) {
  const pts = [
    ...artifact.outline,
    ...artifact.stitches.flatMap((s) => [s.a, s.b]),
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) {
    minX = 0; maxX = 100; minY = 0; maxY = 100;
  }
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const scale = Math.min((width - padding * 2) / bw, (height - padding * 2) / bh);
  const ox = padding + (width - padding * 2 - bw * scale) / 2 - minX * scale;
  const oy = padding + (height - padding * 2 - bh * scale) / 2 - minY * scale;
  return { scale, ox, oy };
}

/**
 * 生成剪下的带字衣片 SVG：割片轮廓 + 扣合边 + 绣线针脚 + 字样标注。
 * 坐标按成件绑定坐标等比拟合。
 */
export function artifactToSvg(artifact, options = {}) {
  const width = options.width || 480;
  const height = options.height || 360;
  const padding = options.padding ?? 34;
  const { scale, ox, oy } = fitTransform(artifact, width, height, padding);
  const T = (p) => ({ x: p.x * scale + ox, y: p.y * scale + oy });
  const color = artifact.threadColor || '#e3b341';

  const outlinePath = artifact.outline
    .map((p, i) => {
      const q = T(p);
      return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(2)},${q.y.toFixed(2)}`;
    })
    .join(' ') + ' Z';

  const closurePaths = (artifact.closureSegments || [])
    .map((seg) => {
      const d = seg.points.map((p, i) => {
        const q = T(p);
        return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(2)},${q.y.toFixed(2)}`;
      }).join(' ');
      return `<path d="${d}" fill="none" stroke="#ff7a7a" stroke-width="1.6" stroke-dasharray="6 4" />`;
    })
    .join('\n  ');

  const stitchLines = artifact.stitches
    .map((s) => {
      const a = T(s.a);
      const b = T(s.b);
      return `<line x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}" stroke="${color}" stroke-width="2.4" stroke-linecap="round" />`;
    })
    .join('\n  ');

  const label = escapeXml(`${artifact.pieceName || artifact.pieceId || 'cut-piece'} · ${artifact.text || ''}`);
  const refLabel = artifact.printReference === 'back' ? '印花参照：翻面（镜像）' : '印花参照：正面';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#0e131c" />
  <text x="${padding}" y="22" fill="#9fb0c8" font-size="13" font-family="sans-serif">${label}</text>
  <text x="${width - padding}" y="22" fill="#8b95a7" font-size="12" font-family="sans-serif" text-anchor="end">${refLabel} · 旋转 ${artifact.rotationDeg ?? 0}°</text>
  <path d="${outlinePath}" fill="rgba(227,179,65,0.07)" stroke="#d8dee9" stroke-width="2" stroke-linejoin="round" />
  ${closurePaths}
  <g>${stitchLines}</g>
  <text x="${width / 2}" y="${height - 10}" fill="${color}" font-size="15" font-family="sans-serif" text-anchor="middle" letter-spacing="2">${escapeXml(artifact.text || '')}</text>
</svg>`;
}
