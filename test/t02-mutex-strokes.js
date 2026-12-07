// 场景 2：归一化与锁骨影响互斥 —— 改未锁权重 或 拆分笔划
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { weightSum } from '../src/weights.js';

export function run() {
  test('redistribute 模式：刷到锁定骨的顶点改刷未锁权重并归一', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    // 选一个非接缝顶点，锁定目标骨（上骨 id=2）
    const v = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);
    editor.toggleVertexLock(v, 2);
    const lockedValue = model.values[v][2];
    const brushCenter = mesh.vertices[v];
    const result = editor.paint(brushCenter, 'redistribute');
    assert(result.accepted.includes(v), '顶点被接受（改刷未锁权重）');
    assertApprox(model.values[v][2], lockedValue, 1e-12, '锁定骨权重未被改动');
    assertApprox(weightSum(model, v), 1, 1e-12, '权重和仍为 1');
  });

  test('split 模式：目标骨锁定的顶点从笔划拆出', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const v = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);
    editor.toggleVertexLock(v, 2);
    const before = model.values[v].slice();
    const result = editor.paint(mesh.vertices[v], 'split');
    assert(result.rejected.some((r) => r.vertex === v), '互斥顶点进入 rejected');
    assert(!result.accepted.includes(v), '互斥顶点未被直接刷写');
    model.values[v].forEach((w, b) => assertApprox(w, before[b], 1e-12, `骨 ${b} 权重不变`));
  });

  test('拆出的笔划可对另一条未锁骨独立刷写', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const v = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);
    editor.toggleVertexLock(v, 2);
    const split = editor.paint(mesh.vertices[v], 'split');
    const vertices = split.rejected.map((r) => r.vertex);
    const follow = editor.paintSplit(vertices, 0, 0.3);
    assert(follow.accepted.includes(v), '拆出笔划改刷下骨成功');
    assertApprox(weightSum(model, v), 1, 1e-12, '独立笔划后和为 1');
  });

  test('同一笔划覆盖混合顶点：未锁顶点正常刷写、锁定顶点按策略处理', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const center = mesh.vertices[Math.floor(mesh.vertices.length / 2)];
    editor.project.selection.radius = 200; // 覆盖全网格
    const seamV = mesh.vertices.map((_, i) => i).find((i) => mesh.seam[i]);
    editor.toggleVertexLock(seamV, 2);
    const result = editor.paint(center, 'split');
    assert(result.accepted.length > 0, '存在被接受顶点');
    assert(result.rejected.some((r) => r.vertex === seamV), '锁定接缝顶点被拆出');
    model.values.forEach((_, i) => assertApprox(weightSum(model, i), 1, 1e-12, `顶点 ${i} 和为 1`));
  });
}
