// 刺绣贴花真实交付端到端：
// 纸偶动画编辑器内完成「简化换序 -> 显式选褶 -> 正翻参照 -> 落位」，
// 跑两次复核时机、留存并复验分歧运行，最后把「剪下的带字衣片」
// 写成可落盘、可回读的 JSON + SVG 交付物，以及可回读的完整工程。
// 运行：node test/e2e-embroidery.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject, serializeProject, openProject } from '../src/project.js';
import { createEmbroideryController } from '../src/embroidery/placement.js';
import { captureDivergentRun, reverifyDivergentRecord } from '../src/embroidery/divergence.js';
import { deliverCutPiece, buildCutPieceArtifact } from '../src/embroidery/delivery.js';
import { reviewEmbroidery, reviewAfterRoundTrip } from '../src/embroidery/review.js';
import { paintArtifactToFramebuffer } from '../src/embroidery/render.js';
import { createFramebuffer, paintedCount } from '../src/framebuffer.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '..', 'delivery');
mkdirSync(outDir, { recursive: true });

const line = (s) => console.log(`\n— ${s}`);
let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? '  ok' : 'FAIL'} - ${msg}`);
  if (!cond) failures++;
}

// 1. 在纸偶动画编辑器工程中接入刺绣控制器，走真实操作者流程
const project = createProject('纸偶刺绣交付样例');
const emb = createEmbroideryController(project);
const POINT = { x: 200, y: 120 };

line('网格简化：邻近衣褶甲(c3)/乙(c5)交换屏幕顺序');
const before = emb.scene();
const blockerBefore = before.stack;
emb.simplifyFolds();
const after = emb.scene();
console.log('  完整网格栈：', blockerBefore.join(' > '));
console.log('  简化后栈：  ', after.stack.join(' > '));

line('图形窗口显式选中被上层挡住的甲褶，并调换印花正翻参照为「翻」');
emb.selectFold('fold-c3');
const ref = emb.swapReference();
emb.setRotation(12);
const placed = emb.placeAtPoint(POINT);
console.log('  落位结果：', JSON.stringify({ blocking: placed.blocking, resolvedFold: placed.resolvedFold, pieceId: placed.pieceId, candidates: placed.candidates }));
check(placed.blocking === 'fold-c3', '简化后自动遮挡者为 fold-c3');
check(placed.resolvedFold === 'fold-c3', '显式选择 fold-c3 作为落位目标');
check(ref === 'back', '印花参照已调换为翻面镜像 back');

// 2. 两次复核时机
line('复核时机一：纸偶动画编辑器内');
const editorReport = reviewEmbroidery(project);
console.log(`  编辑器复核 ${editorReport.pass ? '通过' : '失败'}：${editorReport.checks.length} 项，针脚 ${editorReport.stitchCount}，轮廓外 ${editorReport.outsideStitches.length}`);
check(editorReport.pass, '编辑器复核全部通过');

line('复核时机二：序列化 -> 重新打开 -> 交付成件回读');
const roundTrip = reviewAfterRoundTrip(project, serializeProject, openProject);
console.log(`  往返复核 ${roundTrip.pass ? '通过' : '失败'}；交付复核 ${roundTrip.deliveryReport.pass ? '通过' : '失败'}（${roundTrip.deliveryReport.checks.length} 项）`);
check(roundTrip.pass, '序列化往返与交付回读复核通过');

// 3. 留存结果不再相同的那一次，并由动画师独立复验
line('留存分歧运行并独立复验');
const cap = captureDivergentRun(project);
check(cap.preserved === true, '分歧运行被留存到 project.embroidery.divergentRun');
const rv = reverifyDivergentRecord(cap.record);
console.log(`  留存 #${cap.sequence}：${cap.record.text}；遮挡 ${cap.record.blockingBefore} -> ${cap.record.blockingAfter}；` +
  `像素褶背命中 ${cap.record.pixel.backFaceHits}；裁片轮廓内=${cap.record.piece.withinPiece}`);
check(rv.pass, `纸偶动画师复验 ${rv.checks.length} 项全部通过`);

// 4. 以「剪下的带字衣片」判定操作者选择，产出真实交付文件
line('构建并写出剪下的带字衣片交付物');
const delivery = deliverCutPiece(project);
check(delivery.artifact.choiceAccepted === true, `操作者选择被带字衣片判定接受：${delivery.artifact.choiceReasons.join('；') || '无异议'}`);
check(delivery.artifact.checks.withinPiece === true, '全部针脚在割片轮廓内');
check(delivery.artifact.checks.closureBreak === false, '扣合处无断字');

writeFileSync(resolve(outDir, 'cut-text-piece.json'), delivery.json, 'utf8');
writeFileSync(resolve(outDir, 'cut-text-piece.svg'), delivery.svg, 'utf8');
writeFileSync(resolve(outDir, 'divergent-run.json'), JSON.stringify(cap.record, null, 2), 'utf8');
writeFileSync(resolve(outDir, 'project-with-embroidery.json'), serializeProject(project), 'utf8');
console.log(`  已写出：${resolve(outDir, 'cut-text-piece.json')}（${delivery.json.length} 字符）`);
console.log(`  已写出：${resolve(outDir, 'cut-text-piece.svg')}（${delivery.svg.length} 字符）`);
console.log(`  已写出：${resolve(outDir, 'divergent-run.json')}`);
console.log(`  已写出：${resolve(outDir, 'project-with-embroidery.json')}`);

// 5. 交付文件独立回读：JSON 可解析、SVG 含轮廓与字样、工程回读保留留存记录
const rereadArtifact = JSON.parse(delivery.json);
check(rereadArtifact.format === 'paper-puppet-cut-piece/1' && rereadArtifact.text === project.embroidery.patch.text, '交付 JSON 可解析且字样一致');
check(delivery.svg.includes('<path') && delivery.svg.includes(project.embroidery.patch.text), '交付 SVG 含割片路径与字样');
const reopenedProject = openProject(serializeProject(project));
check(reopenedProject.embroidery.divergentRun?.format === 'paper-puppet-divergent-run/1', '完整工程回读后留存记录仍在');
check(reverifyDivergentRecord(reopenedProject.embroidery.divergentRun).pass, '回读工程中的记录仍可复验');

// 6. 无浏览器像素核验：把成件栅格化到帧缓冲
const fb = createFramebuffer(480, 340);
paintArtifactToFramebuffer(fb, delivery.artifact);
const pixels = paintedCount(fb);
check(pixels > 200, `割片成件帧缓冲栅格化产生 ${pixels} 个着色像素`);

line(failures === 0 ? '刺绣交付端到端流程全部完成' : `存在 ${failures} 个失败项`);
process.exit(failures === 0 ? 0 : 1);
