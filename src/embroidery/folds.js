// 衣褶模型：相邻褶裥在网格简化后交换屏幕叠放顺序，进而挡住指针输入。
// 纯几何/纯数据模块，不依赖 DOM 与 canvas，编辑器与真实交付共用同一套判定。

import { distToSegment } from '../math2d.js';
import { COLS } from './pieces.js';

// 褶裥登记：column 为网格列；depth 为简化重排时的进深层（大者靠前/后画在上）；
// frontSide 表示褶脊哪一侧是衣片正面（+1 右侧，-1 左侧），另一侧即褶的背面。
export const FOLD_DEFS = [
  { id: 'fold-c1', name: '外褶·c1', column: 1, depth: 1, frontSide: 1, bandWidth: 11, pieceId: 'piece-left' },
  { id: 'fold-c3', name: '邻近衣褶·甲', column: 3, depth: 3, frontSide: 1, bandWidth: 22, pieceId: 'piece-main', pairRole: 'A' },
  { id: 'fold-c5', name: '邻近衣褶·乙', column: 5, depth: 2, frontSide: -1, bandWidth: 22, pieceId: 'piece-main', pairRole: 'B' },
  { id: 'fold-c7', name: '外褶·c7', column: 7, depth: 0, frontSide: -1, bandWidth: 11, pieceId: 'piece-right' },
];

export const ADJACENT_PAIR = ['fold-c3', 'fold-c5'];

export function foldVertexIds(fold) {
  return Array.from({ length: 7 }, (_, r) => r * COLS + fold.column);
}

export function foldBindPolyline(fold, mesh) {
  return foldVertexIds(fold).map((v) => ({ ...mesh.vertices[v] }));
}

export function foldScreenPolyline(fold, positions) {
  return foldVertexIds(fold).map((v) => ({ ...positions[v] }));
}

// stack 语义：从最上层（指针优先命中）到最下层的 fold id 顺序
export function fullGridStack(folds) {
  return folds.slice().sort((a, b) => b.column - a.column).map((f) => f.id);
}

// 网格简化（抽掉两邻褶之间的谷底列 c4、按进深重新登记）后的屏幕叠放序
export function simplifiedGridStack(folds) {
  return folds
    .slice()
    .sort((a, b) => b.depth - a.depth || b.column - a.column)
    .map((f) => f.id);
}

export function createFoldScene(project, foldState) {
  const mesh = project.mesh;
  const state = foldState || project.embroidery?.foldState || {};
  const folds = FOLD_DEFS.map((def) => ({
    ...def,
    ridgeBind: foldBindPolyline(def, mesh),
  }));
  const simplified = Boolean(state.simplified);
  const stack =
    Array.isArray(state.stack) && state.stack.length === folds.length
      ? state.stack.slice()
      : simplified
        ? simplifiedGridStack(folds)
        : fullGridStack(folds);
  return {
    folds,
    byId: Object.fromEntries(folds.map((f) => [f.id, f])),
    pairIds: ADJACENT_PAIR.slice(),
    simplified,
    selectedFoldId: state.selectedFoldId || null,
    stack,
  };
}

export function getFold(scene, foldId) {
  return scene.byId[foldId] || null;
}

// 简化：返回新场景，相邻两褶的屏幕顺序发生交换（乙在上 -> 甲在上）
export function simplifyFoldScene(scene) {
  const stack = simplifiedGridStack(scene.folds);
  return { ...scene, simplified: true, stack: stack.slice(), selectedFoldId: scene.selectedFoldId };
}

// 恢复原始 9 列网格的登记顺序
export function restoreFullFoldScene(scene) {
  const stack = fullGridStack(scene.folds);
  return { ...scene, simplified: false, stack: stack.slice(), selectedFoldId: scene.selectedFoldId };
}

export function pairOrder(scene) {
  const [a, b] = scene.pairIds;
  return {
    A: scene.stack.indexOf(a),
    B: scene.stack.indexOf(b),
    // index 越小越靠上（越先挡住指针）
    top: scene.stack[Math.min(scene.stack.indexOf(a), scene.stack.indexOf(b))],
  };
}

// 两个邻近衣褶是否已交换屏幕顺序
export function pairOrderSwapped(scene) {
  const before = { A: scene.stack.indexOf('fold-c3'), B: scene.stack.indexOf('fold-c5') };
  // 原始顺序：乙(c5, 列大) 在上；简化后：甲(depth 大) 在上
  const fullTop = 'fold-c5';
  const simplifiedTop = 'fold-c3';
  const topId = scene.stack[Math.min(before.A, before.B)];
  return scene.simplified ? topId === simplifiedTop : topId === fullTop;
}

export function distanceToPolyline(p, polyline) {
  let best = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    best = Math.min(best, distToSegment(p, polyline[i], polyline[i + 1]));
  }
  return best;
}

// 指针下所有处于褶裥带内的衣褶，按当前屏幕叠放序（上层优先）排序
export function candidatesAt(scene, point, positions, opts = {}) {
  const candidates = [];
  for (const fold of scene.folds) {
    const ridge = positions ? foldScreenPolyline(fold, positions) : fold.ridgeBind;
    const distance = distanceToPolyline(point, ridge);
    const width = opts.bandWidth ?? fold.bandWidth;
    if (distance <= width) {
      candidates.push({ fold, distance, stackIndex: scene.stack.indexOf(fold.id) });
    }
  }
  candidates.sort((a, b) => a.stackIndex - b.stackIndex || a.distance - b.distance);
  return candidates;
}

// 自动判定挡住指针的最上层衣褶
export function blockingFoldAt(scene, point, positions, opts) {
  const candidates = candidatesAt(scene, point, positions, opts);
  return candidates[0]?.fold || null;
}

/**
 * 解析一次指针输入：
 * - candidates：指针压住的全部衣褶（含“挡住指针”的上层褶）
 * - blocking：当前屏幕顺序下真正截获输入的衣褶
 * - selected：操作者在图形窗口显式选中的衣褶（可越过遮挡选到下层）
 * - target：落位实际采用的衣褶 = 显式选择优先，否则为遮挡者
 */
export function resolvePointer(scene, point, positions, opts) {
  const candidates = candidatesAt(scene, point, positions, opts);
  const blocking = candidates[0]?.fold || null;
  const selected = scene.selectedFoldId ? candidates.find((c) => c.fold.id === scene.selectedFoldId)?.fold || null : null;
  const target = selected || blocking;
  return { candidates, blocking, selected, target };
}

// 点相对于褶脊有向折线（自上而下）的侧别：+1 右侧，-1 左侧，0 在脊上
export function foldSideAt(fold, p, polyline) {
  const a = polyline[0];
  const b = polyline[polyline.length - 1];
  const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
  if (Math.abs(cross) < 1e-9) return 0;
  return cross > 0 ? 1 : -1;
}

// 判定一个点落在某褶的正面还是背面（仅在褶裥带内有意义）
export function foldFaceAt(fold, p, polyline) {
  const ridge = polyline || fold.ridgeBind;
  const distance = distanceToPolyline(p, ridge);
  if (distance > fold.bandWidth + 1e-6) return { face: null, side: null, distance };
  const side = foldSideAt(fold, p, ridge);
  if (side === 0) return { face: 'ridge', side, distance };
  return { face: side === fold.frontSide ? 'front' : 'back', side, distance };
}

function segmentSamples(a, b) {
  return [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, b];
}

/**
 * 把一组针线段放到衣褶场景里做面归属判定。
 * 返回每个针段命中的褶面，以及跨进褶背面的针数（像素跟随策略的典型故障）。
 */
export function classifyStitchesByFolds(scene, stitches, coordinates = 'bind', positions = null) {
  const perStitch = [];
  const backCrossings = [];
  const layerOverlaps = [];
  stitches.forEach((s, i) => {
    const hits = [];
    for (const fold of scene.folds) {
      const ridge = coordinates === 'screen' && positions ? foldScreenPolyline(fold, positions) : fold.ridgeBind;
      const sampleFaces = segmentSamples(s.a, s.b).map((p) => foldFaceAt(fold, p, ridge));
      const faces = sampleFaces.map((f) => f.face).filter(Boolean);
      if (faces.length === 0) continue;
      const hasBack = faces.includes('back');
      const hasFront = faces.includes('front');
      hits.push({ foldId: fold.id, faces, hasBack, hasFront });
      if (hasBack) {
        backCrossings.push({ stitch: i, foldId: fold.id });
      } else {
        layerOverlaps.push({ stitch: i, foldId: fold.id });
      }
    }
    perStitch.push({ stitch: i, hits });
  });
  return {
    perStitch,
    backCrossings,
    layerOverlaps,
    backFaceHits: backCrossings.length,
    overlapCount: layerOverlaps.length,
  };
}

// 按当前屏幕叠放序，为每个针点归属“最上层且压住该点”的褶（像素跟随的归因方式）
export function attributeStitchesToTopFold(scene, stitches, positions) {
  const attributed = [];
  let backFaceHits = 0;
  stitches.forEach((s, i) => {
    const samples = segmentSamples(s.a, s.b);
    let owner = null;
    for (const p of samples) {
      const candidates = candidatesAt(scene, p, positions);
      if (candidates.length) {
        const top = candidates[0].fold;
        const ridge = foldScreenPolyline(top, positions);
        const face = foldFaceAt(top, p, ridge);
        owner = { stitch: i, foldId: top.id, face: face.face };
        if (face.face === 'back') backFaceHits++;
        break;
      }
    }
    attributed.push(owner);
  });
  return { attributed, backFaceHits };
}
