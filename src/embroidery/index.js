// 刺绣贴花落位子系统统一出口：
// 字样排针 / 裁片轮廓 / 衣褶简化换序与指针遮挡 / 正翻参照 /
// 来源作用域重做 / 两次复核时机 / 分歧留存复验 / 剪下的带字衣片交付。

export * from './lettering.js';
export * from './pieces.js';
export * from './folds.js';
export * from './placement.js';
export * from './review.js';
export * from './svg.js';
export * from './delivery.js';
export * from './divergence.js';
export * from './render.js';

// 语义化别名（便于图形入口与测试按任务词汇调用）
export {
  createEmbroideryController as createEmbroideryEditor,
  createEmbroideryController as createPatchController,
  placeEmbroidery as placePatch,
  createEmbroideryState as createPatchState,
  ensureEmbroideryState as ensurePatchState,
} from './placement.js';

export {
  createCutPieces as buildCutPieces,
  createCutPiece as buildCutPiece,
} from './pieces.js';

export {
  createFoldScene as createFoldModel,
  simplifyFoldScene as simplifyFolds,
  restoreFullFoldScene as restoreFolds,
  resolvePointer as resolveFoldPointer,
  blockingFoldAt as pickBlockingFold,
  candidatesAt as foldCandidatesAt,
} from './folds.js';

export {
  buildCutPieceArtifact as cutPieceArtifact,
  deliverCutPiece as deliverCutPieceFiles,
  evaluateOperatorChoice as judgeOperatorChoice,
} from './delivery.js';

export {
  reviewCutPieceArtifact as reviewCutPiece,
  reviewEmbroidery as reviewEmbroideryPlacement,
  reviewAfterRoundTrip as reviewEmbroideryRoundTrip,
} from './review.js';

export {
  runDivergenceScenario as runEmbroideryComparison,
  captureDivergentRun as preserveDivergentRunRecord,
  reverifyDivergentRecord as reverifyPreservedRun,
} from './divergence.js';

export {
  drawCutPiecePreview as drawCutPieceCanvas,
  drawEmbroideryOverlay as drawEmbroideryOnMesh,
  paintArtifactToFramebuffer as paintCutPieceFramebuffer,
} from './render.js';
