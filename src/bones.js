// 骨条链：三根相连的骨（脊柱下 / 中 / 上），纸偶上身可扭转
import { frame, invert, multiply, apply, vec, rotate, translate } from './math2d.js';

export function createBoneChain() {
  // 世界系：y 向下，披风挂在顶端（肩线 y=30）
  const bones = [
    { id: 0, name: 'lower', head: vec(200, 230), tail: vec(200, 160), angle: 0 },
    { id: 1, name: 'middle', head: vec(200, 160), tail: vec(200, 95), angle: 0 },
    { id: 2, name: 'upper', head: vec(200, 95), tail: vec(200, 30), angle: 0 },
  ];
  return {
    bones,
    // bindWorld[i]：骨 i 绑定姿态世界矩阵（原点 head，x 轴沿 head->tail）
    bindWorld: bones.map((b) => frame(b.head, b.tail)),
  };
}

export function boneLength(chain, i) {
  const b = chain.bones[i];
  return Math.hypot(b.tail.x - b.head.x, b.tail.y - b.head.y);
}

// 当前姿态世界矩阵：angle 为相对绑定姿态的局部扭转；骨 0 的 angle 绕根头旋转
export function poseMatrices(chain) {
  const matrices = [];
  chain.bones.forEach((b, i) => {
    const localBind = i === 0
      ? chain.bindWorld[0]
      : multiply(invert(matrices[i - 1]), chain.bindWorld[i]);
    const localPose = multiply(rotate(b.angle), localBind);
    const world = i === 0
      ? multiply(multiply(translate(b.head.x, b.head.y), rotate(b.angle)),
        multiply(invert(translate(b.head.x, b.head.y)), chain.bindWorld[0]))
      : multiply(matrices[i - 1], localPose);
    matrices.push(world);
  });
  return matrices;
}

// 当前姿态下骨 i 的世界首尾点（供绘制与拖动）
export function boneEndpoints(chain, i) {
  const m = poseMatrices(chain)[i];
  const len = boneLength(chain, i);
  return { head: apply(m, vec(0, 0)), tail: apply(m, vec(len, 0)) };
}
