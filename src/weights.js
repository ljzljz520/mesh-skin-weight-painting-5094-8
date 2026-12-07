// 权重模型：锁定影响骨、归一化、笔划刷写与互斥策略
import { dist } from './math2d.js';

const EPS = 1e-9;

export function weightSum(model, v) {
  return model.values[v].reduce((s, w) => s + w, 0);
}

export function allSums(model) {
  return model.values.map((_, v) => weightSum(model, v));
}

// 锁定/解锁某顶点的某条影响骨；锁定后立即对未锁项重归一化
export function toggleLock(model, v, boneId) {
  const n = model.values[0].length;
  const before = model.locked[v][boneId];
  const next = model.locked[v].slice();
  next[boneId] = !before;
  // 全部锁定时不允许再锁（该顶点将失去可编辑自由度）
  if (next.every(Boolean)) return { ok: false, reason: 'all-bones-locked' };
  const result = renormalizeVertex(model.values[v], next);
  if (!result.ok) return { ok: false, reason: result.reason };
  model.locked[v] = next;
  model.values[v] = result.values;
  return { ok: true };
}

export function lockInfluence(model, v, boneId) {
  if (model.locked[v][boneId]) return { ok: true };
  return toggleLock(model, v, boneId);
}

export function unlockInfluence(model, v, boneId) {
  if (!model.locked[v][boneId]) return { ok: true };
  return toggleLock(model, v, boneId);
}

// 对单顶点：保持锁定项不变，把未锁项按比例缩放到使总和为 1
export function renormalizeVertex(weights, locked) {
  const n = weights.length;
  let lockedSum = 0;
  let unlockedSum = 0;
  for (let i = 0; i < n; i++) {
    if (locked[i]) lockedSum += weights[i];
    else unlockedSum += weights[i];
  }
  if (lockedSum > 1 + EPS) return { ok: false, reason: 'locked-sum-exceeds-one' };
  const target = 1 - lockedSum;
  const out = weights.slice();
  if (unlockedSum <= EPS) {
    // 未锁项没有存量可分摊：平均分配剩余量
    const free = locked.map((l) => !l);
    const count = free.filter(Boolean).length;
    for (let i = 0; i < n; i++) if (free[i]) out[i] = target / count;
  } else {
    const k = target / unlockedSum;
    for (let i = 0; i < n; i++) if (!locked[i]) out[i] = weights[i] * k;
  }
  return { ok: true, values: out };
}

// 接缝顶点全部锁定：锁定每条骨影响并做一次重归一化
export function lockSeamVertices(mesh, model) {
  const n = model.values[0].length;
  const touched = [];
  mesh.vertices.forEach((_, v) => {
    if (!mesh.seam[v]) return;
    const locked = new Array(n).fill(true);
    const result = renormalizeVertex(model.values[v], locked);
    if (!result.ok) throw new Error(`seam vertex ${v}: ${result.reason}`);
    model.locked[v] = locked;
    model.values[v] = result.values;
    touched.push(v);
  });
  return touched;
}

export function cloneModel(model) {
  return {
    values: model.values.map((row) => row.map((w) => w)),
    locked: model.locked.map((row) => row.map((l) => l)),
  };
}

// 笔划内单顶点的权重迁移（保持总和为 1）
function transfer(weights, target, amount) {
  const donors = weights
    .map((w, b) => ({ b, w }))
    .filter((d) => d.b !== target && d.w > EPS)
    .sort((a, b2) => b2.w - a.w);
  let need = Math.min(amount, 1 - weights[target]);
  const out = weights.slice();
  for (const d of donors) {
    if (need <= EPS) break;
    const take = Math.min(d.w, need);
    out[d.b] -= take;
    out[target] += take;
    need -= take;
  }
  return out;
}

function applyToVertex(model, v, target, amount) {
  const locked = model.locked[v];
  if (locked[target]) {
    return { feasible: false, reason: 'target-bone-locked', weights: model.values[v].slice() };
  }
  const proposed = transfer(model.values[v], target, amount);
  const result = renormalizeVertex(proposed, locked);
  if (!result.ok) return { feasible: false, reason: result.reason, weights: model.values[v].slice() };
  return { feasible: true, weights: result.values };
}

// 笔划刷写。
// mode = 'redistribute'：目标骨被锁的顶点改刷未锁权重（迁移后对未锁项重归一化）；
// mode = 'split'：互斥顶点从笔划中拆出，由 rejected 返回，可作为独立笔划处理。
export function applyStroke(model, brush) {
  const { center, radius, targetBone, strength, mode } = brush;
  const accepted = [];
  const rejected = [];
  const before = cloneModel(model);

  for (let v = 0; v < model.values.length; v++) {
    const p = brush.positions[v];
    if (!p || dist(p, center) > radius) continue;
    const amount = strength;
    if (mode === 'split' && model.locked[v][targetBone]) {
      rejected.push({ vertex: v, reason: 'target-bone-locked' });
      continue;
    }
    const r = applyToVertex(model, v, targetBone, amount);
    if (!r.feasible) {
      if (mode === 'split') rejected.push({ vertex: v, reason: r.reason });
      // redistribute 模式下目标骨锁定：改为在未锁骨之间重新分配当前权重
      if (mode === 'redistribute' && r.reason === 'target-bone-locked') {
        const rn = renormalizeVertex(model.values[v], model.locked[v]);
        if (rn.ok) {
          model.values[v] = rn.values;
          accepted.push(v);
        } else {
          rejected.push({ vertex: v, reason: rn.reason });
        }
      }
      continue;
    }
    model.values[v] = r.weights;
    accepted.push(v);
  }

  return {
    accepted,
    rejected,
    undo: () => {
      model.values = before.values.map((row) => row.slice());
      model.locked = before.locked.map((row) => row.slice());
    },
  };
}

// 独立笔划：只处理被拆出的顶点（例如改刷另一条未锁骨）
export function applySplitStroke(model, vertices, targetBone, strength, positions) {
  const before = cloneModel(model);
  const done = [];
  for (const v of vertices) {
    if (model.locked[v][targetBone]) continue;
    const r = applyToVertex(model, v, targetBone, strength);
    if (r.feasible) {
      model.values[v] = r.weights;
      done.push(v);
    }
  }
  return {
    accepted: done,
    undo: () => {
      model.values = before.values.map((row) => row.slice());
      model.locked = before.locked.map((row) => row.slice());
    },
  };
}

export { EPS };
