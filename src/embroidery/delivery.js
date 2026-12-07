// 真实交付：以「剪下的带字衣片」为最终判定物。
// 无论编辑器内是哪种来源，交付成件一律按裁片帧重建针脚（字样留在衣片正面），
// 并附带操作者选择（选中的遮挡衣褶、印花正翻参照、旋转角）与几何校验。

import { layoutLettering, transformLayout } from './lettering.js';
import {
  createCutPieces,
  getCutPiece,
  stitchesWithinPiece,
} from './pieces.js';
import { ensureEmbroideryState, mapBindPointToScreen } from './placement.js';
import { FOLD_DEFS } from './folds.js';
import { deformedPositions } from '../skinning.js';
import { artifactToSvg } from './svg.js';

export const CUT_PIECE_FORMAT = 'paper-puppet-cut-piece/1';

// 以剪下的带字衣片判定操作者的选择是否成立
export function evaluateOperatorChoice(project, artifact) {
  const reasons = [];
  const patch = project.embroidery?.patch;
  if (!artifact.text) reasons.push('缺少字样');
  if (!artifact.pieceId) reasons.push('未指定裁片');
  if (!['front', 'back'].includes(artifact.printReference)) reasons.push('印花正翻参照非法');
  if (!artifact.checks?.withinPiece) reasons.push(`针脚越出割片轮廓（${artifact.checks?.outsideCount || 0} 个端点）`);
  if (artifact.checks?.closureBreak) reasons.push('字样在扣合处断字/越边');
  if (patch?.foldId) {
    const foldDef = FOLD_DEFS.find((f) => f.id === patch.foldId);
    if (foldDef && foldDef.pieceId !== artifact.pieceId) {
      reasons.push(`所选衣褶 ${patch.foldId} 不属于裁片 ${artifact.pieceId}`);
    }
  }
  return { accepted: reasons.length === 0, reasons };
}

/**
 * 构建剪下的带字衣片成件（纯数据，可 JSON 序列化回读）。
 * @param {object} project 工程
 * @param {object} options { pieceId?, usePose=true }
 */
export function buildCutPieceArtifact(project, options = {}) {
  ensureEmbroideryState(project);
  const patch = project.embroidery.patch;
  const pieces = createCutPieces(project.mesh);
  const piece = getCutPiece(pieces, options.pieceId || patch.pieceId) || pieces[1];

  // 成件始终以裁片帧排版：用当前字样/针高/中心/旋转/正翻参照重算
  const layout = layoutLettering(patch.text, { stitchHeight: patch.stitchHeight });
  let center = { ...patch.anchor };
  if (!pieceContainsPointSafe(piece, center)) {
    center = { ...piece.center };
  }
  const stitches = transformLayout(layout, center, patch.rotationDeg, patch.reference)
    .map((s) => ({ a: { ...s.a }, b: { ...s.b }, char: s.char }));

  const within = stitchesWithinPiece(piece, stitches);
  const closureBreak = stitches.some((s) => {
    const xs = [s.a.x, s.b.x];
    if (piece.closure === 'left') return Math.min(...xs) <= piece.bounds.minX + 0.5;
    if (piece.closure === 'right') return Math.max(...xs) >= piece.bounds.maxX - 0.5;
    return false;
  });

  let previewStitches = stitches;
  if (options.usePose !== false) {
    const positions = deformedPositions(project.mesh, project.chain, project.model);
    previewStitches = stitches.map((s) => ({
      char: s.char,
      a: mapBindPointToScreen(project.mesh, positions, s.a),
      b: mapBindPointToScreen(project.mesh, positions, s.b),
    }));
  }

  const artifact = {
    format: CUT_PIECE_FORMAT,
    sequence: project.embroidery.runSequence || 0,
    pieceId: piece.id,
    pieceName: piece.name,
    note: piece.note,
    text: patch.text,
    threadColor: patch.threadColor,
    printReference: patch.reference,
    rotationDeg: patch.rotationDeg,
    placementSource: patch.source,
    foldId: patch.foldId || null,
    anchor: center,
    bounds: { ...piece.bounds },
    outline: piece.outline.map((p) => ({ x: p.x, y: p.y })),
    closureSegments: piece.closureSegments.map((seg) => ({
      side: seg.side,
      column: seg.column,
      points: seg.points.map((p) => ({ x: p.x, y: p.y })),
    })),
    stitches,
    previewStitches,
    checks: {
      stitchCount: stitches.length,
      withinPiece: within.ok,
      outsideCount: within.outside.length,
      outside: within.outside,
      closureBreak,
    },
    operatorChoice: {
      text: patch.text,
      pieceId: piece.id,
      pieceName: piece.name,
      foldId: patch.foldId || null,
      reference: patch.reference,
      rotationDeg: patch.rotationDeg,
      source: patch.source,
      judgedBy: 'cut-text-bearing-piece',
    },
  };

  const verdict = evaluateOperatorChoice(project, artifact);
  artifact.choiceAccepted = verdict.accepted;
  artifact.choiceReasons = verdict.reasons;
  return artifact;
}

function pieceContainsPointSafe(piece, p) {
  // 局部引入避免循环依赖味道；直接用 pieces 模块的判定
  return piece.outline.length >= 3 && pointInOutlineLocal(p, piece.outline);
}

function pointInOutlineLocal(p, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-12) + a.x) inside = !inside;
  }
  return inside;
}

// 真实交付包：成件数据 + SVG + JSON 两个可落盘文件
export function deliverCutPiece(project, options = {}) {
  const artifact = buildCutPieceArtifact(project, options);
  const svg = artifactToSvg(artifact, options.svg || {});
  const json = JSON.stringify(artifact, null, 2);
  return {
    artifact,
    svg,
    json,
    files: {
      'cut-text-piece.json': json,
      'cut-text-piece.svg': svg,
    },
  };
}

export const viewCutPiece = buildCutPieceArtifact;
export const exportCutPiece = deliverCutPiece;
