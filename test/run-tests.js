import { summary } from './harness.js';
import * as t01 from './t01-normalization-locking.js';
import * as t02 from './t02-mutex-strokes.js';
import * as t03 from './t03-metrics.js';
import * as t04 from './t04-undo-rollback.js';
import * as t06 from './t06-texture-triangles.js';
import * as t08 from './t08-three-bones-drag.js';
import * as t09 from './t09-color-bands.js';
import * as t10 from './t10-review-copy.js';
import * as t12 from './t12-side-by-side.js';
import * as t13 from './t13-explain-change.js';
import * as t14 from './t14-ui-smoke.js';
import * as t15 from './t15-embroidery-placement.js';

const suites = [
  ['T1/T7 权重归一与接缝全锁', t01],
  ['T2 互斥策略与拆分笔划', t02],
  ['T3 边缘误差与锁点位移', t03],
  ['T4/T5 撤销与两姿态回退核验', t04],
  ['T6 像素纹理三角形', t06],
  ['T8 三骨拖动逐顶点校验', t08],
  ['T9 权重色带', t09],
  ['T10/T11 独立复核与可编辑副本', t10],
  ['T12 并排视图', t12],
  ['T13 输入变化解释', t13],
  ['T15 刺绣贴花落位、衣褶遮挡换序与剪下的带字衣片交付', t15],
];

for (const [name, suite] of suites) {
  console.log(`\n=== ${name} ===`);
  suite.run();
}

console.log('\n=== T14 无头 UI 冒烟 ===');
await t14.run();
summary();
