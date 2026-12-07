// 独立复核：从序列化工程重新载入，用独立实现推导权重色带并与运行值比对
// 本文件刻意不复用 colorbands.js / mesh.js 的实现，公式与颜色转换独立书写

function independentHsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))];
}

const INDEP_HUES = [0, 130, 220];

function segDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

// 独立重推导：距离反平方衰减后归一化（与建模公式同源但独立实现，仅适用于未刷写顶点）
export function deriveBindWeights(project) {
  const bones = project.chain.bones;
  return project.mesh.vertices.map((p) => {
    const raw = bones.map((b) => {
      const d = segDistance(p.x, p.y, b.head.x, b.head.y, b.tail.x, b.tail.y);
      return 1 / ((d + 1) * (d + 1));
    });
    const sum = raw.reduce((s, v) => s + v, 0);
    return raw.map((v) => v / sum);
  });
}

function mixBandColor(weights) {
  let r = 0, g = 0, b = 0;
  weights.forEach((w, i) => {
    const [cr, cg, cb] = independentHsl(INDEP_HUES[i], 0.85, 0.55);
    r += w * cr;
    g += w * cg;
    b += w * cb;
  });
  return [Math.round(r), Math.round(g), Math.round(b)];
}

// 完整复核：权重和稳定、未刷写顶点与几何推导一致、独立色带与运行色带一致
export function reviewProject(project, runtimeColors) {
  const derived = deriveBindWeights(project);
  const painted = new Set(project.paintedVertices || []);
  const report = {
    vertexCount: project.mesh.vertices.length,
    sumFailures: [],
    geometryMismatches: [],
    colorMismatches: [],
    checkedColors: 0,
  };
  const TOL_SUM = 1e-9;
  const TOL_W = 1e-6;
  const TOL_RGB = 2;

  project.model.values.forEach((w, v) => {
    const sum = w.reduce((s, x) => s + x, 0);
    if (Math.abs(sum - 1) > TOL_SUM) report.sumFailures.push({ vertex: v, sum });

    if (!painted.has(v)) {
      for (let b = 0; b < w.length; b++) {
        if (Math.abs(w[b] - derived[v][b]) > TOL_W) {
          report.geometryMismatches.push({ vertex: v, bone: b, runtime: w[b], derived: derived[v][b] });
        }
      }
    }

    const expected = mixBandColor(w);
    const actual = runtimeColors[v];
    report.checkedColors++;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(expected[k] - actual[k]) > TOL_RGB) {
        report.colorMismatches.push({ vertex: v, channel: k, expected: expected[k], actual: actual[k] });
        break;
      }
    }
  });

  report.pass =
    report.sumFailures.length === 0 &&
    report.geometryMismatches.length === 0 &&
    report.colorMismatches.length === 0;
  return report;
}
