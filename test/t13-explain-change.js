// 场景 13：在编辑器修改一个有效输入（骨角），用各骨权重色带解释变化来自哪里
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';

export function run() {
  test('修改上骨角度是有效输入，解释器逐骨给出贡献向量', () => {
    const editor = createEditor(createProject());
    const v = 25;
    const before = editor.explainChange(v);
    editor.setBoneAngle(2, 0.7); // 有效输入：上骨扭转角
    const after = editor.explainChange(v);

    assert(after.parts.length === 3, '三条骨各有一条解释');
    const totalPart = after.parts.reduce(
      (s, p) => ({ x: s.x + p.contribution.x, y: s.y + p.contribution.y }),
      { x: 0, y: 0 },
    );
    const expectedDelta = {
      x: after.total.x - after.bind.x,
      y: after.total.y - after.bind.y,
    };
    assertApprox(totalPart.x, expectedDelta.x, 1e-10, '贡献向量之和等于总位移 x');
    assertApprox(totalPart.y, expectedDelta.y, 1e-10, '贡献向量之和等于总位移 y');

    // 权重不变：解释中的权重与色带运行值一致
    after.parts.forEach((p) => {
      assertApprox(p.weight, editor.project.model.values[v][p.bone], 1e-12, '解释权重等于模型权重');
    });
    void before;
  });

  test('高权重骨的贡献主导顶点位移（色带越浓的骨拉动越大）', () => {
    const editor = createEditor(createProject());
    // 找一个上骨权重最高的顶点
    let v = 0;
    let best = -1;
    editor.project.model.values.forEach((w, i) => {
      if (w[2] > best) { best = w[2]; v = i; }
    });
    editor.setBoneAngle(2, 0.9);
    const explanation = editor.explainChange(v);
    const magnitudes = explanation.parts.map((p) => Math.hypot(p.contribution.x, p.contribution.y));
    assert(
      magnitudes[2] >= magnitudes[0] - 1e-9 && magnitudes[2] >= magnitudes[1] - 1e-9,
      '上骨色带最浓的顶点由上骨贡献主导',
    );
  });

  test('输入变化前后位置确实发生改变，且各骨 solo 位置可追溯', () => {
    const editor = createEditor(createProject());
    const v = 33;
    const p0 = editor.positions()[v];
    editor.twistUpperBody(0.6);
    const p1 = editor.positions()[v];
    const moved = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    assert(moved > 1e-9, '有效输入产生可见变化');
    const ex = editor.explainChange(v);
    ex.parts.forEach((p) => {
      assert(Number.isFinite(p.solo.x) && Number.isFinite(p.solo.y), `骨 ${p.bone} solo 位置有效`);
      assert(p.name === editor.project.chain.bones[p.bone].name, '解释带骨名');
    });
  });

  test('解释与色带联动：刷写改变权重后，贡献排序随之改变', () => {
    const editor = createEditor(createProject());
    const v = 30;
    editor.project.selection.bone = 0;
    editor.project.selection.strength = 0.6;
    editor.paint(editor.project.mesh.vertices[v]);
    editor.setBoneAngle(0, 0.8);
    editor.setBoneAngle(2, 0.8);
    const ex = editor.explainChange(v);
    const mags = ex.parts.map((p) => Math.hypot(p.contribution.x, p.contribution.y));
    const dominantBone = mags.indexOf(Math.max(...mags));
    const dominantWeightBone = editor.project.model.values[v]
      .indexOf(Math.max(...editor.project.model.values[v]));
    assert(dominantBone === dominantWeightBone, '主导贡献骨与最高权重骨（色带最浓）一致');
  });
}
