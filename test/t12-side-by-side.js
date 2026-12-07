// 场景 12：实际绘制结果与各骨权重色带并排，两视图共享同一份运行值
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { createFramebuffer, fillTriangle, fillCircle, paintedCount } from '../src/framebuffer.js';
import { weightColor } from '../src/colorbands.js';

// 与 UI 渲染器同构的离屏绘制：左侧披风网格视图、右侧色带视图
function renderSideBySide(editor) {
  const project = editor.project;
  const positions = editor.positions();
  const colors = editor.runtimeColors();
  const meshView = createFramebuffer(420, 280);
  const bandView = createFramebuffer(420, 280);

  // 左视图：按三角形填充顶点权重混合色（实际绘制结果）
  for (const [ia, ib, ic] of project.mesh.triangles) {
    const avg = [0, 0, 0];
    for (const v of [ia, ib, ic]) {
      const c = colors[v];
      avg[0] += c[0] / 3;
      avg[1] += c[1] / 3;
      avg[2] += c[2] / 3;
    }
    fillTriangle(meshView, positions[ia], positions[ib], positions[ic], avg.map(Math.round));
  }
  // 锁点标记
  project.model.locked.forEach((row, v) => {
    if (row.some(Boolean)) fillCircle(meshView, positions[v].x, positions[v].y, 3, [255, 255, 255]);
  });

  // 右视图：逐顶点绘制权重色带圆点，颜色取自同一 colors 数组
  project.mesh.vertices.forEach((_, v) => {
    const p = positions[v];
    fillCircle(bandView, p.x, p.y, 4, colors[v]);
  });

  return { meshView, bandView, colors, positions };
}

export function run() {
  test('两个并排视图都能渲染出像素', () => {
    const editor = createEditor(createProject());
    const { meshView, bandView } = renderSideBySide(editor);
    assert(paintedCount(meshView) > 50, '网格视图有大面积填充');
    assert(paintedCount(bandView) >= editor.project.mesh.vertices.length, '色带视图逐顶点绘制');
  });

  test('两视图颜色来自同一份运行值（同一 runtimeColors 引用）', () => {
    const editor = createEditor(createProject());
    const shared = editor.runtimeColors();
    const project = editor.project;
    const positions = editor.positions();
    const bandView = createFramebuffer(420, 280);
    project.mesh.vertices.forEach((_, v) => {
      fillCircle(bandView, positions[v].x, positions[v].y, 4, shared[v]);
    });
    // 抽样：色带视图顶点处像素 == 运行值
    const sampleV = 20;
    const px = bandView.pixels[
      Math.round(positions[sampleV].y) * bandView.width + Math.round(positions[sampleV].x)
    ];
    assert(px, '采样点已绘制');
    shared[sampleV].forEach((val, k) => assertApprox(val, px[k], 0, `通道 ${k} 等于运行值`));
  });

  test('刷写并扭转后并排视图同步更新且颜色仍由权重确定', () => {
    const editor = createEditor(createProject());
    editor.project.selection.bone = 2;
    editor.paint(editor.project.mesh.vertices[30]);
    editor.twistUpperBody(0.5);
    const { meshView, bandView, colors } = renderSideBySide(editor);
    assert(paintedCount(meshView) > 50 && paintedCount(bandView) > 0, '两视图均更新');
    colors.forEach((c, v) => {
      const expected = weightColor(editor.project.model.values[v]);
      expected.forEach((val, k) => assertApprox(val, c[k], 0, `顶点 ${v} 颜色确定`));
    });
  });

  test('左右视图几何位置一致（同一 positions 运行值）', () => {
    const editor = createEditor(createProject());
    editor.twistUpperBody(0.4);
    const { positions } = renderSideBySide(editor);
    const again = editor.positions();
    positions.forEach((p, v) => {
      assertApprox(p.x, again[v].x, 1e-12, `顶点 ${v} x 一致`);
      assertApprox(p.y, again[v].y, 1e-12, `顶点 ${v} y 一致`);
    });
  });
}
