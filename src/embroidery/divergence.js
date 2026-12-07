// 分歧留存：网格简化使两个邻近衣褶交换屏幕顺序后，
// 「刺绣跟着像素走」与「按裁片排」得到不再相同的结果。
// 编辑器把这一次运行完整留存进工程（可序列化回读），纸偶动画师可凭记录独立复验。

import { createProject } from '../project.js';
import { layoutLettering, transformLayout } from './lettering.js';
import { createCutPieces, getCutPiece, stitchesWithinPiece } from './pieces.js';
import {
  createFoldScene,
  simplifyFoldScene,
  candidatesAt,
  blockingFoldAt,
  attributeStitchesToTopFold,
  classifyStitchesByFolds,
  pairOrder,
} from './folds.js';
import { deformedPositions } from '../skinning.js';
import { reviewEmbroidery, reviewCutPieceArtifact } from './review.js';
import { buildCutPieceArtifact } from './delivery.js';
import { artifactToSvg } from './svg.js';
import { ensureEmbroideryState } from './placement.js';

export const DIVERGENCE_RECORD_FORMAT = 'paper-puppet-divergent-run/1';
export const CANONICAL_POINT = { x: 200, y: 120 }; // 两邻褶（c3/c5）正中，简化后同时被两褶带覆盖

// 被留存的「结果不再相同的那一次」是标准化对照运行：
// 固定字样/正翻参照/旋转，保证像素跟随必跨褶背、裁片排必在正面；
// 操作者在面板上的自定义字样/正翻/旋转由「剪下的带字衣片」成件另行判定。
export const CANONICAL_SCENARIO_PATCH = {
  text: 'PAPER',
  pieceId: 'piece-main',
  rotationDeg: 0,
  reference: 'front',
  stitchHeight: 14,
};

function cloneStitches(stitches) {
  return stitches.map((s) => ({ a: { ...s.a }, b: { ...s.b }, char: s.char }));
}

function orderSummary(scene) {
  return {
    stack: scene.stack.slice(),
    pair: pairOrder(scene),
    topPairFold: scene.stack[Math.min(scene.stack.indexOf('fold-c3'), scene.stack.indexOf('fold-c5'))],
  };
}

/**
 * 运行一次完整对照场景（不写入工程）。
 * 若调用方传入 project，则沿用其字样/参照/旋转；否则用标准样例工程。
 */
export function runDivergenceScenario(project = createProject(), options = {}) {
  const work = project;
  ensureEmbroideryState(work);
  const e = work.embroidery;
  const patch = options.patch
    ? { ...CANONICAL_SCENARIO_PATCH, ...options.patch }
    : options.useProjectPatch
      ? { ...e.patch }
      : { ...CANONICAL_SCENARIO_PATCH };
  const point = options.point || CANONICAL_POINT;

  const positions = deformedPositions(work.mesh, work.chain, work.model);
  const pieces = createCutPieces(work.mesh);
  const mainPiece = getCutPiece(pieces, patch.pieceId) || getCutPiece(pieces, 'piece-main');

  // —— 简化前：原始网格顺序，指针遮挡者为乙褶 c5 ——
  const fullScene = createFoldScene(work, { simplified: false, selectedFoldId: null, stack: null });
  const blockingBefore = blockingFoldAt(fullScene, point, positions)?.id || null;
  const before = orderSummary(fullScene);

  // —— 网格简化：抽掉中间谷底列，两邻褶交换屏幕顺序 ——
  const simplifiedScene = simplifyFoldScene(fullScene);
  const blockingAfter = blockingFoldAt(simplifiedScene, point, positions)?.id || null;
  const after = orderSummary(simplifiedScene);
  const swapOccurred = before.topPairFold !== after.topPairFold;

  // —— 策略一：跟着像素走（针脚直接排在屏幕像素上，锚点为指针点）——
  const pixelLayout = layoutLettering(patch.text, { stitchHeight: patch.stitchHeight || 16 });
  const pixelStitches = transformLayout(pixelLayout, point, patch.rotationDeg || 0, patch.reference || 'front');
  const pixelAttribution = attributeStitchesToTopFold(simplifiedScene, pixelStitches, positions);
  const pixelClassification = classifyStitchesByFolds(simplifiedScene, pixelStitches, 'screen', positions);

  // —— 策略二：按裁片排（字样在主衣片裁片帧内排版，始终属于衣片正面）——
  const pieceLayout = layoutLettering(patch.text, { stitchHeight: patch.stitchHeight || 14 });
  const pieceCenter = mainPiece.center;
  const pieceStitches = transformLayout(pieceLayout, pieceCenter, patch.rotationDeg || 0, patch.reference || 'front');
  const pieceWithin = stitchesWithinPiece(mainPiece, pieceStitches);
  const pieceClassification = classifyStitchesByFolds(simplifiedScene, pieceStitches, 'bind');
  const closureBreak = pieceStitches.some((s) => {
    const xs = [s.a.x, s.b.x];
    return mainPiece.closure === 'left'
      ? Math.min(...xs) <= mainPiece.bounds.minX + 0.5
      : mainPiece.closure === 'right'
        ? Math.max(...xs) >= mainPiece.bounds.maxX - 0.5
        : false;
  });

  const pixelResult = {
    source: 'pixel',
    frame: 'screen-pixel',
    anchor: { ...point },
    stitchCount: pixelStitches.length,
    stitches: cloneStitches(pixelStitches),
    blockingAtPointerAfterSimplify: blockingAfter,
    topFoldAttribution: pixelAttribution.attributed,
    backFaceHits: pixelAttribution.backFaceHits,
    foldBackCrossings: pixelClassification.backFaceHits,
    crossesIntoFoldBack: pixelAttribution.backFaceHits > 0 || pixelClassification.backFaceHits > 0,
  };

  const pieceResult = {
    source: 'piece',
    frame: 'piece-bind',
    pieceId: mainPiece.id,
    anchor: { ...pieceCenter },
    stitchCount: pieceStitches.length,
    stitches: cloneStitches(pieceStitches),
    withinPiece: pieceWithin.ok,
    outsideCount: pieceWithin.outside.length,
    closureBreak,
    foldOverlaps: pieceClassification.overlapCount,
    backFaceHits: 0, // 裁片帧锚定衣片正面，褶重叠只是渲染遮挡层，不会把针脚改派到褶背面
    keepsTextOnFront: pieceWithin.ok && !closureBreak,
  };

  const divergences = [];
  if (swapOccurred) divergences.push('two-adjacent-folds-swapped-screen-order');
  if (blockingBefore !== blockingAfter) divergences.push(`pointer-blocker-changed:${blockingBefore}->${blockingAfter}`);
  if (pixelResult.crossesIntoFoldBack) divergences.push('pixel-following-crosses-into-fold-back');
  if (pieceResult.keepsTextOnFront) divergences.push('piece-layout-keeps-text-on-piece-front');
  if (!closureBreak) divergences.push('piece-layout-avoids-closure-text-break');
  const coordinatesDiffer =
    JSON.stringify(pixelResult.stitches.map((s) => [s.a.x, s.a.y])) !==
    JSON.stringify(pieceResult.stitches.map((s) => [s.a.x, s.a.y]));
  if (coordinatesDiffer) divergences.push('stitch-coordinate-frames-differ');

  const identical =
    !swapOccurred &&
    blockingBefore === blockingAfter &&
    pixelResult.backFaceHits === 0 &&
    JSON.stringify(pixelResult.stitches) === JSON.stringify(pieceResult.stitches);

  const record = {
    format: DIVERGENCE_RECORD_FORMAT,
    label: '网格简化后邻近衣褶交换屏幕顺序：像素跟随 vs 裁片排料，结果不再相同',
    text: patch.text,
    reference: patch.reference || 'front',
    rotationDeg: patch.rotationDeg || 0,
    point: { ...point },
    foldPair: ['fold-c3', 'fold-c5'],
    orderBefore: before,
    orderAfter: after,
    blockingBefore,
    blockingAfter,
    swapOccurred,
    candidatesAtPointAfter: candidatesAt(simplifiedScene, point, positions).map((c) => ({
      foldId: c.fold.id,
      distance: c.distance,
    })),
    pixel: pixelResult,
    piece: pieceResult,
    divergences,
    identical,
  };

  // 两个复核时机：编辑器内复核 + 由对照记录重建的成件交付复核
  const editorReview = reviewEmbroidery(work);
  let deliveryReview = null;
  try {
    const artifact = buildCutPieceArtifact(work);
    const svg = artifactToSvg(artifact);
    deliveryReview = reviewCutPieceArtifact({ ...artifact, svg, json: JSON.stringify(artifact) });
  } catch (err) {
    deliveryReview = { pass: false, error: err.message, checks: [] };
  }
  record.reviews = {
    editor: { pass: editorReview.pass, checked: editorReview.checks.length },
    delivery: { pass: Boolean(deliveryReview?.pass), checked: deliveryReview?.checks?.length || 0 },
  };

  return record;
}

// 仅当这一次结果确实不再相同时才留存进工程；相同则返回 preserved:false
export function captureDivergentRun(project, options = {}) {
  const record = runDivergenceScenario(project, options);
  if (record.identical) {
    return { preserved: false, reason: 'results-identical', record };
  }
  project.embroidery.divergentRun = record;
  project.embroidery.runSequence = (project.embroidery.runSequence || 0) + 1;
  record.sequence = project.embroidery.runSequence;
  return { preserved: true, record, sequence: record.sequence };
}

// 纸偶动画师对留存记录做独立复验（只依赖记录自身数据，可跨会话/跨工程）
export function reverifyDivergentRecord(record) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

  add('记录格式为分歧运行', record?.format === DIVERGENCE_RECORD_FORMAT, record?.format);
  add('留存的是结果不再相同的那一次', record?.identical === false, `identical=${record?.identical}`);
  add('两个邻近衣褶交换了屏幕顺序', record?.swapOccurred === true, `${record?.orderBefore?.topPairFold} -> ${record?.orderAfter?.topPairFold}`);
  add('指针遮挡衣褶随换序改变', record?.blockingBefore !== record?.blockingAfter, `${record?.blockingBefore} -> ${record?.blockingAfter}`);
  add('像素跟随针脚跨进衣褶背面', (record?.pixel?.backFaceHits || 0) > 0 || record?.pixel?.foldBackCrossings > 0, `backHits=${record?.pixel?.backFaceHits}`);
  add('裁片排针全部在割片轮廓内', record?.piece?.withinPiece === true, `outside=${record?.piece?.outsideCount}`);
  add('裁片排未在扣合处断字', record?.piece?.closureBreak === false, `closureBreak=${record?.piece?.closureBreak}`);
  add('两种策略都产出了绣线', (record?.pixel?.stitchCount || 0) > 0 && (record?.piece?.stitchCount || 0) > 0, `${record?.pixel?.stitchCount}/${record?.piece?.stitchCount}`);
  add('字样原文在记录中可回读', typeof record?.text === 'string' && record.text.length > 0, JSON.stringify(record?.text));
  add('两个复核时机均有结论', record?.reviews?.editor?.pass === true && record?.reviews?.delivery?.pass === true, JSON.stringify(record?.reviews));

  return { pass: checks.every((c) => c.ok), checks };
}

export const preserveDivergentRun = captureDivergentRun;
export const saveDivergentRun = captureDivergentRun;
export const reverifyRun = reverifyDivergentRecord;
