// 场景 1 & 7：权重归一、锁骨后重归一化、接缝顶点全部锁定后逐顶点权重和稳定
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { lockSeamVertices, weightSum, toggleLock } from '../src/weights.js';

export function run() {
  test('初始权重逐顶点和为 1', () => {
    const editor = createEditor(createProject());
    editor.project.model.values.forEach((w, v) => {
      assertApprox(weightSum(editor.project.model, v), 1, 1e-12, `顶点 ${v} 权重和`);
      w.forEach((x) => assert(x >= 0 && x <= 1, '权重在 [0,1] 内'));
    });
  });

  test('锁定一条影响骨后未锁权重重归一化，锁定值不变', () => {
    const editor = createEditor(createProject());
    const model = editor.project.model;
    const v = 20;
    const before = model.values[v].slice();
    const r = editor.toggleVertexLock(v, 1);
    assert(r.ok, '锁骨成功');
    assert(model.locked[v][1], '中骨已锁定');
    assertApprox(model.values[v][1], before[1], 1e-12, '锁定骨权重保持不变');
    assertApprox(weightSum(model, v), 1, 1e-12, '重归一化后和为 1');
    const freeSum = model.values[v][0] + model.values[v][2];
    assertApprox(freeSum, 1 - before[1], 1e-12, '未锁项填补剩余量');
  });

  test('同一顶点全部骨锁定被拒绝', () => {
    const editor = createEditor(createProject());
    const v = 5;
    assert(editor.toggleVertexLock(v, 0).ok, '锁下骨');
    assert(editor.toggleVertexLock(v, 1).ok, '锁中骨');
    const r = editor.toggleVertexLock(v, 2);
    assert(!r.ok && r.reason === 'all-bones-locked', '全锁被拒绝');
  });

  test('接缝顶点全部锁定：每个可编辑顶点权重和稳定', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const touched = lockSeamVertices(mesh, model);
    assert(touched.length > 0, '存在接缝顶点');
    mesh.vertices.forEach((_, v) => {
      assertApprox(weightSum(model, v), 1, 1e-12, `顶点 ${v} 权重和稳定为 1`);
    });
    mesh.vertices.forEach((_, v) => {
      if (mesh.seam[v]) {
        assert(model.locked[v].every(Boolean), `接缝顶点 ${v} 全部骨锁定`);
      } else {
        assert(model.locked[v].every((l) => !l), `内部顶点 ${v} 未锁定`);
      }
    });
  });

  test('接缝锁定后再刷写内部顶点，权重和仍稳定', () => {
    const editor = createEditor(createProject());
    editor.lockAllSeamVertices();
    const interior = editor.project.mesh.vertices
      .map((_, v) => v)
      .find((v) => !editor.project.mesh.seam[v]);
    editor.paint(editor.project.mesh.vertices[interior]);
    editor.project.model.values.forEach((_, v) => {
      assertApprox(weightSum(editor.project.model, v), 1, 1e-12, `刷写后顶点 ${v} 和为 1`);
    });
  });

  test('解锁后仍可重新归一化', () => {
    const editor = createEditor(createProject());
    const v = 11;
    editor.toggleVertexLock(v, 0);
    const r = toggleLock(editor.project.model, v, 0);
    assert(r.ok, '解锁成功');
    assert(editor.project.model.locked[v].every((l) => !l), '全部解锁');
    assertApprox(weightSum(editor.project.model, v), 1, 1e-12, '解锁后和为 1');
  });
}
