// 工程文件：软布披风网格 + 骨链 + 权重模型，可在纸偶动画编辑器中打开
import { createCapeMesh, initialWeights } from './mesh.js';
import { createBoneChain } from './bones.js';
import { createEmbroideryState, ensureEmbroideryState } from './embroidery/placement.js';

export function createProject(name = '软布披风') {
  const chain = createBoneChain();
  const mesh = createCapeMesh();
  const model = initialWeights(mesh, chain);
  return {
    format: 'paper-puppet-weight-paint/1',
    name,
    chain,
    mesh,
    model,
    paintedVertices: [],
    selection: { bone: 2, mode: 'redistribute', radius: 42, strength: 0.25 },
    embroidery: createEmbroideryState(),
  };
}

export function editableCopy(project, name) {
  const copy = JSON.parse(JSON.stringify(project));
  copy.name = name || `${project.name}（可编辑副本）`;
  copy.paintedVertices = [];
  return copy;
}

export function serializeProject(project) {
  return JSON.stringify(project, null, 2);
}

export function openProject(jsonText) {
  const project = JSON.parse(jsonText);
  if (project.format !== 'paper-puppet-weight-paint/1') {
    throw new Error('不支持的工程格式');
  }
  if (!project.mesh || !project.chain || !project.model) {
    throw new Error('工程缺少网格、骨链或权重数据');
  }
  const n = project.chain.bones.length;
  for (const row of project.model.values) {
    if (row.length !== n) throw new Error('权重数组与骨数量不一致');
  }
  if (project.model.values.length !== project.mesh.vertices.length) {
    throw new Error('权重行数与顶点数不一致');
  }
  ensureEmbroideryState(project);
  return project;
}

// 供复核模块使用的最小载入路径（不经过编辑器运行时对象）
export function loadFromText(jsonText) {
  return openProject(jsonText);
}

export function freshCape() {
  return createProject();
}
