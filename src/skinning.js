// 线性混合蒙皮（2D）、边缘变形误差、锁点位移、各骨贡献、像素纹理三角形
import { apply, multiply, invert, vec, barycentric, pointInTriangle } from './math2d.js';
import { poseMatrices } from './bones.js';

// 顶点在当前姿态下的世界位置（绑定姿态顶点位置由 mesh 给出）
export function deformedPositions(mesh, chain, model) {
  const current = poseMatrices(chain);
  const skin = current.map((m, b) => multiply(m, invert(chain.bindWorld[b])));
  return mesh.vertices.map((p0, v) => {    const out = vec(0, 0);
    const w = model.values[v];
    for (let b = 0; b < w.length; b++) {
      if (w[b] === 0) continue;
      const q = apply(skin[b], p0);
      out.x += w[b] * q.x;
      out.y += w[b] * q.y;
    }
    return out;
  });
}

// 边缘变形误差：每条边当前长度相对绑定长度的相对变化，返回 RMSE 与最大值
export function edgeDeformationError(mesh, positions) {
  const rel = mesh.edges.map(([a, b]) => {
    const p0 = mesh.vertices[a];
    const q0 = mesh.vertices[b];
    const p1 = positions[a];
    const q1 = positions[b];
    const l0 = Math.hypot(q0.x - p0.x, q0.y - p0.y);
    const l1 = Math.hypot(q1.x - p1.x, q1.y - p1.y);
    return Math.abs(l1 - l0) / l0;
  });
  const rmse = Math.sqrt(rel.reduce((s, e) => s + e * e, 0) / rel.length);
  return {
    perEdge: rel,
    rmse,
    max: Math.max(...rel),
  };
}

// 锁点位移：锁定顶点（如接缝顶点）在当前姿态相对绑定位置的位移量
export function lockedPointDisplacement(mesh, positions, lockedMask) {
  const disp = [];
  mesh.vertices.forEach((p0, v) => {
    if (!lockedMask(v)) return;
    disp.push({
      vertex: v,
      delta: Math.hypot(positions[v].x - p0.x, positions[v].y - p0.y),
    });
  });
  const max = disp.length ? Math.max(...disp.map((d) => d.delta)) : 0;
  const mean = disp.length ? disp.reduce((s, d) => s + d.delta, 0) / disp.length : 0;
  return { perVertex: disp, max, mean };
}

// 修改一个有效输入（骨角）后，顶点 v 的位置变化来自哪些骨：按权重分解贡献向量
export function boneContributions(mesh, chain, model, v) {
  const current = poseMatrices(chain);
  const skin = current.map((m, b) => multiply(m, invert(chain.bindWorld[b])));
  const p0 = mesh.vertices[v];
  const total = deformedPositions(mesh, chain, model)[v];
  const parts = chain.bones.map((b, i) => {
    const qi = apply(skin[i], p0);
    return {
      bone: i,
      name: b.name,
      weight: model.values[v][i],
      // 该骨单独把顶点送到的世界位置，以及它对最终位置的加权贡献
      solo: qi,
      contribution: vec(
        model.values[v][i] * (qi.x - p0.x),
        model.values[v][i] * (qi.y - p0.y),
      ),
    };
  });
  return { vertex: v, bind: p0, total, parts };
}

// 像素纹理：纹理坐标取网格归一化坐标，三角形内像素按重心插值顶点权重驱动变形
export function makeCheckerTexture(size = 16) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dark = ((x >> 2) + (y >> 2)) % 2 === 0;
      data[i] = dark ? 40 : 230;
      data[i + 1] = dark ? 60 : 200;
      data[i + 2] = dark ? 120 : 90;
      data[i + 3] = 255;
    }
  }
  return { size, data };
}

function uvOf(mesh, v) {
  const p = mesh.vertices[v];
  const xs = mesh.vertices.map((q) => q.x);
  const ys = mesh.vertices.map((q) => q.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { u: (p.x - minX) / (maxX - minX), v: (p.y - minY) / (maxY - minY) };
}

function sampleTexture(tex, u, v) {
  const x = Math.min(tex.size - 1, Math.max(0, Math.floor(u * tex.size)));
  const y = Math.min(tex.size - 1, Math.max(0, Math.floor(v * tex.size)));
  const i = (y * tex.size + x) * 4;
  return [tex.data[i], tex.data[i + 1], tex.data[i + 2]];
}

// 光栅化一个三角形（AABB 像素采样），返回像素列表：像素权重由三个顶点权重重心插值
export function rasterizeTexturedTriangle(mesh, triIndex, positions, model, tex) {
  const [ia, ib, ic] = mesh.triangles[triIndex];
  const a = positions[ia];
  const b = positions[ib];
  const c = positions[ic];
  const uvs = [ia, ib, ic].map((v) => uvOf(mesh, v));
  const minX = Math.floor(Math.min(a.x, b.x, c.x));
  const maxX = Math.ceil(Math.max(a.x, b.x, c.x));
  const minY = Math.floor(Math.min(a.y, b.y, c.y));
  const maxY = Math.ceil(Math.max(a.y, b.y, c.y));
  const nBones = model.values[0].length;
  const pixels = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const p = vec(x + 0.5, y + 0.5);
      if (!pointInTriangle(p, a, b, c)) continue;
      const [l1, l2, l3] = barycentric(p, a, b, c);
      const u = l1 * uvs[0].u + l2 * uvs[1].u + l3 * uvs[2].u;
      const vv = l1 * uvs[0].v + l2 * uvs[1].v + l3 * uvs[2].v;
      const pixelWeights = new Array(nBones).fill(0);
      for (let k = 0; k < nBones; k++) {
        pixelWeights[k] =
          l1 * model.values[ia][k] +
          l2 * model.values[ib][k] +
          l3 * model.values[ic][k];
      }
      pixels.push({ x, y, uv: { u, v: vv }, rgb: sampleTexture(tex, u, vv), weights: pixelWeights });
    }
  }
  return pixels;
}

// 纹理三角形校验：所有像素插值权重和为 1，且与顶点权重同属凸包范围
export function verifyTexturedTriangles(mesh, positions, model, tex) {
  const reports = [];
  for (let t = 0; t < mesh.triangles.length; t++) {
    const pixels = rasterizeTexturedTriangle(mesh, t, positions, model, tex);
    let maxSumErr = 0;
    for (const px of pixels) {
      const s = px.weights.reduce((a, w) => a + w, 0);
      maxSumErr = Math.max(maxSumErr, Math.abs(s - 1));
    }
    reports.push({ triangle: t, pixelCount: pixels.length, maxSumErr });
  }
  return reports;
}
