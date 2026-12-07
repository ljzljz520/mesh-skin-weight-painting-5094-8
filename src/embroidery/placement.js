// 刺绣贴花落位引擎 + 编辑器运行时控制器。
// 两种来源：
//   source='pixel'：字样按屏幕像素直接排，针脚固定在像素上，不随裁片/权重走，
//                   简化换序后会被归因到邻近衣褶的背面；
//   source='piece'：字样在裁片局部坐标排版，经裁片->绑定网格->蒙皮姿态映射，
//                   针脚始终属于所选裁片正面，扣合边由裁片轮廓硬边界保护。
// 刺绣操作拥有独立的、按来源（source='embroidery'）隔离的撤销/重做栈，
// 不污染网格权重绘制的历史。

import { layoutLettering, transformLayout } from './lettering.js';
import {
  createCutPieces,
  getCutPiece,
  findPieceAtPoint,
} from './pieces.js';
import {
  createFoldScene,
  resolvePointer,
  simplifyFoldScene,
  restoreFullFoldScene,
  getFold,
} from './folds.js';
import { deformedPositions, } from '../skinning.js';
import { pointInTriangle, barycentric, vec } from '../math2d.js';

export const EMBROIDERY_SOURCE = 'embroidery';
export const PRINT_REFERENCES = ['front', 'back'];

export function defaultPatch() {
  return {
    id: 'emb-patch-1',
    text: 'PAPER',
    source: 'piece',
    pieceId: 'piece-main',
    foldId: null,
    anchor: { x: 200, y: 120 },
    rotationDeg: 0,
    reference: 'front', // 'front'=印花正（衣片正面参照）；'back'=印花翻（翻面镜像参照）
    stitchHeight: 14,
    threadColor: '#e3b341',
  };
}

export function createEmbroideryState() {
  return {
    format: 'paper-puppet-embroidery/1',
    patch: defaultPatch(),
    foldState: { simplified: false, selectedFoldId: null, stack: null, lastPoint: null },
    runSequence: 0,
    divergentRun: null,
  };
}

// 旧工程/最小数据载入时补齐刺绣子系统
export function ensureEmbroideryState(project) {
  if (!project.embroidery || typeof project.embroidery !== 'object') {
    project.embroidery = createEmbroideryState();
    return project.embroidery;
  }
  const e = project.embroidery;
  if (!e.patch) e.patch = defaultPatch();
  else e.patch = { ...defaultPatch(), ...e.patch, anchor: { ...defaultPatch().anchor, ...(e.patch.anchor || {}) } };
  if (!e.foldState) e.foldState = { simplified: false, selectedFoldId: null, stack: null, lastPoint: null };
  if (e.runSequence == null) e.runSequence = 0;
  if (!('divergentRun' in e)) e.divergentRun = null;
  if (!e.format) e.format = 'paper-puppet-embroidery/1';
  return e;
}

export function cloneEmbroideryState(state) {
  return JSON.parse(JSON.stringify(state));
}

// 通用来源作用域历史：每条快照带 source 标记，重做范围限定在该来源内
export function createSourceHistory(source = EMBROIDERY_SOURCE, initial = null) {
  return { source, stack: initial ? [cloneEmbroideryState(initial)] : [], index: initial ? 0 : -1 };
}

function historyPush(history, snapshot) {
  history.stack = history.stack.slice(0, history.index + 1);
  history.stack.push(cloneEmbroideryState(snapshot));
  history.index = history.stack.length - 1;
}

function historyUndo(history, state) {
  if (history.index <= 0) return false;
  history.index--;
  const snap = history.stack[history.index];
  state.patch = JSON.parse(JSON.stringify(snap.patch));
  state.foldState = JSON.parse(JSON.stringify(snap.foldState));
  return true;
}

function historyRedo(history, state) {
  if (history.index >= history.stack.length - 1) return false;
  history.index++;
  const snap = history.stack[history.index];
  state.patch = JSON.parse(JSON.stringify(snap.patch));
  state.foldState = JSON.parse(JSON.stringify(snap.foldState));
  return true;
}

export function createEmbroideryController(project) {
  ensureEmbroideryState(project);
  const pieces = createCutPieces(project.mesh);
  const history = createSourceHistory(EMBROIDERY_SOURCE, project.embroidery);
  // 初始栈顶与当前状态一致（快照只含可撤销的 patch/foldState）
  history.stack = [{
    patch: JSON.parse(JSON.stringify(project.embroidery.patch)),
    foldState: JSON.parse(JSON.stringify(project.embroidery.foldState)),
  }];
  history.index = 0;

  const controller = {
    project,
    history,
    pieces,

    refreshPieces() {
      controller.pieces = createCutPieces(project.mesh);
      return controller.pieces;
    },

    scene() {
      return createFoldScene(project, project.embroidery.foldState);
    },

    positions() {
      return deformedPositions(project.mesh, project.chain, project.model);
    },

    commit() {
      historyPush(history, project.embroidery);
    },

    canUndo() {
      return history.index > 0;
    },

    canRedo() {
      return history.index < history.stack.length - 1;
    },

    undo() {
      return historyUndo(history, project.embroidery);
    },

    redo() {
      return historyRedo(history, project.embroidery);
    },

    setPatch(partial, { commit = true } = {}) {
      Object.assign(project.embroidery.patch, partial);
      if (commit) controller.commit();
      return project.embroidery.patch;
    },

    setText(text, { commit = true } = {}) {
      return controller.setPatch({ text: String(text ?? '') }, { commit });
    },

    setSource(source, { commit = true } = {}) {
      if (source !== 'piece' && source !== 'pixel') throw new Error(`未知落位来源：${source}`);
      return controller.setPatch({ source }, { commit });
    },

    setReference(reference, { commit = true } = {}) {
      if (!PRINT_REFERENCES.includes(reference)) throw new Error(`未知印花参照：${reference}`);
      return controller.setPatch({ reference }, { commit });
    },

    // 调换「印花正翻」参照：正面 <-> 翻面镜像
    swapReference({ commit = true } = {}) {
      const next = project.embroidery.patch.reference === 'front' ? 'back' : 'front';
      controller.setPatch({ reference: next }, { commit });
      return next;
    },

    setRotation(deg, { commit = true } = {}) {
      let d = Number(deg) || 0;
      d = ((d % 360) + 360) % 360;
      return controller.setPatch({ rotationDeg: d }, { commit });
    },

    selectFold(foldId, { commit = true } = {}) {
      const scene = controller.scene();
      if (foldId && !getFold(scene, foldId)) throw new Error(`未知衣褶：${foldId}`);
      project.embroidery.foldState.selectedFoldId = foldId || null;
      if (commit) controller.commit();
      return project.embroidery.foldState.selectedFoldId;
    },

    selectPiece(pieceId, { commit = true } = {}) {
      if (!getCutPiece(controller.pieces, pieceId)) throw new Error(`未知裁片：${pieceId}`);
      return controller.setPatch({ pieceId }, { commit });
    },

    setSimplified(simplified, { commit = true } = {}) {
      const scene = controller.scene();
      const next = simplified ? simplifyFoldScene(scene) : restoreFullFoldScene(scene);
      project.embroidery.foldState.simplified = next.simplified;
      project.embroidery.foldState.stack = next.stack.slice();
      if (commit) controller.commit();
      return next;
    },

    simplifyFolds(opts) {
      return controller.setSimplified(true, opts);
    },

    restoreFolds(opts) {
      return controller.setSimplified(false, opts);
    },

    /**
     * 在网格图形窗口的某个指针点落位贴花。
     * 衣褶遮挡解析顺序：显式选中的衣褶 > 当前最上层遮挡衣褶；
     * 目标裁片优先取指针所在裁片，否则取目标衣褶所属裁片。
     */
    placeAtPoint(point, positions = controller.positions(), opts = {}) {
      const scene = controller.scene();
      const resolved = resolvePointer(scene, point, positions);
      const foldId = opts.foldId ?? project.embroidery.foldState.selectedFoldId ?? resolved.target?.id ?? null;
      const fold = foldId ? getFold(scene, foldId) : null;

      let piece = findPieceAtPoint(controller.pieces, point);
      if (!piece && fold) piece = getCutPiece(controller.pieces, fold.pieceId);
      if (!piece) piece = getCutPiece(controller.pieces, project.embroidery.patch.pieceId) || controller.pieces[1];

      project.embroidery.foldState.lastPoint = { x: point.x, y: point.y };
      project.embroidery.patch.anchor = { x: point.x, y: point.y };
      project.embroidery.patch.foldId = fold ? fold.id : null;
      project.embroidery.patch.pieceId = piece.id;
      if (opts.source) project.embroidery.patch.source = opts.source;
      if (opts.text != null) project.embroidery.patch.text = String(opts.text);
      if (opts.reference) project.embroidery.patch.reference = opts.reference;
      if (opts.rotationDeg != null) project.embroidery.patch.rotationDeg = ((Number(opts.rotationDeg) % 360) + 360) % 360;
      controller.commit();

      return {
        ok: true,
        point: { ...point },
        candidates: resolved.candidates.map((c) => ({ foldId: c.fold.id, distance: c.distance })),
        blocking: resolved.blocking?.id || null,
        selected: resolved.selected?.id || null,
        resolvedFold: fold?.id || null,
        pieceId: piece.id,
        patch: JSON.parse(JSON.stringify(project.embroidery.patch)),
      };
    },

    // 按钮落位：放到当前所选裁片中心
    placeCurrent(positions = controller.positions()) {
      const piece = getCutPiece(controller.pieces, project.embroidery.patch.pieceId) || controller.pieces[1];
      return controller.placeAtPoint(piece.center, positions);
    },

    layout() {
      return layoutLettering(project.embroidery.patch.text, {
        stitchHeight: project.embroidery.patch.stitchHeight,
      });
    },

    // 按当前来源把针脚映射到绑定坐标（piece=裁片帧；pixel=屏幕像素帧）
    bindStitches() {
      const patch = project.embroidery.patch;
      const layout = controller.layout();
      const stitches = transformLayout(layout, patch.anchor, patch.rotationDeg, patch.reference);
      return { layout, stitches, frame: patch.source === 'piece' ? 'piece-bind' : 'screen-pixel' };
    },

    // 绑定坐标 -> 当前姿态屏幕坐标（三角形内重心插值，与渲染三角剖分一致）
    projectToScreen(bindStitches, positions = controller.positions()) {
      const mesh = project.mesh;
      return bindStitches.map((s) => ({
        char: s.char,
        a: mapBindPointToScreen(mesh, positions, s.a),
        b: mapBindPointToScreen(mesh, positions, s.b),
      }));
    },
  };

  return controller;
}

// 任意绑定空间点 -> 当前变形屏幕点：找到包含该点的三角形做重心插值
export function mapBindPointToScreen(mesh, positions, p0) {
  for (const [ia, ib, ic] of mesh.triangles) {
    const a = mesh.vertices[ia];
    const b = mesh.vertices[ib];
    const c = mesh.vertices[ic];
    if (!pointInTriangle(p0, a, b, c, 1e-9)) continue;
    const [l1, l2, l3] = barycentric(p0, a, b, c);
    return vec(
      l1 * positions[ia].x + l2 * positions[ib].x + l3 * positions[ic].x,
      l1 * positions[ia].y + l2 * positions[ib].y + l3 * positions[ic].y,
    );
  }
  // 兜底：最近顶点
  let best = 0;
  let bestD = Infinity;
  mesh.vertices.forEach((q, v) => {
    const d = (q.x - p0.x) ** 2 + (q.y - p0.y) ** 2;
    if (d < bestD) { bestD = d; best = v; }
  });
  return { ...positions[best] };
}

// 纯函数入口：按规格生成贴花 patch（不经过控制器）
export function placeEmbroidery(project, spec = {}) {
  ensureEmbroideryState(project);
  const controller = createEmbroideryController(project);
  const positions = spec.positions || controller.positions();
  const point = spec.point || spec.anchor || getCutPiece(controller.pieces, spec.pieceId)?.center || { x: 200, y: 120 };
  if (spec.text != null) controller.setText(spec.text, { commit: false });
  if (spec.source) controller.setSource(spec.source, { commit: false });
  if (spec.reference) controller.setReference(spec.reference, { commit: false });
  if (spec.rotationDeg != null) controller.setRotation(spec.rotationDeg, { commit: false });
  if (spec.foldId) controller.selectFold(spec.foldId, { commit: false });
  if (spec.pieceId) controller.selectPiece(spec.pieceId, { commit: false });
  if (spec.simplified != null) controller.setSimplified(spec.simplified, { commit: false });
  return controller.placeAtPoint(point, positions, {
    foldId: spec.foldId,
    source: spec.source,
    text: spec.text,
    reference: spec.reference,
    rotationDeg: spec.rotationDeg,
  });
}
