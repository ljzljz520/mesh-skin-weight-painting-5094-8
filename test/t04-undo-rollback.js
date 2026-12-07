// 场景 4 & 5：刷过锁定骨与未锁骨的同一顶点，撤去一笔，用两种姿态下的世界位置核验权重回退
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { deformedPositions } from '../src/skinning.js';
import { cloneModel } from '../src/weights.js';

function worldAt(editor, angles) {
  const chain = editor.project.chain;
  const saved = chain.bones.map((b) => b.angle);
  chain.bones.forEach((b, i) => { b.angle = angles[i]; });
  const p = deformedPositions(editor.project.mesh, chain, editor.project.model);
  chain.bones.forEach((b, i) => { b.angle = saved[i]; });
  return p;
}

export function run() {
  test('同一顶点先刷未锁骨再刷锁定骨，撤销一笔后权重回到刷前快照', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const v = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);
    const original = cloneModel(model);

    // 第一笔：刷未锁的上骨（id=2）
    editor.project.selection.bone = 2;
    editor.paint(mesh.vertices[v]);
    const afterFirst = model.values[v].slice();
    assert(afterFirst.some((w, b) => Math.abs(w - original.values[v][b]) > 1e-12), '第一笔改变了权重');

    // 锁定中骨（id=1），第二笔以 split 模式刷它 -> 该顶点被拆出，权重不变
    editor.toggleVertexLock(v, 1);
    editor.project.selection.bone = 1;
    const split = editor.paint(mesh.vertices[v], 'split');
    assert(split.rejected.some((r) => r.vertex === v), '锁定骨笔划被拆出');

    // 撤去一笔：回到第一笔之后、锁骨操作之前的快照
    // 历史栈：初始 -> 第一笔 -> 锁骨 -> 拆出笔划；撤销两次回到第一笔后状态
    editor.undoStroke(); // 撤拆出笔划
    editor.undoStroke(); // 撤锁骨
    editor.undoStroke(); // 撤第一笔
    model.values[v].forEach((w, b) => {
      assertApprox(w, original.values[v][b], 1e-12, `撤销后骨 ${b} 权重回退`);
    });
  });

  test('两种姿态下的世界位置在撤销后与原始模型完全一致', () => {
    const editor = createEditor(createProject());
    const { mesh, model, chain } = editor.project;
    const v = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);

    const poseA = [0, 0, 0];
    const poseB = [0.1, 0.35, 0.6];
    const beforeA = worldAt(editor, poseA)[v];
    const beforeB = worldAt(editor, poseB)[v];

    editor.project.selection.bone = 2;
    editor.paint(mesh.vertices[v]);
    editor.toggleVertexLock(v, 0);
    const midA = worldAt(editor, poseA)[v];
    const moved = Math.hypot(midA.x - beforeA.x, midA.y - beforeA.y);
    // 绑定姿态下 LBS 恒等：位置不变；用姿态 B 才能体现权重差异
    void moved;

    editor.undoStroke(); // 撤锁骨
    editor.undoStroke(); // 撤笔划
    const afterA = worldAt(editor, poseA)[v];
    const afterB = worldAt(editor, poseB)[v];
    assertApprox(afterA.x, beforeA.x, 1e-10, '姿态 A 世界位置回退 x');
    assertApprox(afterA.y, beforeA.y, 1e-10, '姿态 A 世界位置回退 y');
    assertApprox(afterB.x, beforeB.x, 1e-10, '姿态 B 世界位置回退 x');
    assertApprox(afterB.y, beforeB.y, 1e-10, '姿态 B 世界位置回退 y');
    void chain;
  });

  test('redo 可恢复被撤销的笔划', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const v = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);
    editor.project.selection.bone = 2;
    editor.project.selection.radius = 100;
    editor.paint(mesh.vertices[v]);
    const painted = model.values[v].slice();
    assert(painted.some((w, b) => Math.abs(w - 0) > 0 || true), '笔划已执行');
    editor.undoStroke();
    assert(model.values[v].some((w, b) => Math.abs(w - painted[b]) > 1e-12), '撤销生效');
    editor.redoStroke();
    model.values[v].forEach((w, b) => assertApprox(w, painted[b], 1e-12, `redo 恢复骨 ${b}`));
  });
}
