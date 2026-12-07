// 场景 8：三根相连的骨条拖动披风，逐个顶点检查所有权重之和
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { deformedPositions } from '../src/skinning.js';
import { weightSum } from '../src/weights.js';

export function run() {
  test('三骨链结构正确：相邻骨首尾相连', () => {
    const editor = createEditor(createProject());
    const bones = editor.project.chain.bones;
    assert(bones.length === 3, '三根骨条');
    for (let i = 1; i < 3; i++) {
      assertApprox(bones[i].head.x, bones[i - 1].tail.x, 1e-12, `骨 ${i} 头接骨 ${i - 1} 尾 x`);
      assertApprox(bones[i].head.y, bones[i - 1].tail.y, 1e-12, `骨 ${i} 头接骨 ${i - 1} 尾 y`);
    }
  });

  test('逐骨拖动（设置角度）全程逐顶点权重和为 1', () => {
    const editor = createEditor(createProject());
    const { model } = editor.project;
    const angles = [0, 0, 0];
    for (let step = 0; step < 6; step++) {
      angles[0] = 0.1 * step;
      angles[1] = -0.08 * step;
      angles[2] = 0.12 * step;
      angles.forEach((a, b) => editor.setBoneAngle(b, a));
      const positions = deformedPositions(editor.project.mesh, editor.project.chain, model);
      assert(positions.length === model.values.length, '顶点位置数量一致');
      model.values.forEach((_, v) => {
        assertApprox(weightSum(model, v), 1, 1e-12, `步骤 ${step} 顶点 ${v} 权重和为 1`);
        assert(Number.isFinite(positions[v].x) && Number.isFinite(positions[v].y), '世界位置有限');
      });
    }
  });

  test('拖动后每个顶点恰好由三根骨的非负权重驱动', () => {
    const editor = createEditor(createProject());
    editor.twistUpperBody(0.4);
    editor.positions().forEach((p, v) => {
      const w = editor.project.model.values[v];
      assert(w.length === 3, '每顶点三条骨权重');
      assert(w.every((x) => x >= -1e-12), '权重非负');
      assert(Number.isFinite(p.x) && Number.isFinite(p.y), '披风被拖动到有效位置');
    });
  });

  test('零角度姿态与绑定姿态的顶点位置一致', () => {
    const editor = createEditor(createProject());
    const positions = editor.positions();
    editor.project.mesh.vertices.forEach((p0, v) => {
      assertApprox(positions[v].x, p0.x, 1e-10, `顶点 ${v} 绑定位置 x`);
      assertApprox(positions[v].y, p0.y, 1e-10, `顶点 ${v} 绑定位置 y`);
    });
  });
}
