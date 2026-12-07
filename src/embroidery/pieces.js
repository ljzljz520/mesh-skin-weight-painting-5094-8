// 裁片模型：把 9x7 软布披风网格沿裁剪线分成若干裁片。
// 左右两列（c=0 / c=8）是扣合处接缝；c=2 / c=6 是内部裁剪/拼缝界线。
// 刺绣字样只能落在某一裁片的正面范围内，跨整片排字会在扣合处断字。

import { vec } from '../math2d.js';

export const COLS = 9;
export const ROWS = 7;

// 裁片定义：列区间 [colStart, colEnd] 共享边界列
export const CUT_PIECE_DEFS = [
  {
    id: 'piece-left',
    name: '左前扣合裁片',
    colStart: 0,
    colEnd: 2,
    closure: 'left',
    note: '含左侧扣合边（接缝 c0）',
  },
  {
    id: 'piece-main',
    name: '主衣片（带字刺绣片）',
    colStart: 2,
    colEnd: 6,
    closure: null,
    note: '含相邻衣褶甲(c3)、乙(c5)，刺绣贴花落位片',
  },
  {
    id: 'piece-right',
    name: '右前扣合裁片',
    colStart: 6,
    colEnd: 8,
    closure: 'right',
    note: '含右侧扣合边（接缝 c8）',
  },
];

export function vertexColumn(v) {
  return v % COLS;
}

export function pointInPolygon(p, polygon, eps = 1e-9) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const intersect =
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-12) + a.x;
    if (intersect) inside = !inside;
  }
  // 边界也算在内
  for (const q of polygon) {
    if (Math.abs(q.x - p.x) <= eps && Math.abs(q.y - p.y) <= eps) return true;
  }
  return inside;
}

function distToSegmentPoint(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return Math.hypot(p.x - cx, p.y - cy);
}

export function distanceToOutline(p, outline) {
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    best = Math.min(best, distToSegmentPoint(p, a, b));
  }
  return best;
}

// 由网格与裁片定义构造完整裁片对象（轮廓为绑定姿态坐标）
export function createCutPiece(mesh, def) {
  const { colStart, colEnd } = def;
  const columns = [];
  for (let c = colStart; c <= colEnd; c++) columns.push(c);

  const vertexIds = [];
  for (let r = 0; r < ROWS; r++) {
    for (const c of columns) vertexIds.push(r * COLS + c);
  }

  const triangleIds = [];
  const triangles = [];
  mesh.triangles.forEach((tri, t) => {
    const cols = tri.map(vertexColumn);
    if (cols.every((c) => c >= colStart && c <= colEnd)) {
      triangleIds.push(t);
      triangles.push(tri.slice());
    }
  });

  // 外轮廓：顶行左->右，右列上->下，底行右->左，左列下->上
  const outline = [];
  for (let c = colStart; c <= colEnd; c++) outline.push({ ...mesh.vertices[0 * COLS + c] });
  for (let r = 1; r < ROWS; r++) outline.push({ ...mesh.vertices[r * COLS + colEnd] });
  for (let c = colEnd - 1; c >= colStart; c--) outline.push({ ...mesh.vertices[(ROWS - 1) * COLS + c] });
  for (let r = ROWS - 2; r >= 1; r--) outline.push({ ...mesh.vertices[r * COLS + colStart] });

  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const bounds = {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };

  // 扣合边（与网格接缝列重合的轮廓边），逐条给出折线点
  const closureSegments = [];
  if (def.closure === 'left') {
    closureSegments.push({
      side: 'left',
      column: colStart,
      points: Array.from({ length: ROWS }, (_, r) => ({ ...mesh.vertices[r * COLS + colStart] })),
    });
  }
  if (def.closure === 'right') {
    closureSegments.push({
      side: 'right',
      column: colEnd,
      points: Array.from({ length: ROWS }, (_, r) => ({ ...mesh.vertices[r * COLS + colEnd] })),
    });
  }

  const center = vec(
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
  );

  return {
    id: def.id,
    name: def.name,
    note: def.note,
    colStart,
    colEnd,
    closure: def.closure,
    columns,
    vertexIds,
    triangleIds,
    triangles,
    outline,
    bounds,
    center,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY,
    closureSegments,
  };
}

export function createCutPieces(mesh, defs = CUT_PIECE_DEFS) {
  return defs.map((def) => createCutPiece(mesh, def));
}

export function getCutPiece(pieces, pieceId) {
  return pieces.find((p) => p.id === pieceId) || null;
}

// 裁片局部 UV（u 沿列从 colStart 到 colEnd，v 沿行从上到下）-> 绑定坐标
export function piecePoint(piece, u, v) {
  return vec(
    piece.bounds.minX + (piece.bounds.maxX - piece.bounds.minX) * u,
    piece.bounds.minY + (piece.bounds.maxY - piece.bounds.minY) * v,
  );
}

export function bindToPieceUV(piece, p) {
  return {
    u: (p.x - piece.bounds.minX) / (piece.bounds.maxX - piece.bounds.minX),
    v: (p.y - piece.bounds.minY) / (piece.bounds.maxY - piece.bounds.minY),
  };
}

export function pieceContainsPoint(piece, p, tol = 1e-6) {
  return pointInPolygon(p, piece.outline, tol);
}

export function findPieceAtPoint(pieces, p) {
  return pieces.find((piece) => pieceContainsPoint(piece, p)) || null;
}

// 针线段是否整体落在裁片轮廓内（端点 + 中点）
export function stitchesWithinPiece(piece, stitches, tol = 0.75) {
  const outside = [];
  stitches.forEach((s, i) => {
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    for (const [label, q] of [['a', s.a], ['b', s.b], ['mid', mid]]) {
      if (!pieceContainsPoint(piece, q, tol)) {
        outside.push({ stitch: i, endpoint: label, point: q });
      }
    }
  });
  return { ok: outside.length === 0, outside };
}

// 文字排版包围盒在裁片内的适配缩放：返回建议针高，保证不越界、不跨扣合边
export function fitStitchHeightToPiece(layout, piece, { marginX = 10, marginY = 16 } = {}) {
  const availW = piece.width - marginX * 2;
  const availH = piece.height - marginY * 2;
  const sx = availW / Math.max(layout.width, 1e-6);
  const sy = availH / Math.max(layout.height, 1e-6);
  const factor = Math.min(1, sx, sy);
  return Math.max(4, layout.stitchHeight * factor);
}
