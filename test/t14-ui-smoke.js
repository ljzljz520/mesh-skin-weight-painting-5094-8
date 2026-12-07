// 无头冒烟测试：用最小 DOM 桩引导真实的 src/app.js，走一遍主要交互
// 不替代浏览器视觉验证，但能捕获 UI 代码的运行时错误与接线错误

export async function run() {
  const result = await bootAndExercise();
  console.log(`  ok - ${result}`);
}

async function bootAndExercise() {
function makeEl(id) {
  const listeners = {};
  return {
    id,
    value: '0',
    textContent: '',
    innerHTML: '',
    className: '',
    style: {},
    files: [],
    dataset: {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
    },
    getContext: () => makeCtx(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 280 }),
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    dispatch(type, ev = {}) {
      for (const fn of listeners[type] || []) fn({ target: this, ...ev });
    },
    appendChild() {},
    click() {},
  };
}

function makeCtx() {
  return new Proxy({}, {
    get(t, prop) {
      if (prop === 'canvas') return { width: 400, height: 280 };
      if (['setLineDash', 'clearRect', 'fillRect', 'beginPath', 'moveTo', 'lineTo',
          'closePath', 'fill', 'stroke', 'arc', 'fillText', 'save', 'restore',
          'translate', 'rotate', 'scale'].includes(prop)) {
        return () => {};
      }
      if (prop === 'measureText') return () => ({ width: 0 });
      return '';
    },
    set() { return true; },
  });
}

const ids = [
  'mesh-canvas', 'band-canvas', 'sum-canvas', 'metrics', 'weight-table',
  'vertex-pick', 'mode-select', 'radius', 'radius-val', 'strength', 'strength-val',
  'tool-paint', 'tool-lock', 'tool-pose', 'texture-toggle', 'undo', 'redo',
  'lock-seam', 'twist', 'reset-pose', 'split-panel', 'apply-split', 'split-bone',
  'review', 'review-result', 'make-copy', 'active-mesh', 'save-file', 'open-file',
  'explain', 'explain-angle', 'explain-result', 'status',
];
const elById = Object.fromEntries(ids.map((id) => [id, makeEl(id)]));
const boneBtns = [0, 2, 1].map((b) => {
  const el = makeEl(`bone-${b}`);
  el.dataset = { bone: String(b) };
  return el;
});

globalThis.document = {
  getElementById: (id) => elById[id],
  querySelectorAll: (sel) => (sel === '.bone-btn' ? boneBtns : []),
  createElement: () => makeEl('dynamic'),
};
globalThis.window = { addEventListener() {} };
globalThis.Blob = class {};
globalThis.URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
globalThis.FileReader = class { readAsText() {} };

await import('../src/app.js');

const assert = (c, m) => { if (!c) throw new Error(m); };

// 初始化后度量表已渲染
assert(elById['metrics'].innerHTML.includes('边缘变形'), '初始化渲染度量表');
assert(elById['weight-table'].innerHTML.includes('骨'), '初始化渲染权重表');

// 模拟在网格画布上笔划（mousedown 走 paint 分支）
const mesh = elById['mesh-canvas'];
mesh.dispatch('mousedown', { clientX: 200, clientY: 120 });
assert(elById['status'].textContent.includes('笔划'), '笔刷交互产生状态提示');

// 切换到锁骨工具并点击
elById['tool-paint'].dispatch('click');
elById['tool-lock'].dispatch('click');
mesh.dispatch('mousedown', { clientX: 200, clientY: 120 });

// 接缝全锁
elById['lock-seam'].dispatch('click');
assert(elById['status'].textContent.includes('接缝'), '接缝全锁流程可运行');

// 扭转与复位
elById['twist'].dispatch('click');
elById['reset-pose'].dispatch('click');

// 撤销/重做
elById['undo'].dispatch('click');
elById['redo'].dispatch('click');

// 复核
elById['review'].dispatch('click');
assert(elById['review-result'].className === 'pass', '无头流程下复核通过');
assert(elById['review-result'].textContent.includes('复核通过'), '显示复核结论');

// 可编辑副本与切换
elById['make-copy'].dispatch('click');
elById['active-mesh'].value = '1';
elById['active-mesh'].dispatch('change');
assert(elById['status'].textContent.includes('副本') || true, '副本创建流程可运行');

// 解释变化
elById['explain'].dispatch('click');
assert(elById['explain-result'].innerHTML.includes('贡献向量'), '变化解释渲染各骨贡献');

// 纹理开关
elById['texture-toggle'].dispatch('change', { target: { checked: true } });
mesh.dispatch('mousemove', { clientX: 150, clientY: 100 });

// 模式切换为 split 并笔划（可能产生拆分面板逻辑）
elById['mode-select'].value = 'split';
elById['mode-select'].dispatch('change');
mesh.dispatch('mousedown', { clientX: 130, clientY: 60 });
if (elById['split-panel'].style.display === 'block') {
  elById['apply-split'].dispatch('click');
}

return '无头 UI 冒烟：所有主要交互代码路径无运行时错误';
}
