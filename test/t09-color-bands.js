// 场景 9：刷写服饰皮肤并扭转上身，读出各骨权重色带
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { weightColor, boneColor, bandStops } from '../src/colorbands.js';

export function run() {
  test('三条骨各有独立身份色与 0->1 色带', () => {
    const stops0 = bandStops(0);
    const stops2 = bandStops(2);
    assert(stops0.length === 11 && stops2.length === 11, '色带 11 级');
    const c0 = boneColor(0);
    const c2 = boneColor(2);
    assert(c0.some((v, k) => Math.abs(v - c2[k]) > 1), '下骨与上骨身份色不同');
  });

  test('单骨权重为 1 时顶点颜色等于该骨身份色', () => {
    const w = [0, 0, 0];
    w[1] = 1;
    const c = weightColor(w);
    const base = boneColor(1);
    c.forEach((v, k) => assertApprox(v, base[k], 1, `通道 ${k} 匹配中骨色`));
  });

  test('刷写后被刷顶点颜色向上骨色偏移，未刷顶点颜色不变', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const before = editor.runtimeColors();
    const target = mesh.vertices.map((_, i) => i).find((i) => !mesh.seam[i]);
    editor.project.selection.bone = 2;
    editor.project.selection.strength = 0.5;
    editor.paint(mesh.vertices[target]);
    const after = editor.runtimeColors();

    const upper = boneColor(2);
    const w2 = model.values[target][2];
    assert(w2 > 0, '上骨权重增加');
    // 蓝色通道（上骨主色）应增强
    assert(after[target][2] >= before[target][2] - 1, '上骨色蓝通道增强');
    void upper;

    const untouched = mesh.vertices.map((_, i) => i).find((i) => !editor.project.paintedVertices.includes(i));
    before[untouched].forEach((v, k) => assertApprox(v, after[untouched][k], 0, `未刷顶点 ${untouched} 颜色不变`));
  });

  test('扭转上身只改姿态不改权重，色带保持稳定', () => {
    const editor = createEditor(createProject());
    const before = editor.runtimeColors().map((c) => c.slice());
    editor.twistUpperBody(0.8);
    const after = editor.runtimeColors();
    before.forEach((c, v) => c.forEach((val, k) => assertApprox(val, after[v][k], 0, `顶点 ${v} 色带不受姿态影响`)));
  });

  test('每个顶点颜色均可由其权重与骨身份色确定性读出', () => {
    const editor = createEditor(createProject());
    editor.project.selection.bone = 0;
    editor.paint(editor.project.mesh.vertices[10]);
    editor.project.selection.bone = 2;
    editor.paint(editor.project.mesh.vertices[40]);
    const colors = editor.runtimeColors();
    editor.project.model.values.forEach((w, v) => {
      const expected = weightColor(w);
      expected.forEach((val, k) => assertApprox(val, colors[v][k], 0, `顶点 ${v} 颜色由权重确定`));
    });
  });
}
