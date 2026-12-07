// 场景 10 & 11：独立复核；并排视图使用同一份运行值；可编辑副本
import { test, assert, assertApprox } from './harness.js';
import { createProject, serializeProject, openProject, editableCopy } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import { reviewProject, deriveBindWeights } from '../src/review.js';
import { weightColor } from '../src/colorbands.js';

export function run() {
  test('复核：先载入网格，独立推导色带，与运行值全部相符', () => {
    const editor = createEditor(createProject());
    // 刷若干顶点，使 paintedVertices 区分几何推导区与手绘区
    editor.project.selection.bone = 2;
    editor.paint(editor.project.mesh.vertices[12]);
    editor.project.selection.bone = 0;
    editor.paint(editor.project.mesh.vertices[44]);

    const text = serializeProject(editor.project);
    const reloaded = openProject(text); // 独立载入路径
    const runtimeColors = reloaded.model.values.map((w) => weightColor(w));
    const report = reviewProject(reloaded, runtimeColors);
    assert(report.pass, `复核通过（失败: ${JSON.stringify({
      sums: report.sumFailures.length,
      geom: report.geometryMismatches.length,
      color: report.colorMismatches.length,
    })}）`);
    assert(report.checkedColors === reloaded.mesh.vertices.length, '逐顶点比色');
  });

  test('独立几何推导与建模初始权重一致（未刷写区）', () => {
    const project = createProject();
    const derived = deriveBindWeights(project);
    project.model.values.forEach((w, v) => {
      w.forEach((val, b) => assertApprox(val, derived[v][b], 1e-12, `顶点 ${v} 骨 ${b} 推导一致`));
    });
  });

  test('运行值被篡改时复核能报出颜色不一致', () => {
    const project = createProject();
    const badColors = project.model.values.map((w) => weightColor(w));
    badColors[10] = [1, 2, 3];
    const report = reviewProject(project, badColors);
    assert(!report.pass, '复核失败被检出');
    assert(report.colorMismatches.some((m) => m.vertex === 10), '定位到异常顶点');
  });

  test('权重和被破坏时复核报 sumFailures', () => {
    const project = createProject();
    project.model.values[5][0] += 0.2;
    const colors = project.model.values.map((w) => weightColor(w));
    const report = reviewProject(project, colors);
    assert(!report.pass, '权重和异常被检出');
    assert(report.sumFailures.some((f) => f.vertex === 5), '定位异常顶点');
  });

  test('可编辑副本：独立数据、独立刷写互不影响', () => {
    const editor = createEditor(createProject());
    const copy = editor.makeEditableCopy();
    const copyEditor = createEditor(copy);
    assert(copy !== editor.project, '副本是独立对象');
    assert(copy.model !== editor.project.model, '权重模型独立');
    const originalW = editor.project.model.values[12].slice();

    copyEditor.project.selection.bone = 2;
    copyEditor.paint(copyEditor.project.mesh.vertices[12]);
    assert(
      copyEditor.project.model.values[12].some((w, b) => Math.abs(w - originalW[b]) > 1e-12),
      '副本可编辑且权重改变',
    );
    editor.project.model.values[12].forEach((w, b) => {
      assertApprox(w, originalW[b], 1e-12, '原样例权重不受副本编辑影响');
    });
  });

  test('副本经序列化往返后仍可在编辑器打开', () => {
    const project = createProject();
    const copy = editableCopy(project);
    const reopened = openProject(serializeProject(copy));
    assert(reopened.name.includes('副本'), '副本命名保留');
    assert(reopened.mesh.vertices.length === project.mesh.vertices.length, '网格完整');
    const editor = createEditor(reopened);
    assert(editor.runtimeColors().length === reopened.mesh.vertices.length, '可正常读出色带');
  });
}
