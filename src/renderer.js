// Canvas 渲染：左侧实际披风网格、右侧各骨权重色带，两视图共享同一运行值
import { rgbCss, weightColor, boneColor, bandStops } from './colorbands.js';
import { boneEndpoints } from './bones.js';

export function drawScene(ctx, editor, opts = {}) {
  const { mesh, model, chain } = editor.project;
  const positions = editor.positions();
  const colors = editor.runtimeColors();
  const showTexture = opts.showTexture ?? false;

  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#10141c';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  // 三角形面
  for (const [ia, ib, ic] of mesh.triangles) {
    const avg = [0, 0, 0];
    for (const v of [ia, ib, ic]) for (let k = 0; k < 3; k++) avg[k] += colors[v][k] / 3;
    ctx.beginPath();
    ctx.moveTo(positions[ia].x, positions[ia].y);
    ctx.lineTo(positions[ib].x, positions[ib].y);
    ctx.lineTo(positions[ic].x, positions[ic].y);
    ctx.closePath();
    if (showTexture) {
      // 像素纹理：棋盘格明暗与权重色相乘
      const tex = checkerShade(ia, ib, ic, mesh);
      ctx.fillStyle = rgbCss(avg.map((c) => Math.round(c * tex)));
    } else {
      ctx.fillStyle = rgbCss(avg.map(Math.round));
    }
    ctx.fill();
  }

  // 边线
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  for (const [a, b] of mesh.edges) {
    ctx.beginPath();
    ctx.moveTo(positions[a].x, positions[a].y);
    ctx.lineTo(positions[b].x, positions[b].y);
    ctx.stroke();
  }

  // 顶点权重色点
  for (let v = 0; v < positions.length; v++) {
    const p = positions[v];
    ctx.beginPath();
    ctx.arc(p.x, p.y, mesh.seam[v] ? 4 : 3, 0, Math.PI * 2);
    ctx.fillStyle = rgbCss(weightColor(model.values[v]));
    ctx.fill();
    if (model.locked[v].some(Boolean)) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // 骨条
  chain.bones.forEach((b, i) => {
    const { head, tail } = boneEndpoints(chain, i);
    ctx.beginPath();
    ctx.moveTo(head.x, head.y);
    ctx.lineTo(tail.x, tail.y);
    ctx.strokeStyle = rgbCss(boneColor(i));
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(head.x, head.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  });

  // 笔刷圈
  if (opts.brush) {
    ctx.beginPath();
    ctx.arc(opts.brush.x, opts.brush.y, editor.project.selection.radius, 0, Math.PI * 2);
    ctx.strokeStyle = rgbCss(boneColor(editor.project.selection.bone));
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  return { positions, colors };
}

function checkerShade(ia, ib, ic, mesh) {
  const cx = (mesh.vertices[ia].x + mesh.vertices[ib].x + mesh.vertices[ic].x) / 3;
  const cy = (mesh.vertices[ia].y + mesh.vertices[ib].y + mesh.vertices[ic].y) / 3;
  return (Math.floor(cx / 20) + Math.floor(cy / 20)) % 2 === 0 ? 0.75 : 1.05;
}

// 色带视图：逐顶点圆点 + 每骨 0->1 图例
export function drawBandView(ctx, editor) {
  const { mesh, model, chain } = editor.project;
  const positions = editor.positions();
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#10141c';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  for (let v = 0; v < mesh.vertices.length; v++) {
    const p = positions[v];
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = rgbCss(weightColor(model.values[v]));
    ctx.fill();
  }

  // 图例：三条骨的色带
  chain.bones.forEach((b, i) => {
    const stops = bandStops(i);
    const x0 = 16;
    const y0 = 24 + i * 30;
    ctx.fillStyle = '#d8dee9';
    ctx.font = '12px sans-serif';
    ctx.fillText(`${b.name} 骨`, x0, y0 - 6);
    stops.forEach((s, k) => {
      ctx.fillStyle = rgbCss(s.rgb);
      ctx.fillRect(x0 + 60 + k * 18, y0 - 12, 18, 14);
    });
    ctx.fillStyle = '#8b95a7';
    ctx.fillText('0', x0 + 58, y0 + 14);
    ctx.fillText('1', x0 + 60 + stops.length * 18 - 6, y0 + 14);
  });
}

// 复核面板：逐顶点权重和状态条
export function drawSumStrip(ctx, editor) {
  const sums = editor.project.model.values.map((row) => row.reduce((s, w) => s + w, 0));
  const w = ctx.canvas.width;
  const cell = w / sums.length;
  ctx.clearRect(0, 0, w, ctx.canvas.height);
  sums.forEach((s, v) => {
    const err = Math.abs(s - 1);
    ctx.fillStyle = err < 1e-9 ? '#35d07f' : '#ff5d5d';
    ctx.fillRect(v * cell, 4, Math.max(1, cell - 1), 14);
  });
  ctx.fillStyle = '#d8dee9';
  ctx.font = '12px sans-serif';
  ctx.fillText('逐顶点权重和（绿=稳定为 1）', 8, 34);
}
