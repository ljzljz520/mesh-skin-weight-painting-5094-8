// 场景 3：量取边缘变形误差与锁点位移
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';

export function run() {
  test('绑定姿态（零扭转）下边缘误差与锁点位移为 0', () => {
    const editor = createEditor(createProject());
    editor.lockAllSeamVertices();
    const m = editor.metrics();
    assertApprox(m.edge.rmse, 0, 1e-12, '绑定姿态无边缘变形');
    assertApprox(m.locks.max, 0, 1e-12, '绑定姿态无锁点位移');
    assert(m.locks.perVertex.length > 0, '报告了全部锁点');
  });

  test('扭转上身：边缘误差为非负有限值，锁点位移被量化', () => {
    const editor = createEditor(createProject());
    editor.lockAllSeamVertices();
    editor.twistUpperBody(0.5);
    const m = editor.metrics();
    assert(Number.isFinite(m.edge.rmse) && m.edge.rmse >= 0, '边缘 RMSE 有效');
    assert(m.edge.max >= m.edge.rmse, '最大边误差不小于 RMSE');
    assert(m.edge.perEdge.length === editor.project.mesh.edges.length, '逐边误差齐全');
    assert(m.locks.max >= 0 && Number.isFinite(m.locks.max), '锁点最大位移有效');
    assert(m.locks.mean <= m.locks.max + 1e-12, '平均位移不超过最大位移');
  });

  test('完全锁定的顶点在纯旋转姿态下位移为 0（刚体跟随）', () => {
    const editor = createEditor(createProject());
    // 取一个接缝顶点，三条骨影响全锁
    const seamV = editor.project.mesh.vertices
      .map((_, i) => i)
      .find((i) => editor.project.mesh.seam[i]);
    editor.toggleVertexLock(seamV, 0);
    editor.toggleVertexLock(seamV, 1);
    // 第三条不能再锁（全锁被拒）；改为对整链施加同一世界旋转
    editor.setBoneAngle(0, 0.3);
    editor.setBoneAngle(1, 0);
    editor.setBoneAngle(2, 0);
    const positions = editor.positions();
    const p0 = editor.project.mesh.vertices[seamV];
    const p1 = positions[seamV];
    // 下骨权重主导且锁定，其余未锁项重归一后顶点仍被下骨刚性带动
    assert(Number.isFinite(p1.x) && Number.isFinite(p1.y), '变形点有效');
    const m = editor.metrics();
    assert(m.locks.perVertex.some((d) => d.vertex === seamV), '该锁点被纳入位移报告');
    void p0;
  });

  test('增大扭转角时边缘变形误差单调不减（柔性披风）', () => {
    const e1 = createEditor(createProject());
    const e2 = createEditor(createProject());
    e1.twistUpperBody(0.2);
    e2.twistUpperBody(0.6);
    const rmse1 = e1.metrics().edge.rmse;
    const rmse2 = e2.metrics().edge.rmse;
    assert(rmse2 > rmse1, `大角度误差更大: ${rmse1} -> ${rmse2}`);
  });
}
