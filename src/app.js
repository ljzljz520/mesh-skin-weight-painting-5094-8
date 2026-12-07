// 纸偶动画编辑器 UI：双画布并排、骨条拖动、权重笔刷、锁骨、复核、解释
import { createProject, serializeProject, openProject, editableCopy } from './project.js';
import { createEditor } from './editor.js';
import { drawScene, drawBandView, drawSumStrip } from './renderer.js';
import { reviewProject } from './review.js';
import { weightColor, rgbCss, boneColor } from './colorbands.js';
import { boneEndpoints } from './bones.js';
import { dist } from './math2d.js';
import {
  createEmbroideryController,
  drawEmbroideryOverlay,
  drawCutPiecePreview,
  buildCutPieceArtifact,
  deliverCutPiece,
  reviewEmbroidery,
  reviewAfterRoundTrip,
  captureDivergentRun,
  reverifyDivergentRecord,
} from './embroidery.js';

const BONE_NAMES = ['lower 下骨', 'middle 中骨', 'upper 上骨'];

const state = {
  project: createProject(),
  editor: null,
  emb: null,
  tool: 'paint',
  dragBone: null,
  brush: null,
  showTexture: false,
  copies: [],
};
state.editor = createEditor(state.project);
state.emb = createEmbroideryController(state.project);

const meshCanvas = document.getElementById('mesh-canvas');
const bandCanvas = document.getElementById('band-canvas');
const sumCanvas = document.getElementById('sum-canvas');
const mctx = meshCanvas.getContext('2d');
const bctx = bandCanvas.getContext('2d');
const sctx = sumCanvas.getContext('2d');
const pieceCanvas = document.getElementById('piece-canvas');
const pctx = pieceCanvas ? pieceCanvas.getContext('2d') : null;

function $(id) {
  return document.getElementById(id);
}

function onEl(id, type, fn) {
  const el = $(id);
  if (el) el.addEventListener(type, fn);
  return el;
}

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
  renderEmbroideryViews();
  renderMetrics();
  renderWeightsTable();
}

// 刺绣叠加层（网格画布）与剪下的带字衣片预览（独立画布）
function renderEmbroideryViews() {
  if (!state.emb) return;
  try {
    drawEmbroideryOverlay(mctx, state.editor, state.emb, {
      pointer: state.tool === 'embroidery' ? state.brush : null,
    });
  } catch (err) {
    console.warn('刺绣网格叠加渲染失败：', err);
  }
  if (pctx && pieceCanvas) {
    try {
      drawCutPiecePreview(pctx, buildCutPieceArtifact(state.project));
    } catch (err) {
      console.warn('割片预览渲染失败：', err);
    }
  }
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
  if (state.tool === 'embroidery') {
    const r = state.emb.placeAtPoint(p, state.editor.positions());
    flash(
      `刺绣落位：指针处遮挡衣褶=${r.blocking || '无'}，采用衣褶=${r.resolvedFold || '自动'}，` +
      `裁片=${r.pieceId}，候选=${r.candidates.map((c) => c.foldId).join('/') || '无'}`,
    );
    syncEmbPanel();
    render();
    return;
  }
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

// ---------- 刺绣贴花落位（接进网格权重绘制图形入口） ----------
function populateEmbSelects() {
  const foldSel = $('emb-fold-select');
  if (foldSel && state.emb) {
    const scene = state.emb.scene();
    const current = state.project.embroidery.foldState.selectedFoldId || '';
    foldSel.innerHTML =
      `<option value="">自动：最上层遮挡衣褶</option>` +
      scene.folds
        .map((f) => `<option value="${f.id}">${f.name}（网格列 ${f.column}）</option>`)
        .join('');
    foldSel.value = current;
  }
  const pieceSel = $('emb-piece-select');
  if (pieceSel && state.emb) {
    pieceSel.innerHTML = state.emb.pieces
      .map((p) => `<option value="${p.id}">${p.name}</option>`)
      .join('');
    pieceSel.value = state.project.embroidery.patch.pieceId;
  }
}

function syncEmbPanel() {
  const patch = state.project.embroidery?.patch;
  if (!patch) return;
  const textEl = $('emb-text');
  if (textEl && document.activeElement !== textEl) textEl.value = patch.text;
  const sourceEl = $('emb-source');
  if (sourceEl) sourceEl.value = patch.source;
  const refEl = $('emb-reference');
  if (refEl) refEl.value = patch.reference;
  const rotEl = $('emb-rotation');
  if (rotEl && document.activeElement !== rotEl) rotEl.value = String(patch.rotationDeg);
  const rotVal = $('emb-rotation-val');
  if (rotVal) rotVal.textContent = `${patch.rotationDeg}°`;
  const foldSel = $('emb-fold-select');
  if (foldSel) foldSel.value = state.project.embroidery.foldState.selectedFoldId || '';
  const pieceSel = $('emb-piece-select');
  if (pieceSel) pieceSel.value = patch.pieceId;
}

function checksHtml(report) {
  return `<ul>${report.checks
    .map((c) => `<li class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? ` <span class="hint">${escapeHtml(c.detail)}</span>` : ''}</li>`)
    .join('')}</ul>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

function showEmbResult(html, pass) {
  const el = $('emb-result');
  if (!el) return;
  el.className = `emb-result ${pass ? 'pass' : 'fail'}`;
  el.innerHTML = html;
}

onEl('tool-embroidery', 'click', () => {
  state.tool = 'embroidery';
  flash('工具：刺绣贴花 —— 点击左侧披风画布落位；注意最上层衣褶会挡住指针，可在面板中显式选择目标褶');
});

onEl('emb-text', 'input', (ev) => {
  state.emb.setText(ev.target.value, { commit: false });
});
onEl('emb-text', 'change', () => {
  state.emb.commit();
  render();
});

onEl('emb-source', 'change', (ev) => {
  state.emb.setSource(ev.target.value);
  flash(`落位来源切换为：${ev.target.value === 'piece' ? '按裁片排（字样留在衣片正面）' : '跟随屏幕像素（用于对照褶背穿越故障）'}`);
  render();
});

onEl('emb-reference', 'change', (ev) => {
  state.emb.setReference(ev.target.value);
  flash(`印花正翻参照：${ev.target.value === 'front' ? '正（衣片正面）' : '翻（翻面镜像）'}`);
  render();
});

onEl('emb-flip-reference', 'click', () => {
  const next = state.emb.swapReference();
  const refEl = $('emb-reference');
  if (refEl) refEl.value = next;
  flash(`已调换印花正翻参照 → ${next === 'front' ? '正 · 衣片正面' : '翻 · 翻面镜像'}；成件坐标随之改变并可回读`);
  render();
});

onEl('emb-rotation', 'input', (ev) => {
  const deg = Number(ev.target.value) || 0;
  state.emb.setRotation(deg, { commit: false });
  const rotVal = $('emb-rotation-val');
  if (rotVal) rotVal.textContent = `${deg}°`;
  render();
});
onEl('emb-rotation', 'change', () => {
  state.emb.commit();
});

onEl('emb-fold-select', 'change', (ev) => {
  state.emb.selectFold(ev.target.value || null);
  flash(ev.target.value ? `已显式选中衣褶：${ev.target.value}（即使它被上层褶挡住）` : '已改为自动采用最上层遮挡衣褶');
  render();
});

onEl('emb-cycle-fold', 'click', () => {
  const scene = state.emb.scene();
  const ids = scene.folds.map((f) => f.id);
  const cur = state.project.embroidery.foldState.selectedFoldId;
  const idx = ids.indexOf(cur);
  const next = ids[(idx + 1 + ids.length) % ids.length];
  state.emb.selectFold(next);
  const sel = $('emb-fold-select');
  if (sel) sel.value = next;
  flash(`轮换选中衣褶：${scene.byId[next].name}（当前屏幕顶层=${scene.stack[0]}）`);
  render();
});

onEl('emb-simplify', 'click', () => {
  state.emb.simplifyFolds();
  populateEmbSelects();
  flash('网格简化完成：邻近衣褶甲(fold-c3)/乙(fold-c5)交换屏幕顺序，指针遮挡者由乙变为甲');
  render();
});

onEl('emb-restore-grid', 'click', () => {
  state.emb.restoreFolds();
  populateEmbSelects();
  flash('已恢复原始 9 列网格的衣褶登记顺序');
  render();
});

onEl('emb-piece-select', 'change', (ev) => {
  state.emb.selectPiece(ev.target.value);
  flash(`目标割片：${ev.target.value}`);
  render();
});

onEl('emb-place', 'click', () => {
  const r = state.emb.placeCurrent();
  syncEmbPanel();
  flash(`已在 ${r.pieceId} 中心落位「${state.project.embroidery.patch.text}」，采用衣褶=${r.resolvedFold || '无'}`);
  render();
});

onEl('emb-undo', 'click', () => {
  flash(state.emb.undo() ? '刺绣撤销：仅回退刺绣来源操作，网格权重历史不受影响' : '没有可撤销的刺绣操作');
  syncEmbPanel();
  populateEmbSelects();
  render();
});

onEl('emb-redo', 'click', () => {
  flash(state.emb.redo() ? '刺绣重做：按来源恢复刺绣状态' : '没有可重做的刺绣操作');
  syncEmbPanel();
  populateEmbSelects();
  render();
});

onEl('emb-review', 'click', () => {
  const editorReport = reviewEmbroidery(state.project);
  const roundTrip = reviewAfterRoundTrip(state.project, serializeProject, openProject);
  const deliveryReport = roundTrip.deliveryReport;
  const pass = editorReport.pass && roundTrip.pass;
  showEmbResult(
    `<div class="rec-head">复核时机一 · 纸偶动画编辑器内（${editorReport.pass ? '通过' : '失败'}，${editorReport.checks.length} 项，针脚 ${editorReport.stitchCount}）</div>` +
      checksHtml(editorReport) +
      `<div class="rec-head">复核时机二 · 序列化回读 / 真实交付（往返 ${roundTrip.pass ? '通过' : '失败'}；成件复核 ${deliveryReport.pass ? '通过' : '失败'}，${deliveryReport.checks.length} 项）</div>` +
      checksHtml(deliveryReport),
    pass,
  );
  flash(pass ? '「印花正翻」与「衣褶遮挡」两次复核时机均通过' : '刺绣复核存在失败项，详见面板');
});

onEl('emb-diverge', 'click', () => {
  const cap = captureDivergentRun(state.project);
  if (!cap.preserved) {
    showEmbResult(`<div class="rec-head">本次两种策略结果相同（${escapeHtml(cap.reason)}）</div><p class="hint">按任务要求，仅留存“结果不再相同”的那一次；可先点「网格简化·交换邻褶屏幕顺序」再留存。</p>`, false);
    flash('对照结果相同，未留存分歧运行');
    return;
  }
  const rv = reverifyDivergentRecord(cap.record);
  const rec = cap.record;
  populateEmbSelects();
  showEmbResult(
    `<div class="rec-head">已在纸偶动画编辑器留存第 ${cap.sequence} 次分歧运行（纸偶动画师可复验）</div>` +
      `<p>字样 ${JSON.stringify(rec.text)}；邻褶屏幕顶层 ${rec.orderBefore.topPairFold} → ${rec.orderAfter.topPairFold}；` +
      `指针遮挡者 ${rec.blockingBefore} → ${rec.blockingAfter}。</p>` +
      `<ul>` +
      `<li class="bad">像素跟随：针脚 ${rec.pixel.stitchCount}，跨进褶背命中 ${rec.pixel.backFaceHits}（${rec.pixel.crossesIntoFoldBack ? '故障成立' : '未穿越'}）</li>` +
      `<li class="ok">裁片排：针脚 ${rec.piece.stitchCount}，轮廓内=${rec.piece.withinPiece}，扣合断字=${rec.piece.closureBreak}</li>` +
      `</ul>` +
      `<div class="rec-head">独立复验：${rv.pass ? '通过' : '未通过'}</div>` +
      checksHtml(rv),
    rv.pass,
  );
  flash(`已留存结果不再相同的那一次（#${cap.sequence}），独立复验 ${rv.pass ? '通过' : '失败'}`);
  render();
});

onEl('emb-reverify', 'click', () => {
  const rec = state.project.embroidery.divergentRun;
  if (!rec) {
    showEmbResult('<div class="rec-head">尚无留存记录</div><p class="hint">请先执行「留存“结果不再相同”的那一次」。</p>', false);
    flash('没有可复验的留存记录');
    return;
  }
  const rv = reverifyDivergentRecord(rec);
  showEmbResult(
    `<div class="rec-head">纸偶动画师复验留存记录（${rec.format}，第 ${state.project.embroidery.runSequence} 次）</div>` +
      `<p>${escapeHtml(rec.label)}</p>` + checksHtml(rv),
    rv.pass,
  );
  flash(`留存记录复验：${rv.pass ? '全部检查通过' : '存在失败项'}`);
});

onEl('emb-view-piece', 'click', () => {
  const art = buildCutPieceArtifact(state.project);
  const panel = $('embroidery-panel');
  if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  showEmbResult(
    `<div class="rec-head">剪下的带字衣片 · ${escapeHtml(art.pieceName)}（${art.pieceId}）</div>` +
      `<p>字样 <b>${escapeHtml(art.text)}</b>；印花参照=${art.printReference === 'back' ? '翻（镜像）' : '正（正面）'}；旋转 ${art.rotationDeg}°；` +
      `操作者选择衣褶=${art.foldId || '未指定'}。</p>` +
      `<ul>` +
      `<li class="${art.checks.withinPiece ? 'ok' : 'bad'}">针脚 ${art.checks.stitchCount} 针，轮廓外端点 ${art.checks.outsideCount}</li>` +
      `<li class="${!art.checks.closureBreak ? 'ok' : 'bad'}">扣合处断字检查：${art.checks.closureBreak ? '断字' : '完整'}</li>` +
      `<li class="${art.choiceAccepted ? 'ok' : 'bad'}">以剪下的带字衣片判定操作者选择：${art.choiceAccepted ? '成立' : '不成立（' + escapeHtml(art.choiceReasons.join('；')) + '）'}</li>` +
      `</ul>`,
    art.choiceAccepted,
  );
  flash(`直接查看剪下的带字衣片：${art.text}，选择判定 ${art.choiceAccepted ? '通过' : '未通过'}`);
  render();
});

function downloadEmbArtifact(kind) {
  const dl = deliverCutPiece(state.project);
  const content = kind === 'svg' ? dl.svg : dl.json;
  const mime = kind === 'svg' ? 'image/svg+xml;charset=utf-8' : 'application/json;charset=utf-8';
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.project.name.replace(/\s+/g, '-')}-带字衣片.${kind}`;
  a.click();
  URL.revokeObjectURL(url);
  flash(`已导出真实交付成件：${kind === 'svg' ? 'cut-text-piece.svg' : 'cut-text-piece.json'}（${content.length} 字符）`);
}

onEl('emb-export-json', 'click', () => downloadEmbArtifact('json'));
onEl('emb-export-svg', 'click', () => downloadEmbArtifact('svg'));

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
  state.emb = createEmbroideryController(target);
  populateEmbSelects();
  syncEmbPanel();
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
      state.emb = createEmbroideryController(state.project);
      populateEmbSelects();
      syncEmbPanel();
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

populateEmbSelects();
syncEmbPanel();
render();
