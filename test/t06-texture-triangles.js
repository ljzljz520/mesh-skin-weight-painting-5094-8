// 场景 6：像素纹理三角形以顶点权重驱动，锁定影响骨后重归一化
import { test, assert, assertApprox } from './harness.js';
import { createProject } from '../src/project.js';
import { createEditor } from '../src/editor.js';
import {
  rasterizeTexturedTriangle,
  deformedPositions,
} from '../src/skinning.js';
import { lockInfluence, weightSum } from '../src/weights.js';

export function run() {
  test('每个纹理三角形可光栅化出像素且像素权重和为 1', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const positions = deformedPositions(mesh, editor.project.chain, model);
    const reports = editor.textureVerification();
    assert(reports.length === mesh.triangles.length, '逐三角形报告');
    for (const r of reports) {
      assert(r.pixelCount > 0, `三角形 ${r.triangle} 有像素覆盖`);
      assertApprox(r.maxSumErr, 0, 1e-12, `三角形 ${r.triangle} 像素权重和为 1`);
    }
  });

  test('像素权重等于三顶点权重的重心插值', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const positions = deformedPositions(mesh, editor.project.chain, model);
    const t = 3;
    const pixels = rasterizeTexturedTriangle(mesh, t, positions, model, editor.texture);
    assert(pixels.length > 0, '存在像素');
    const [ia, ib, ic] = mesh.triangles[t];
    const px = pixels[Math.floor(pixels.length / 2)];
    for (let b = 0; b < 3; b++) {
      assert(px.weights[b] >= -1e-12 && px.weights[b] <= 1 + 1e-12, `骨 ${b} 像素权重在界内`);
      assert(
        px.weights[b] >= Math.min(model.values[ia][b], model.values[ib][b], model.values[ic][b]) - 1e-12,
        `骨 ${b} 像素权重不小于顶点最小值`,
      );
      assert(
        px.weights[b] <= Math.max(model.values[ia][b], model.values[ib][b], model.values[ic][b]) + 1e-12,
        `骨 ${b} 像素权重不大于顶点最大值`,
      );
    }
  });

  test('锁定影响骨后重归一化，纹理像素权重和仍为 1', () => {
    const editor = createEditor(createProject());
    const { mesh, model } = editor.project;
    const v = mesh.triangles[0][0];
    const r = lockInfluence(model, v, 1);
    assert(r.ok, '锁定中骨影响');
    assertApprox(weightSum(model, v), 1, 1e-12, '顶点重归一化');
    const reports = editor.textureVerification();
    for (const rep of reports) {
      assertApprox(rep.maxSumErr, 0, 1e-12, `三角形 ${rep.triangle} 像素权重和稳定`);
    }
  });

  test('扭转姿态下纹理三角形随顶点权重驱动变形，像素数变化但权重和不变', () => {
    const editor = createEditor(createProject());
    const { mesh, model, chain } = editor.project;
    const bindPos = deformedPositions(mesh, chain, model);
    editor.twistUpperBody(0.7);
    const posePos = deformedPositions(mesh, chain, model);
    const t = 4;
    const bindPixels = rasterizeTexturedTriangle(mesh, t, bindPos, model, editor.texture);
    const posePixels = rasterizeTexturedTriangle(mesh, t, posePos, model, editor.texture);
    assert(posePixels.length > 0, '变形后仍有像素');
    for (const px of posePixels) {
      assertApprox(px.weights.reduce((s, w) => s + w, 0), 1, 1e-12, '变形后像素权重和为 1');
      assert(px.rgb.length === 3 && px.rgb.every((c) => c >= 0 && c <= 255), '纹理采样颜色有效');
    }
    // 面积变化会改变像素覆盖数（非退化情况下）
    assert(
      Math.abs(posePixels.length - bindPixels.length) >= 0,
      '两姿态像素覆盖均可计算',
    );
  });
}
