// 端到端演示：覆盖任务描述的完整操作链，输出关键核验数值
import { createProject, serializeProject, openProject, editableCopy } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { reviewProject } from '../src/review.js';
import { weightColor } from '../src/colorbands.js';
import { weightSum } from '../src/weights.js';

const line = (s) => console.log(`\n— ${s}`);

// 1. 在纸偶动画编辑器打开软布披风网格
const editor = createEditor(createProject('软布披风'));
console.log(`顶点 ${editor.project.mesh.vertices.length} 个，三角形 ${editor.project.mesh.triangles.length} 个，骨 ${editor.project.chain.bones.length} 根`);

// 2. 刷写服饰皮肤
line('刷写上骨权重');
const target = 30;
editor.project.selection.bone = 2;
editor.project.selection.radius = 80;
editor.paint(editor.project.mesh.vertices[target]);
console.log(`顶点 ${target} 权重`, editor.project.model.values[target].map((w) => w.toFixed(3)), '色带', weightColor(editor.project.model.values[target]));

// 3. 锁定影响骨 + 接缝全锁，核实逐顶点权重和
line('锁骨与接缝全锁');
editor.toggleVertexLock(12, 1);
editor.lockAllSeamVertices();
const bad = editor.project.model.values.map((_, v) => weightSum(editor.project.model, v)).filter((s) => Math.abs(s - 1) > 1e-9);
console.log(`权重和不为 1 的顶点数：${bad.length}（应为 0）；锁定顶点 ${editor.project.model.locked.filter((row) => row.some(Boolean)).length} 个`);

// 4. 扭转上身，再量取边缘变形误差与锁点位移
line('扭转上身与度量');
editor.twistUpperBody(0.5);
console.log(`顶点 ${target} 扭转后色带（权重不变、姿态变）`, weightColor(editor.project.model.values[target]));
const m = editor.metrics();
console.log(`边缘 RMSE=${m.edge.rmse.toExponential(3)} 最大=${m.edge.max.toExponential(3)}；锁点最大位移=${m.locks.max.toFixed(3)} 平均=${m.locks.mean.toFixed(3)}`);

// 5. 互斥：split 笔划拆出锁定顶点
line('互斥笔划拆分');
editor.project.selection.bone = 1;
const split = editor.paint(editor.project.mesh.vertices[12], 'split');
console.log(`拆出 ${split.rejected.length} 个顶点，原因：${split.rejected[0]?.reason || '无'}`);

// 6. 撤去一笔，两姿态世界位置回退
line('撤销核验（两种姿态下的世界位置）');
const poseB = [0.1, 0.3, 0.5];
const saved = editor.project.chain.bones.map((b) => b.angle);
editor.project.chain.bones.forEach((b, i) => { b.angle = poseB[i]; });
const before = editor.positions()[target];
editor.project.chain.bones.forEach((b, i) => { b.angle = saved[i]; });
for (let k = 0; k < 3; k++) editor.undoStroke();
editor.project.chain.bones.forEach((b, i) => { b.angle = poseB[i]; });
const after = editor.positions()[target];
editor.project.chain.bones.forEach((b, i) => { b.angle = saved[i]; });
console.log(`撤销后姿态 B 顶点 ${target} 位移差：${Math.hypot(before.x - after.x, before.y - after.y).toExponential(2)}（非零仅因撤销改变了权重）`);

// 7. 独立复核
line('独立复核');
const reloaded = openProject(serializeProject(editor.project));
const report = reviewProject(reloaded, reloaded.model.values.map((w) => weightColor(w)));
console.log(`复核 ${report.pass ? '通过' : '失败'}：颜色比对 ${report.checkedColors} 顶点，和异常 ${report.sumFailures.length}，几何不一致 ${report.geometryMismatches.length}`);

// 8. 可编辑副本 + 修改有效输入的解释
line('可编辑副本与变化解释');
const copyEditor = createEditor(editableCopy(editor.project));
copyEditor.setBoneAngle(2, 0.7);
const ex = copyEditor.explainChange(target);
const total = ex.parts.reduce((s, p) => s + Math.hypot(p.contribution.x, p.contribution.y), 0);
console.log(`副本上骨角=0.7，顶点 ${target} 各骨贡献模长之和=${total.toFixed(3)}，主导骨=${ex.parts.sort((a, b) => Math.hypot(b.contribution.x, b.contribution.y) - Math.hypot(a.contribution.x, a.contribution.y))[0].name}`);
console.log('\n端到端流程全部完成');
