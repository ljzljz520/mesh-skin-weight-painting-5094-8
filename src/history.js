// 笔划级撤销/重做：每次刷写或锁定操作前压入权重模型快照
import { cloneModel } from './weights.js';

export function createHistory(model) {
  return {
    stack: [cloneModel(model)],
    index: 0,
  };
}

// 编辑器在变更后调用：记录新状态；与栈顶相同（空操作）则忽略
export function pushSnapshot(history, model) {
  const top = history.stack[history.index];
  const same =
    top.values.every((row, v) => row.every((w, b) => w === model.values[v][b])) &&
    top.locked.every((row, v) => row.every((l, b) => l === model.locked[v][b]));
  if (same) return;
  history.stack = history.stack.slice(0, history.index + 1);
  history.stack.push(cloneModel(model));
  history.index++;
}

function restore(model, snap) {
  model.values = snap.values.map((row) => row.slice());
  model.locked = snap.locked.map((row) => row.slice());
}

export function undo(history, model) {
  if (history.index === 0) return false;
  history.index--;
  restore(model, history.stack[history.index]);
  return true;
}

export function redo(history, model) {
  if (history.index >= history.stack.length - 1) return false;
  history.index++;
  restore(model, history.stack[history.index]);
  return true;
}
