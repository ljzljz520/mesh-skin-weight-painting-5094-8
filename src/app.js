// 纸偶动画编辑器 UI：双画布并排、骨条拖动、权重笔刷、锁骨、复核、解释
import { createProject, serializeProject, openProject, editableCopy } from './project.js';
import { createEditor } from './editor.js';
import { drawScene, drawBandView, drawSumStrip } from './renderer.js';
import { reviewProject } from './review.js';
import { weightColor, rgbCss, boneColor } from './colorbands.js';
import { boneEndpoints } from './bones.js';
import { dist } from './math2d.js';

const BONE_NAMES = ['lower 下骨', 'middle 中骨', 'upper 上骨'];

const state = {
  project: createProject(),
  editor: null,
  tool: 'paint',
  dragBone: null,
  brush: null,
  showTexture: false,
  copies: [],
};
state.editor = createEditor(state.project);

const meshCanvas = document.getElementById('mesh-canvas');
const bandCanvas = document.getElementById('band-canvas');
const sumCanvas = document.getElementById('sum-canvas');
const mctx = meshCanvas.getContext('2d');
const bctx = bandCanvas.getContext('2d');
const sctx = sumCanvas.getContext('2d');

function canvasPoint(canvas, ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (canvas.width / rect.width),
    y: (ev.clientY - rect.top) * (canvas.height / rect.height),
  };
}

function render() {
  drawScene(mctx, state.editor, { showTexture: state.showTexture, brush: state.brush });
  drawBandView(bctx, state.editor);
  drawSumStrip(sctx, state.editor);
  renderMetrics();
  renderWeightsTable();
}

function renderMetrics() {
  const m = state.editor.metrics();
  document.getElementById('metrics').innerHTML = `
    <tr><td>边缘变形 RMSE</td><td>${m.edge.rmse.toExponential(3)}</td></tr>
    <tr><td>最大边相对误差</td><td>${m.edge.max.toExponential(3)}</td></tr>
    <tr><td>锁点最大位移</td><td>${m.locks.max.toFixed(3)} px</td></tr>
    <tr><td>锁点平均位移</td><td>${m.locks.mean.toFixed(3)} px</td></tr>
    <tr><td>已刷顶点数</td><td>${state.project.paintedVertices.length}</td></tr>
    <tr><td>历史位置</td><td>${state.editor.history.index} / ${state.editor.history.stack.length - 1}</td></tr>
  `;
}

function renderWeightsTable() {
  const sel = document.getElementById('vertex-pick').value | 0;
  const w = state.project.model.values[sel];
  const locked = state.project.model.locked[sel];
  document.getElementById('weight-table').innerHTML = w
    .map((x, b) => `
      <tr>
        <td><span class="dot" style="background:${rgbCss(boneColor(b))}"></span>${BONE_NAMES[b]}</td>
        <td>${x.toFixed(4)}</td>
        <td>${locked[b] ? '🔒 已锁' : '可编辑'}</td>
      </tr>`)
    .join('');
}

// ---------- 画布交互 ----------
meshCanvas.addEventListener('mousemove', (ev) => {
  const p = canvasPoint(meshCanvas, ev);
  state.brush = p;
  if (state.dragBone !== null) {
    const chain = state.project.chain;
    const i = state.dragBone;
    const head = boneEndpoints(chain, i).head;
    const pointerAngle = Math.atan2(p.y - head.y, p.x - head.x);
    const bindAngle = Math.atan2(
      chain.bones[i].tail.y - chain.bones[i].head.y,
      chain.bones[i].tail.x - chain.bones[i].head.x,
    );
    if (i === 0) {
      chain.bones[i].angle = pointerAngle - bindAngle;
    } else {
      // 父骨当前世界角 = 绑定角 + 父骨累积局部角
      const parentBind = Math.atan2(
        chain.bones[i - 1].tail.y - chain.bones[i - 1].head.y,
        chain.bones[i - 1].tail.x - chain.bones[i - 1].head.x,
      );
      const parentCurrent = parentBind + chain.bones[i - 1].angle;
      chain.bones[i].angle = pointerAngle - parentCurrent;
    }
  }
  render();
});

meshCanvas.addEventListener('mousedown', (ev) => {
  const p = canvasPoint(meshCanvas, ev);
  if (state.tool === 'pose') {
    const chain = state.project.chain;
    for (let i = 0; i < chain.bones.length; i++) {
      const { head, tail } = boneEndpoints(chain, i);
      if (dist(p, tail) < 14 || dist(p, head) < 14) {
        state.dragBone = i;
        return;
      }
    }
    return;
  }
  const nearest = nearestVertex(p);
  if (state.tool === 'lock') {
    const bone = state.project.selection.bone;
    const r = state.editor.toggleVertexLock(nearest, bone);
    flash(r.ok ? `顶点 ${nearest} 骨 ${bone} 锁定状态已切换` : `拒绝：${r.reason}`);
  } else {
    const mode = state.project.selection.mode;
    const result = state.editor.paint(state.project.mesh.vertices[nearest], mode);
    flash(
      `笔划：接受 ${result.accepted.length} 顶点` +
      (result.rejected.length ? `，拆出/拒绝 ${result.rejected.length} 顶点（${result.rejected[0].reason}）` : ''),
    );
    if (result.rejected.length && mode === 'split') {
      document.getElementById('split-panel').style.display = 'block';
      state.lastRejected = result.rejected.map((r) => r.vertex);
    }
  }
  render();
});

window.addEventListener('mouseup', () => { state.dragBone = null; });
meshCanvas.addEventListener('mouseleave', () => { state.brush = null; render(); });

function nearestVertex(p) {
  let best = 0;
  let bestD = Infinity;
  state.editor.positions().forEach((q, v) => {
    const d = dist(p, q);
    if (d < bestD) { bestD = d; best = v; }
  });
  return best;
}

// ---------- 控件 ----------
document.querySelectorAll('.bone-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.project.selection.bone = btn.dataset.bone | 0;
    document.querySelectorAll('.bone-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    render();
  });
});

document.getElementById('mode-select').addEventListener('change', (ev) => {
  state.project.selection.mode = ev.target.value;
});
document.getElementById('radius').addEventListener('input', (ev) => {
  state.project.selection.radius = ev.target.value | 0;
  document.getElementById('radius-val').textContent = ev.target.value;
});
document.getElementById('strength').addEventListener('input', (ev) => {
  state.project.selection.strength = +ev.target.value;
  document.getElementById('strength-val').textContent = ev.target.value;
});
document.getElementById('tool-paint').addEventListener('click', () => { state.tool = 'paint'; flash('工具：权重笔刷'); });
document.getElementById('tool-lock').addEventListener('click', () => { state.tool = 'lock'; flash('工具：锁定影响骨（点顶点）'); });
document.getElementById('tool-pose').addEventListener('click', () => { state.tool = 'pose'; flash('工具：拖动骨条扭转上身'); });
document.getElementById('texture-toggle').addEventListener('change', (ev) => {
  state.showTexture = ev.target.checked;
  render();
});

document.getElementById('undo').addEventListener('click', () => {
  flash(state.editor.undoStroke() ? '已撤销一笔' : '没有可撤销的操作');
  render();
});
document.getElementById('redo').addEventListener('click', () => {
  flash(state.editor.redoStroke() ? '已重做一笔' : '没有可重做的操作');
  render();
});
document.getElementById('lock-seam').addEventListener('click', () => {
  const touched = state.editor.lockAllSeamVertices();
  flash(`接缝顶点全部锁定：${touched.length} 个顶点，权重和逐顶点稳定`);
  render();
});
document.getElementById('twist').addEventListener('click', () => {
  state.editor.twistUpperBody(0.5);
  flash('上身扭转 0.5 rad（上骨 + 中骨联动）');
  render();
});
document.getElementById('reset-pose').addEventListener('click', () => {
  state.project.chain.bones.forEach((b) => { b.angle = 0; });
  render();
});

// 拆分笔划的后续处理：改刷另一条未锁骨
document.getElementById('apply-split').addEventListener('click', () => {
  const target = document.getElementById('split-bone').value | 0;
  const r = state.editor.paintSplit(state.lastRejected || [], target, state.project.selection.strength);
  flash(`拆分笔划改刷骨 ${target}：处理 ${r.accepted.length} 顶点`);
  document.getElementById('split-panel').style.display = 'none';
  render();
});

// ---------- 复核 ----------
document.getElementById('review').addEventListener('click', () => {
  const text = serializeProject(state.project);
  const reloaded = openProject(text);
  const runtimeColors = reloaded.model.values.map((w) => weightColor(w));
  const report = reviewProject(reloaded, runtimeColors);
  const el = document.getElementById('review-result');
  el.className = report.pass ? 'pass' : 'fail';
  el.textContent = report.pass
    ? `复核通过：${report.checkedColors} 顶点色带独立推导一致，权重和全部稳定`
    : `复核失败：和异常 ${report.sumFailures.length}，几何不一致 ${report.geometryMismatches.length}，颜色不一致 ${report.colorMismatches.length}`;
});

// ---------- 可编辑副本 ----------
document.getElementById('make-copy').addEventListener('click', () => {
  const copy = editableCopy(state.project);
  state.copies.push(copy);
  const sel = document.getElementById('active-mesh');
  const opt = document.createElement('option');
  opt.value = String(state.copies.length);
  opt.textContent = copy.name;
  sel.appendChild(opt);
  sel.value = String(state.copies.length);
  flash(`已创建可编辑副本：${copy.name}`);
});
document.getElementById('active-mesh').addEventListener('change', (ev) => {
  const idx = ev.target.value | 0;
  const target = idx === 0 ? state.project : state.copies[idx - 1];
  state.project = target;
  state.editor = createEditor(target);
  render();
});

// ---------- 打开 / 保存工程 ----------
document.getElementById('save-file').addEventListener('click', () => {
  const blob = new Blob([serializeProject(state.project)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.project.name.replace(/\s+/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
});
document.getElementById('open-file').addEventListener('change', (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      state.project = openProject(String(reader.result));
      state.editor = createEditor(state.project);
      flash(`已在编辑器打开：${state.project.name}`);
      render();
    } catch (err) {
      flash(`打开失败：${err.message}`);
    }
  };
  reader.readAsText(file);
});

// ---------- 变化解释 ----------
document.getElementById('vertex-pick').addEventListener('change', render);
document.getElementById('explain').addEventListener('click', () => {
  const v = document.getElementById('vertex-pick').value | 0;
  state.editor.setBoneAngle(2, +document.getElementById('explain-angle').value);
  const ex = state.editor.explainChange(v);
  const rows = ex.parts
    .map((p) => {
      const mag = Math.hypot(p.contribution.x, p.contribution.y);
      return `<tr>
        <td><span class="dot" style="background:${rgbCss(boneColor(p.bone))}"></span>${p.name}</td>
        <td>${p.weight.toFixed(4)}</td>
        <td>(${p.contribution.x.toFixed(2)}, ${p.contribution.y.toFixed(2)})</td>
        <td>${mag.toFixed(3)} px</td>
      </tr>`;
    })
    .join('');
  document.getElementById('explain-result').innerHTML = `
    <p>顶点 ${v} 总位移：(${ (ex.total.x - ex.bind.x).toFixed(2) }, ${(ex.total.y - ex.bind.y).toFixed(2) })，
    各骨贡献向量之和与总位移一致。色带越浓（权重越大）的骨拉动越大。</p>
    <table><tr><th>骨</th><th>权重（色带）</th><th>贡献向量</th><th>模长</th></tr>${rows}</table>`;
  render();
});

function flash(msg) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = 'show';
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => { el.className = ''; }, 4000);
}

// 顶点选择下拉
const pick = document.getElementById('vertex-pick');
for (let i = 0; i < state.project.mesh.vertices.length; i++) {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = `顶点 ${i}${state.project.mesh.seam[i] ? '（接缝）' : ''}`;
  pick.appendChild(opt);
}

render();
