// 纸偶动画编辑器运行时：笔划、锁骨、姿态、度量与“变化来自哪里”的解释
import {
  applyStroke,
  applySplitStroke,
  toggleLock,
  lockSeamVertices,
  cloneModel,
} from './weights.js';
import {
  deformedPositions,
  edgeDeformationError,
  lockedPointDisplacement,
  boneContributions,
  makeCheckerTexture,
  verifyTexturedTriangles,
} from './skinning.js';
import { weightColor } from './colorbands.js';
import { createHistory, pushSnapshot, undo, redo } from './history.js';
import { editableCopy } from './project.js';

export function createEditor(project) {
  const editor = {
    project,
    history: createHistory(project.model),
    texture: makeCheckerTexture(16),

    positions() {
      return deformedPositions(project.mesh, project.chain, project.model);
    },

    runtimeColors() {
      return project.model.values.map((w) => weightColor(w));
    },

    paint(centerWorld, mode = project.selection.mode) {
      const brush = {
        center: centerWorld,
        radius: project.selection.radius,
        targetBone: project.selection.bone,
        strength: project.selection.strength,
        mode,
        positions: project.mesh.vertices,
      };
      const result = applyStroke(project.model, brush);
      for (const v of result.accepted) {
        if (!project.paintedVertices.includes(v)) project.paintedVertices.push(v);
      }
      pushSnapshot(editor.history, project.model);
      editor.lastStroke = result;
      return result;
    },

    paintSplit(vertices, targetBone, strength) {
      const result = applySplitStroke(
        project.model,
        vertices,
        targetBone,
        strength,
        project.mesh.vertices,
      );
      for (const v of result.accepted) {
        if (!project.paintedVertices.includes(v)) project.paintedVertices.push(v);
      }
      pushSnapshot(editor.history, project.model);
      return result;
    },

    undoStroke() {
      return undo(editor.history, project.model);
    },

    redoStroke() {
      return redo(editor.history, project.model);
    },

    toggleVertexLock(vertex, boneId) {
      const r = toggleLock(project.model, vertex, boneId);
      if (r.ok) pushSnapshot(editor.history, project.model);
      return r;
    },

    lockAllSeamVertices() {
      const touched = lockSeamVertices(project.mesh, project.model);
      pushSnapshot(editor.history, project.model);
      return touched;
    },

    setBoneAngle(boneId, angle) {
      project.chain.bones[boneId].angle = angle;
    },

    twistUpperBody(angle) {
      // 扭转上身：上骨与中骨同向旋转，下骨保持，模拟躯干扭转
      project.chain.bones[2].angle = angle;
      project.chain.bones[1].angle = angle * 0.6;
    },

    metrics() {
      const positions = editor.positions();
      const edge = edgeDeformationError(project.mesh, positions);
      const locks = lockedPointDisplacement(
        project.mesh,
        positions,
        (v) => project.model.locked[v].some(Boolean),
      );
      return { edge, locks };
    },

    explainChange(vertex) {
      return boneContributions(project.mesh, project.chain, project.model, vertex);
    },

    textureVerification() {
      return verifyTexturedTriangles(
        project.mesh,
        editor.positions(),
        project.model,
        editor.texture,
      );
    },

    makeEditableCopy(name) {
      return editableCopy(project, name);
    },

    snapshotModel() {
      return cloneModel(project.model);
    },
  };
  return editor;
}
