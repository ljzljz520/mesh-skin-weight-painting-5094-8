// 软布披风网格：9 列 x 7 行三角化布料，左右两列为接缝顶点
import { vec, distToSegment } from './math2d.js';

export const COLS = 9;
export const ROWS = 7;
export const X0 = 120;
export const X1 = 280;
export const Y0 = 30;
export const Y1 = 230;

export function vertexIndex(r, c) {
  return r * COLS + c;
}

export function isSeamVertex(r, c) {
  return c === 0 || c === COLS - 1;
}

export function createCapeMesh() {
  const vertices = [];
  const seam = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = X0 + (X1 - X0) * (c / (COLS - 1));
      const y = Y0 + (Y1 - Y0) * (r / (ROWS - 1));
      vertices.push(vec(x, y));
      seam.push(isSeamVertex(r, c));
    }
  }

  const triangles = [];
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const tl = vertexIndex(r, c);
      const tr = vertexIndex(r, c + 1);
      const bl = vertexIndex(r + 1, c);
      const br = vertexIndex(r + 1, c + 1);
      triangles.push([tl, tr, bl], [tr, br, bl]);
    }
  }

  const edges = [];
  const seen = new Set();
  for (const [a, b, c] of triangles) {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = u < v ? `${u}-${v}` : `${v}-${u}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push(u < v ? [u, v] : [v, u]);
      }
    }
  }

  return { vertices, triangles, edges, seam, cols: COLS, rows: ROWS };
}

// 绑定姿态权重：按顶点到各骨绑定线段距离的反平方归一化
export function initialWeights(mesh, chain) {
  const nBones = chain.bones.length;
  const weights = mesh.vertices.map((p) => {
    const raw = chain.bones.map((b) => {
      const d = distToSegment(p, b.head, b.tail);
      return 1 / ((d + 1) * (d + 1));
    });
    const sum = raw.reduce((s, v) => s + v, 0);
    return raw.map((v) => v / sum);
  });
  return {
    values: weights,
    locked: mesh.vertices.map(() => new Array(nBones).fill(false)),
  };
}
