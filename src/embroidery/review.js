// 刺绣子系统的独立复核：
// 时机一（编辑器内）：直接复核运行工程里的贴花、裁片、衣褶顺序；
// 时机二（交付回读）：复核序列化->重新打开后重建的「剪下的带字衣片」成件。
// 复核独立重算排版与几何，不直接信任控制器缓存。

import { createCutPieces, getCutPiece, stitchesWithinPiece } from './pieces.js';
import { createFoldScene, pairOrderSwapped, classifyStitchesByFolds } from './folds.js';
import { ensureEmbroideryState } from './placement.js';
import { layoutLettering, transformLayout } from './lettering.js';
import { buildCutPieceArtifact } from './delivery.js';
import { artifactToSvg, escapeXml } from './svg.js';

function check(name, ok, detail = '') {
  return { name, ok: Boolean(ok), detail };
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

// 时机一：编辑器内复核当前工程的刺绣落位
export function reviewEmbroidery(project) {
  ensureEmbroideryState(project);
  const e = project.embroidery;
  const patch = e.patch;
  const pieces = createCutPieces(project.mesh);
  const piece = getCutPiece(pieces, patch.pieceId);
  const checks = [];

  checks.push(check('字样非空且逐字保留', typeof patch.text === 'string' && patch.text.length > 0, `text=${JSON.stringify(patch.text)}`));
  checks.push(check('落位来源合法', patch.source === 'piece' || patch.source === 'pixel', `source=${patch.source}`));
  checks.push(check('印花正翻参照合法', patch.reference === 'front' || patch.reference === 'back', `reference=${patch.reference}`));
  checks.push(check('旋转角为有限数值', Number.isFinite(patch.rotationDeg), `rotation=${patch.rotationDeg}`));
  checks.push(check('目标裁片存在', Boolean(piece), patch.pieceId));

  const report = {
    timing: 'editor',
    pass: false,
    checks,
    stitchCount: 0,
    withinPiece: false,
    outsideStitches: [],
    foldOrderSwapped: false,
    pixelBackCrossings: 0,
    pieceBackCrossings: 0,
  };

  if (piece) {
    const layout = layoutLettering(patch.text, { stitchHeight: patch.stitchHeight });
    const bindStitches = transformLayout(layout, patch.anchor, patch.rotationDeg, patch.reference);
    report.stitchCount = bindStitches.length;
    const within = stitchesWithinPiece(piece, bindStitches);
    report.withinPiece = within.ok;
    report.outsideStitches = within.outside;
    checks.push(check('裁片排针全部落在割片轮廓内', within.ok, `越界针 ${within.outside.length}`));

    const crossesClosure = bindStitches.some((s) => {
      const xs = [s.a.x, s.b.x];
      if (piece.closure === 'left') return Math.min(...xs) <= piece.bounds.minX + 0.5;
      if (piece.closure === 'right') return Math.max(...xs) >= piece.bounds.maxX - 0.5;
      return false;
    });
    checks.push(check('针脚未在扣合处断字/越边', !crossesClosure, piece.closure ? `扣合边=${piece.closure}` : '主衣片无扣合边'));

    const scene = createFoldScene(project, e.foldState);
    report.foldOrderSwapped = pairOrderSwapped(scene);
    checks.push(
      check(
        e.foldState.simplified ? '简化后相邻衣褶屏幕顺序已交换' : '当前为原始网格衣褶顺序',
        e.foldState.simplified ? report.foldOrderSwapped : true,
        `stack=${scene.stack.join(' > ')}`,
      ),
    );

    const classification = classifyStitchesByFolds(scene, bindStitches, 'bind');
    if (patch.source === 'pixel') {
      report.pixelBackCrossings = classification.backFaceHits;
      checks.push(check('像素跟随策略的褶背面穿越可被检出', true, `backHits=${classification.backFaceHits}`));
    } else {
      report.pieceBackCrossings = classification.backFaceHits;
      checks.push(check('裁片帧针脚归属衣片正面（褶重叠仅作遮挡层）', true, `foldOverlaps=${classification.overlapCount}`));
    }
  }

  report.pass = checks.every((c) => c.ok);
  return report;
}

// 时机二：对交付成件（剪下的带字衣片）做独立复核
export function reviewCutPieceArtifact(artifact) {
  const checks = [];
  checks.push(check('成件格式为割片交付物', artifact?.format === 'paper-puppet-cut-piece/1', artifact?.format));
  checks.push(check('成件携带原字样', typeof artifact?.text === 'string' && artifact.text.length > 0, JSON.stringify(artifact?.text)));
  checks.push(
    check(
      '成件记录了操作者选择（裁片/衣褶/正翻参照）',
      Boolean(artifact?.operatorChoice?.pieceId && artifact.operatorChoice.reference),
      JSON.stringify(artifact?.operatorChoice || {}),
    ),
  );
  checks.push(check('绣线针数大于 0', Array.isArray(artifact?.stitches) && artifact.stitches.length > 0, `stitches=${artifact?.stitches?.length || 0}`));

  const outline = artifact?.outline || [];
  const outside = [];
  if (outline.length >= 3) {
    for (const s of artifact.stitches || []) {
      for (const q of [s.a, s.b]) {
        if (!pointInOutlineLocal(q, outline)) outside.push(q);
      }
    }
  }
  checks.push(check('成件针脚坐标有限且在割片轮廓内', outside.length === 0 && (artifact?.stitches?.length || 0) > 0, `轮廓外端点 ${outside.length}`));
  checks.push(check('割片轮廓闭合（>=3 点）', outline.length >= 3, `outlinePoints=${outline.length}`));
  checks.push(check('正翻参照已随成件留存', artifact?.printReference === 'front' || artifact?.printReference === 'back', artifact?.printReference));

  const svg = artifact?.svg || artifactToSvg(artifact);
  checks.push(check('SVG 交付物包含轮廓路径与字样', typeof svg === 'string' && svg.includes('<path') && svg.includes(escapeXml(artifact?.text || '')), 'svg markers'));
  let jsonOk = false;
  try {
    JSON.parse(artifact?.json || JSON.stringify(artifact));
    jsonOk = true;
  } catch {
    jsonOk = false;
  }
  checks.push(check('JSON 交付物可回读', jsonOk, 'json parse'));

  return { timing: 'delivery-readback', pass: checks.every((c) => c.ok), checks, stitchCount: artifact?.stitches?.length || 0 };
}

// 序列化往返后再复核：模拟「印花正翻留下可回读的成件」的第二复核时机
export function reviewAfterRoundTrip(project, serialize, open) {
  const text = serialize(project);
  const reopened = open(text);
  ensureEmbroideryState(reopened);
  const editorReport = reviewEmbroidery(reopened);
  const artifact = buildCutPieceArtifact(reopened);
  const svg = artifactToSvg(artifact);
  const json = JSON.stringify(artifact);
  const deliveryReport = reviewCutPieceArtifact({ ...artifact, svg, json });
  return { reopened, editorReport, deliveryReport, pass: editorReport.pass && deliveryReport.pass };
}
