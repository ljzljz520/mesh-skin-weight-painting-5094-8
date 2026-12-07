// 场景 15：裁缝刺绣贴花落位接入网格权重绘制图形入口
// 覆盖：裁片轮廓、字样排针、衣褶简化换序与指针遮挡、正翻参照、
// 来源作用域重做、两次复核时机、分歧留存复验、剪下的带字衣片交付回读。
import { test, assert, assertApprox } from './harness.js';
import { createProject, serializeProject, openProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { createFramebuffer, paintedCount } from '../src/framebuffer.js';
import * as Emb from '../src/embroidery.js';
import {
  createEmbroideryController,
  placeEmbroidery,
} from '../src/embroidery/placement.js';
import {
  createCutPieces,
  getCutPiece,
  findPieceAtPoint,
} from '../src/embroidery/pieces.js';
import {
  createFoldScene,
  simplifyFoldScene,
  restoreFullFoldScene,
  resolvePointer,
  blockingFoldAt,
  pairOrderSwapped,
  ADJACENT_PAIR,
} from '../src/embroidery/folds.js';
import { layoutLettering } from '../src/embroidery/lettering.js';
import {
  captureDivergentRun,
  reverifyDivergentRecord,
  runDivergenceScenario,
  CANONICAL_POINT,
} from '../src/embroidery/divergence.js';
import {
  buildCutPieceArtifact,
  deliverCutPiece,
  evaluateOperatorChoice,
} from '../src/embroidery/delivery.js';
import {
  reviewEmbroidery,
  reviewCutPieceArtifact,
  reviewAfterRoundTrip,
} from '../src/embroidery/review.js';
import { artifactToSvg } from '../src/embroidery/svg.js';
import { drawCutPiecePreview, paintArtifactToFramebuffer } from '../src/embroidery/render.js';

const POINT = { x: 200, y: 120 };

export function run() {
  test('桶入口导出任务所需的全部关键函数（含语义别名）', () => {
    for (const name of [
      'createEmbroideryController', 'layoutLettering', 'transformLayout', 'createCutPieces',
      'createFoldScene', 'simplifyFoldScene', 'restoreFullFoldScene', 'resolvePointer',
      'blockingFoldAt', 'captureDivergentRun', 'reverifyDivergentRecord',
      'runDivergenceScenario', 'buildCutPieceArtifact', 'deliverCutPiece',
      'evaluateOperatorChoice', 'reviewEmbroidery', 'reviewCutPieceArtifact',
      'reviewAfterRoundTrip', 'artifactToSvg', 'drawCutPiecePreview',
      'paintArtifactToFramebuffer', 'placeEmbroidery',
      'placePatch', 'simplifyFolds', 'pickBlockingFold', 'preserveDivergentRunRecord',
      'reverifyPreservedRun', 'cutPieceArtifact', 'deliverCutPieceFiles', 'reviewCutPiece',
      'drawEmbroideryOnMesh',
    ]) {
      assert(typeof Emb[name] === 'function', `桶导出 ${name} 是函数`);
    }
  });

  test('工程默认携带刺绣状态，序列化往返后刺绣数据可回读', () => {
    const p = createProject();
    assert(p.embroidery && p.embroidery.patch.text === 'PAPER', 'createProject 初始化刺绣状态');
    const text = serializeProject(p);
    const reopened = openProject(text);
    assert(reopened.embroidery.patch.text === 'PAPER', '刺绣 patch 随工程序列化');
    // 旧格式工程（无 embroidery 字段）打开时自动补齐
    const old = JSON.parse(text);
    delete old.embroidery;
    const normalized = openProject(JSON.stringify(old));
    assert(normalized.embroidery && normalized.embroidery.patch, '旧工程补齐刺绣子系统');
  });

  test('裁片分解：三片、主片含邻褶、左右片带扣合边、轮廓闭合', () => {
    const p = createProject();
    const pieces = createCutPieces(p.mesh);
    assert(pieces.length === 3, '三个裁片');
    const main = getCutPiece(pieces, 'piece-main');
    assert(main.colStart === 2 && main.colEnd === 6, '主衣片列区间 2..6');
    assertApprox(main.width, 80, 1e-9, '主片宽 80px');
    assert(main.outline.length >= 12, '割片轮廓为有序多边形');
    assert(main.closureSegments.length === 0, '主片不含扣合边');
    assert(getCutPiece(pieces, 'piece-left').closureSegments.length === 1, '左片含左扣合边');
    assert(getCutPiece(pieces, 'piece-right').closureSegments.length === 1, '右片含右扣合边');
    assert(findPieceAtPoint(pieces, POINT)?.id === 'piece-main', '规范指针点落在主衣片');
  });

  test('字样排版为确定性短针，旋转与正翻参照改变针脚坐标', () => {
    const a = layoutLettering('PAPER', { stitchHeight: 14 });
    const b = layoutLettering('PAPER', { stitchHeight: 14 });
    assert(a.stitches.length > 20, 'PAPER 产出多针');
    assert(JSON.stringify(a.stitches) === JSON.stringify(b.stitches), '排版确定可复现');
    assert(a.stitches.every((s) => Number.isFinite(s.a.x) && Number.isFinite(s.b.y)), '针脚坐标有限');
    const mirrored = Emb.transformLayout(a, { x: 0, y: 0 }, 0, 'back');
    const front = Emb.transformLayout(a, { x: 0, y: 0 }, 0, 'front');
    assert(JSON.stringify(mirrored) !== JSON.stringify(front), '翻面参照镜像改变坐标');
    const rotated = Emb.transformLayout(a, { x: 0, y: 0 }, 90, 'front');
    assert(JSON.stringify(rotated) !== JSON.stringify(front), '旋转改变绣线坐标');
    const cjk = layoutLettering('纸偶');
    assert(cjk.text === '纸偶' && cjk.stitches.length > 0, '中文原文保留且有占位针脚');
  });

  test('原始网格下指针被乙褶(c5)挡住；简化后两邻褶交换顺序，甲褶(c3)挡住指针', () => {
    const p = createProject();
    const positions = p.mesh.vertices; // 零姿态下屏幕=绑定
    const full = createFoldScene(p, { simplified: false, selectedFoldId: null, stack: null });
    assert(ADJACENT_PAIR.join(',') === 'fold-c3,fold-c5', '规范邻褶对');
    assert(blockingFoldAt(full, POINT, positions)?.id === 'fold-c5', '简化前顶层遮挡者为乙褶 c5');
    const simplified = simplifyFoldScene(full);
    assert(simplified.simplified === true, '场景进入简化态');
    assert(pairOrderSwapped(simplified), '记录到顺序交换');
    assert(blockingFoldAt(simplified, POINT, positions)?.id === 'fold-c3', '简化后顶层遮挡者为甲褶 c3');
    const restored = restoreFullFoldScene(simplified);
    assert(blockingFoldAt(restored, POINT, positions)?.id === 'fold-c5', '恢复网格后遮挡者回到乙褶');
  });

  test('图形窗口可显式选中挡住指针的衣褶，选择优先于自动遮挡', () => {
    const p = createProject();
    const c = createEmbroideryController(p);
    c.simplifyFolds(); // 顶层变为 fold-c3
    const pos = c.positions();
    const auto = resolvePointer(c.scene(), POINT, pos);
    assert(auto.blocking?.id === 'fold-c3', '自动遮挡为甲褶');
    assert(auto.candidates.map((x) => x.fold.id).includes('fold-c5'), '指针同时压住乙褶');
    c.selectFold('fold-c5');
    const resolved = resolvePointer(c.scene(), POINT, pos);
    assert(resolved.blocking?.id === 'fold-c3', '遮挡者仍是甲褶（物理顺序）');
    assert(resolved.target?.id === 'fold-c5', '操作者显式选择乙褶作为落位目标');
    const r = c.placeAtPoint(POINT, pos);
    assert(r.blocking === 'fold-c3' && r.resolvedFold === 'fold-c5', '落位采用显式选择而非遮挡者');
    assert(r.pieceId === 'piece-main', '目标衣褶属于主衣片');
  });

  test('刺绣操作拥有按来源隔离的撤销/重做，不触碰权重历史', () => {
    const p = createProject();
    const editor = createEditor(p);
    const c = createEmbroideryController(p);
    const weightBefore = p.model.values[30][2];
    editor.paint(p.mesh.vertices[30]); // 权重笔划走 editor 历史
    c.setText('绣', { commit: true });
    c.setRotation(45);
    assert(c.history.source === 'embroidery', '刺绣历史带来源标记');
    assert(c.canUndo(), '刺绣可撤销');
    assert(c.undo() === true && p.embroidery.patch.rotationDeg === 0, '撤销刺绣旋转');
    assert(c.redo() === true && p.embroidery.patch.rotationDeg === 45, '重做刺绣旋转');
    // 权重历史仍在，且刺绣撤销没有回退权重
    assert(p.model.values[30][2] !== weightBefore, '权重笔划保持');
    assert(editor.history.index === 1, '权重历史独立记录一笔');
    editor.undoStroke();
    assert(Math.abs(p.model.values[30][2] - weightBefore) < 1e-12, '权重撤销仍由权重历史处理');
    assert(p.embroidery.patch.text === '绣', '权重撤销不影响刺绣字样');
  });

  test('规范分歧场景：两种策略结果不再相同，像素跟随跨褶背，裁片排干净', () => {
    const p = createProject();
    const record = runDivergenceScenario(p);
    assert(record.identical === false, '结果不再相同');
    assert(record.swapOccurred === true, '邻褶顺序交换发生');
    assert(record.blockingBefore === 'fold-c5' && record.blockingAfter === 'fold-c3', '遮挡者改变');
    assert(record.pixel.backFaceHits > 0, '像素跟随有褶背命中');
    assert(record.pixel.crossesIntoFoldBack === true, '像素策略跨进衣褶背面');
    assert(record.piece.withinPiece === true, '裁片排全部在轮廓内');
    assert(record.piece.closureBreak === false, '裁片排未在扣合处断字');
    assert(record.piece.backFaceHits === 0, '裁片帧不把针脚改派到褶背');
    assert(record.divergences.includes('two-adjacent-folds-swapped-screen-order'), '分歧原因被记录');
    assert(record.reviews.editor.pass && record.reviews.delivery.pass, '两个复核时机都有结论且通过');
  });

  test('仅留存结果不同的那一次，并可由记录独立复验、随工程回读', () => {
    const p = createProject();
    const cap = captureDivergentRun(p);
    assert(cap.preserved === true && cap.sequence === 1, '分歧运行被留存');
    assert(p.embroidery.divergentRun?.format === 'paper-puppet-divergent-run/1', '记录挂在工程上');
    const rv = reverifyDivergentRecord(p.embroidery.divergentRun);
    assert(rv.pass, `留存记录复验通过：${rv.checks.filter((c) => !c.ok).map((c) => c.name).join(';')}`);
    const reopened = openProject(serializeProject(p));
    const rv2 = reverifyDivergentRecord(reopened.embroidery.divergentRun);
    assert(rv2.pass, '回读工程后的留存记录仍可复验');
    // 篡改留存记录（把分歧抹成相同）必须被动画师复验检出
    const tampered = JSON.parse(JSON.stringify(p.embroidery.divergentRun));
    tampered.identical = true;
    tampered.swapOccurred = false;
    const rvBad = reverifyDivergentRecord(tampered);
    assert(rvBad.pass === false, '被篡改的留存记录无法通过独立复验');
  });

  test('留存的分歧运行固定为规范对照参数，操作者自定义状态不破坏复验', () => {
    const p = createProject();
    const c = createEmbroideryController(p);
    c.simplifyFolds();
    c.selectFold('fold-c3');
    c.swapReference();
    c.setRotation(90);
    c.setText('SEW', { commit: true });
    const cap = captureDivergentRun(p);
    assert(cap.preserved === true, '自定义状态下仍留存规范分歧运行');
    assert(cap.record.text === 'PAPER', '记录字样固定为规范 PAPER');
    assert(cap.record.rotationDeg === 0 && cap.record.reference === 'front', '记录使用规范正参照与 0°');
    assert(cap.record.pixel.backFaceHits > 0, '规范像素跟随的褶背故障仍被记录');
    assert(reverifyDivergentRecord(cap.record).pass, '规范留存记录复验通过');
    const art = buildCutPieceArtifact(p);
    assert(art.text === 'SEW' && art.printReference === 'back' && art.rotationDeg === 90, '操作者的自定义选择保留在带字衣片成件');
    assert(art.choiceAccepted === true, '自定义成件判定仍成立');
  });

  test('剪下的带字衣片成件：选择判定通过、针脚在轮廓内、SVG/JSON 可交付回读', () => {
    const p = createProject();
    const c = createEmbroideryController(p);
    // 真实操作者流程：先简化换序，再在窗口显式选中甲褶并调换正翻参照，最后点击落位
    c.simplifyFolds();
    c.selectFold('fold-c3');
    c.swapReference(); // 翻参照
    const placed = c.placeAtPoint(CANONICAL_POINT);
    assert(placed.resolvedFold === 'fold-c3' && placed.blocking === 'fold-c3', '换序后自动遮挡与显式选择同为甲褶');
    const artifact = buildCutPieceArtifact(p);
    assert(artifact.format === 'paper-puppet-cut-piece/1', '成件格式');
    assert(artifact.text === 'PAPER', '成件携带字样');
    assert(artifact.printReference === 'back', '正翻参照随成件');
    assert(artifact.operatorChoice.foldId === 'fold-c3', '操作者选择的衣褶入件');
    assert(artifact.operatorChoice.reference === 'back', '翻参照入件');
    assert(artifact.choiceAccepted === true, `以带字衣片判定选择成立：${artifact.choiceReasons.join('；')}`);
    assert(artifact.checks.withinPiece === true, '针脚在割片轮廓内');
    assert(artifact.checks.closureBreak === false, '无扣合断字');
    const verdict = evaluateOperatorChoice(p, artifact);
    assert(verdict.accepted, '判定器接受选择');

    const svg = artifactToSvg(artifact);
    assert(svg.startsWith('<?xml') || svg.includes('<svg'), 'SVG 文档头');
    assert(svg.includes('<path'), 'SVG 含割片轮廓路径');
    assert(svg.includes('PAPER'), 'SVG 含原字样');
    assert(svg.includes('#e3b341'), 'SVG 含绣线颜色');
    const delivery = deliverCutPiece(p);
    assert(delivery.files['cut-text-piece.svg'] === delivery.svg, '交付包提供 SVG 文件内容');
    assert(delivery.files['cut-text-piece.json'] === delivery.json, '交付包提供 JSON 文件内容');
    assert(JSON.parse(delivery.json).text === 'PAPER', '交付 JSON 可解析回读');
    const dr = reviewCutPieceArtifact({ ...artifact, svg, json: delivery.json });
    assert(dr.pass, `交付成件复核通过：${dr.checks.filter((x) => !x.ok).map((x) => x.name).join(';')}`);
  });

  test('两次复核时机：编辑器复核与序列化往返复核均通过；篡改可被检出', () => {
    const p = createProject();
    const c = createEmbroideryController(p);
    c.placeCurrent();
    c.simplifyFolds();
    const er = reviewEmbroidery(p);
    assert(er.pass, `编辑器复核通过：${er.checks.filter((x) => !x.ok).map((x) => x.name).join(';')}`);
    const rt = reviewAfterRoundTrip(p, serializeProject, openProject);
    assert(rt.pass, `往返复核通过 editor=${rt.editorReport.pass} delivery=${rt.deliveryReport.pass}`);
    // 破坏成件字样后交付复核失败
    const bad = buildCutPieceArtifact(p);
    bad.text = '';
    const badReview = reviewCutPieceArtifact(bad);
    assert(badReview.pass === false, '空字样被交付复核检出');
  });

  test('割片预览可绘制到离屏帧缓冲并产生绣线像素', () => {
    const p = createProject();
    const artifact = buildCutPieceArtifact(p);
    const fb = createFramebuffer(480, 340);
    paintArtifactToFramebuffer(fb, artifact);
    assert(paintedCount(fb) > 200, '帧缓冲有轮廓与绣线像素');
    // 与 canvas 渲染函数同构调用（桩 ctx 由调用方提供时不抛错）
    const calls = [];
    const ctx = new Proxy({}, {
      get(t, prop) {
        if (prop === 'canvas') return { width: 480, height: 340 };
        if (['clearRect', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke',
          'arc', 'fillText', 'save', 'restore', 'translate', 'rotate', 'scale', 'setLineDash'].includes(prop)) {
          return (...args) => { calls.push(prop); };
        }
        return '';
      },
      set() { return true; },
    });
    drawCutPiecePreview(ctx, artifact);
    assert(calls.includes('stroke') && calls.includes('fillText'), 'canvas 预览执行描边与文字标注');
    assert(calls.includes('clearRect') && calls.includes('fillRect'), 'canvas 预览先清屏铺底');
  });

  test('placeEmbroidery 纯函数入口可一次性完成落位并返回结果', () => {
    const p = createProject();
    const result = placeEmbroidery(p, {
      text: 'SEW', source: 'piece', reference: 'front', rotationDeg: 15,
      point: POINT, simplified: true, foldId: 'fold-c3',
    });
    assert(result.ok && result.pieceId === 'piece-main', '纯函数落位成功');
    assert(p.embroidery.patch.text === 'SEW', '字样写入工程');
    assert(p.embroidery.patch.rotationDeg === 15, '旋转写入');
    assert(p.embroidery.foldState.simplified === true, '简化态写入');
    const art = buildCutPieceArtifact(p);
    assert(art.choiceAccepted, '一次性规格产出的成件判定通过');
  });
}
