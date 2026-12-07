// 刺绣渲染：
// 1) drawEmbroideryOverlay：叠在网格权重画布上，画衣褶带/褶脊/遮挡候选与贴花针脚；
// 2) drawCutPiecePreview：独立「剪下的带字衣片」画布，画割片轮廓 + 可旋转绣线；
// 3) paintArtifactToFramebuffer：零依赖离屏帧缓冲，供 Node 测试与无浏览器核验。

import { createFoldScene, candidatesAt, foldScreenPolyline } from './folds.js';
import { mapBindPointToScreen } from './placement.js';
import { buildCutPieceArtifact } from './delivery.js';

function threadStroke(ctx, a, b, color, width = 2.2) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

// 网格图形窗口上的刺绣叠加层
export function drawEmbroideryOverlay(ctx, editor, controller, opts = {}) {
  const project = editor.project;
  const positions = editor.positions();
  const state = project.embroidery?.foldState || {};
  const scene = createFoldScene(project, state);
  const pointer = opts.pointer || null;

  // 衣褶带与褶脊：按绘制序（stack 的逆序，下层先画）
  const drawOrder = scene.stack.slice().reverse();
  for (const id of drawOrder) {
    const fold = scene.byId[id];
    const ridge = foldScreenPolyline(fold, positions);
    const bandColor = fold.id === scene.selectedFoldId
      ? 'rgba(255, 209, 102, 0.16)'
      : 'rgba(126, 168, 254, 0.10)';

    ctx.beginPath();
    ridge.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = bandColor;
    ctx.lineWidth = fold.bandWidth * 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.beginPath();
    ridge.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = fold.id === scene.selectedFoldId ? '#ffd166' : 'rgba(255,255,255,0.32)';
    ctx.lineWidth = fold.id === scene.selectedFoldId ? 2.4 : 1;
    ctx.stroke();

    const top = ridge[0];
    ctx.fillStyle = fold.id === scene.selectedFoldId ? '#ffd166' : 'rgba(216,222,233,0.75)';
    ctx.font = '10px sans-serif';
    ctx.fillText(fold.name, top.x + 4, top.y + 10);
  }

  // 指针处的遮挡候选标记
  let hoverCandidates = [];
  if (pointer) {
    hoverCandidates = candidatesAt(scene, pointer, positions);
    hoverCandidates.forEach((c, i) => {
      const ridge = foldScreenPolyline(c.fold, positions);
      const nearest = nearestOnPolyline(pointer, ridge);
      ctx.beginPath();
      ctx.arc(nearest.x, nearest.y, i === 0 ? 6 : 4, 0, Math.PI * 2);
      ctx.strokeStyle = i === 0 ? '#ff7a7a' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = i === 0 ? 2 : 1.2;
      ctx.setLineDash(i === 0 ? [4, 3] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      if (i === 0) {
        ctx.fillStyle = '#ff9d9d';
        ctx.font = '10px sans-serif';
        ctx.fillText(`挡住指针：${c.fold.name}`, nearest.x + 8, nearest.y - 8);
      }
    });
  }

  // 贴花针脚
  const patch = project.embroidery?.patch;
  if (patch && patch.text) {
    const mapped = controller?.bindStitches ? controller.bindStitches() : null;
    let screenStitches;
    if (mapped) {
      if (mapped.frame === 'screen-pixel') {
        screenStitches = mapped.stitches;
      } else {
        screenStitches = mapped.stitches.map((s) => ({
          a: mapBindPointToScreen(project.mesh, positions, s.a),
          b: mapBindPointToScreen(project.mesh, positions, s.b),
        }));
      }
    }
    if (screenStitches) {
      for (const s of screenStitches) {
        threadStroke(ctx, s.a, s.b, 'rgba(0,0,0,0.45)', 4);
      }
      for (const s of screenStitches) {
        threadStroke(ctx, s.a, s.b, patch.threadColor || '#e3b341', 2.1);
      }
      // 落位中心
      ctx.beginPath();
      ctx.arc(patch.anchor.x, patch.anchor.y, 3, 0, Math.PI * 2);
      ctx.strokeStyle = patch.threadColor || '#e3b341';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  return { scene, hoverCandidates };
}

function nearestOnPolyline(p, polyline) {
  let best = polyline[0];
  let bestD = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bestD) { bestD = d; best = q; }
  }
  return best;
}

function computeFit(artifact, width, height, padding) {
  const pts = [...artifact.outline, ...artifact.stitches.flatMap((s) => [s.a, s.b])];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) { minX = 0; maxX = 100; minY = 0; maxY = 100; }
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const scale = Math.min((width - padding * 2) / bw, (height - padding * 2) / bh);
  const ox = padding + (width - padding * 2 - bw * scale) / 2 - minX * scale;
  const oy = padding + (height - padding * 2 - bh * scale) / 2 - minY * scale;
  return { scale, ox, oy };
}

// 独立割片预览画布：割片轮廓 + 扣合边 + 旋转后的绣线
export function drawCutPiecePreview(ctx, artifact, opts = {}) {
  const width = ctx.canvas?.width || opts.width || 460;
  const height = ctx.canvas?.height || opts.height || 320;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0e131c';
  ctx.fillRect(0, 0, width, height);
  if (!artifact) return;

  const padding = opts.padding ?? 40;
  const fit = computeFit(artifact, width, height, padding);
  const T = (p) => ({ x: p.x * fit.scale + fit.ox, y: p.y * fit.scale + fit.oy });

  // 割片轮廓填充与描边
  ctx.beginPath();
  artifact.outline.forEach((p, i) => {
    const q = T(p);
    if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(227,179,65,0.07)';
  ctx.fill();
  ctx.strokeStyle = '#d8dee9';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 扣合边
  for (const seg of artifact.closureSegments || []) {
    ctx.beginPath();
    seg.points.forEach((p, i) => {
      const q = T(p);
      if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
    });
    ctx.strokeStyle = '#ff7a7a';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 绣线（先暗色底衬再线程色）
  for (const s of artifact.stitches) {
    threadStroke(ctx, T(s.a), T(s.b), 'rgba(0,0,0,0.5)', 4.4);
  }
  for (const s of artifact.stitches) {
    threadStroke(ctx, T(s.a), T(s.b), artifact.threadColor || '#e3b341', 2.4);
  }

  // 文字标注（浏览器画布可直接绘制原文；Node 桩下为安全空操作）
  ctx.fillStyle = '#9fb0c8';
  ctx.font = '12px sans-serif';
  ctx.fillText(`${artifact.pieceName || artifact.pieceId} · 剪下的带字衣片`, 12, 20);
  ctx.fillStyle = artifact.threadColor || '#e3b341';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(artifact.text || '', width / 2, height - 12);
  ctx.textAlign = 'start';
  ctx.fillStyle = '#8b95a7';
  ctx.font = '11px sans-serif';
  const refText = artifact.printReference === 'back' ? '印花正翻参照：翻（镜像）' : '印花正翻参照：正（正面）';
  ctx.fillText(`${refText} · 旋转 ${artifact.rotationDeg}° · 选择衣褶 ${artifact.foldId || '未指定'}`, 12, height - 12);

  return { fit };
}

// 离屏帧缓冲绘制（测试/无浏览器核验用）
export function paintArtifactToFramebuffer(fb, artifact, opts = {}) {
  const color = opts.threadRgb || [227, 179, 65];
  const outlineRgb = opts.outlineRgb || [216, 222, 233];
  const fit = computeFit(artifact, fb.width, fb.height, opts.padding ?? 30);
  const T = (p) => ({ x: p.x * fit.scale + fit.ox, y: p.y * fit.scale + fit.oy });
  const stamp = (x, y, rgb, r = 1) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r) {
          const ix = Math.round(x + dx);
          const iy = Math.round(y + dy);
          if (ix >= 0 && iy >= 0 && ix < fb.width && iy < fb.height) fb.pixels[iy * fb.width + ix] = rgb.slice();
        }
      }
    }
  };
  const line = (a, b, rgb, r = 1) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      stamp(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, rgb, r);
    }
  };
  // 轮廓
  const op = artifact.outline.map(T);
  for (let i = 0; i < op.length; i++) line(op[i], op[(i + 1) % op.length], outlineRgb, 1);
  // 针脚
  for (const s of artifact.stitches) line(T(s.a), T(s.b), color, 1);
  return { fit };
}

// 便捷：直接从工程构建割片预览成件
export function renderProjectCutPiece(project, options) {
  return buildCutPieceArtifact(project, options);
}
