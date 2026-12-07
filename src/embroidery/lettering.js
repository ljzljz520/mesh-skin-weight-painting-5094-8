// 字样排版：把字符串排为绣线段。
// 内置 5x7 点阵矢量字（A-Z / 0-9 / 常用标点），每个点阵横 run 拆成短针；
// 未收录字符（如中文）走确定性的十字绣字块占位，原文仍逐字保存在成件记录里。
// 坐标约定：设计空间 y 向下，字块中心为原点，单位为最终绣线预览的像素。

const FONT_5X7 = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['###..', '#..#.', '#...#', '#...#', '#...#', '#..#.', '###..'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '.##..', '#....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '_': ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '#....'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '*': ['.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '.....'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
};

// 未收录字符的确定性十字绣字块（按码位微调中宫，保证不同字不完全同形）
function fallbackGlyph(ch) {
  const seed = ch.codePointAt(0) || 0;
  const shift = seed % 3;
  const rows = [
    '#####',
    '#...#',
    `#.${shift === 0 ? '#' : shift === 1 ? '.' : '#'}.#`,
    '..#..',
    `#.${shift === 0 ? '.' : '#'}.#.#`.slice(0, 5).padEnd(5, '#'),
    '#...#',
    '#####',
  ];
  return rows.map((r) => r.padEnd(5, '.').slice(0, 5));
}

function glyphRows(ch) {
  const key = ch.toUpperCase();
  return FONT_5X7[key] || fallbackGlyph(ch);
}

function runsOfRow(row) {
  const runs = [];
  let start = -1;
  for (let c = 0; c <= row.length; c++) {
    const lit = c < row.length && row[c] === '#';
    if (lit && start < 0) start = c;
    if (!lit && start >= 0) {
      runs.push([start, c - 1]);
      start = -1;
    }
  }
  return runs;
}

function splitRun(x1, y, x2, stitchLength, stitchGap) {
  const len = Math.abs(x2 - x1);
  const dir = x2 >= x1 ? 1 : -1;
  const stitches = [];
  let t = 0;
  while (t < len - 1e-9) {
    const seg = Math.min(stitchLength, len - t);
    const a = { x: x1 + dir * t, y };
    const b = { x: x1 + dir * (t + seg), y };
    stitches.push({ a, b });
    t += seg + stitchGap;
  }
  return stitches;
}

/**
 * 排版字样。
 * @param {string} text 字样原文（逐字保留，便于成件回读判定）
 * @param {object} opts stitchHeight 字高 px；stitchLength 单针长；stitchGap 针距
 * @returns {{text,stitches,segments,glyphs,width,height,bounds,unitScale}}
 */
export function layoutLettering(text, options = {}) {
  const value = String(text ?? '');
  const stitchHeight = options.stitchHeight ?? 16;
  const stitchLength = options.stitchLength ?? 4.6;
  const stitchGap = options.stitchGap ?? 1.5;
  const advanceUnits = options.advanceUnits ?? 6;
  const spaceAdvanceUnits = options.spaceAdvanceUnits ?? 4;
  const unitScale = stitchHeight / 7;

  const unitRuns = [];
  const glyphs = [];
  let cursor = 0;
  let inkMinX = Infinity;
  let inkMaxX = -Infinity;

  for (const ch of value) {
    if (ch === ' ') {
      cursor += spaceAdvanceUnits;
      continue;
    }
    const rows = glyphRows(ch);
    const glyphStart = cursor;
    let glyphHasInk = false;
    for (let r = 0; r < 7; r++) {
      for (const [c0, c1] of runsOfRow(rows[r] || '')) {
        const ux1 = glyphStart + c0;
        const ux2 = glyphStart + c1 + 1;
        const uy = r + 0.5;
        unitRuns.push({ ux1, uy, ux2, row: r, char: ch });
        inkMinX = Math.min(inkMinX, ux1);
        inkMaxX = Math.max(inkMaxX, ux2);
        glyphHasInk = true;
      }
    }
    glyphs.push({
      char: ch,
      unitX: glyphStart,
      unitY: 0,
      widthUnits: 5,
      heightUnits: 7,
      hasInk: glyphHasInk,
      supported: Boolean(FONT_5X7[ch.toUpperCase()]),
    });
    cursor += advanceUnits;
  }

  if (!Number.isFinite(inkMinX)) {
    inkMinX = 0;
    inkMaxX = 1;
  }
  const cx = (inkMinX + inkMaxX) / 2;
  const cy = 3.5;

  const stitches = [];
  const segments = [];
  for (const run of unitRuns) {
    const x1 = (run.ux1 - cx) * unitScale;
    const x2 = (run.ux2 - cx) * unitScale;
    const y = (run.uy - cy) * unitScale;
    const seg = { a: { x: x1, y }, b: { x: x2, y }, char: run.char };
    segments.push(seg);
    for (const st of splitRun(x1, y, x2, stitchLength, stitchGap)) {
      stitches.push({ ...st, char: run.char });
    }
  }

  const width = (inkMaxX - inkMinX) * unitScale;
  return {
    text: value,
    stitchHeight,
    unitScale,
    stitches,
    segments,
    glyphs,
    width,
    height: stitchHeight,
    bounds: {
      minX: (inkMinX - cx) * unitScale,
      maxX: (inkMaxX - cx) * unitScale,
      minY: -stitchHeight / 2,
      maxY: stitchHeight / 2,
    },
  };
}

export const layoutText = layoutLettering;

// 把排版后的针线段按中心/旋转/正翻参照变换到目标坐标空间
export function transformStitch(segment, center, rotationDeg = 0, reference = 'front') {
  const rad = ((rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const mirror = reference === 'back' || reference === 'mirror' ? -1 : 1;
  const transformPoint = (p) => {
    const dx = p.x * mirror;
    const dy = p.y;
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    return { x: center.x + rx, y: center.y + ry };
  };
  return { a: transformPoint(segment.a), b: transformPoint(segment.b) };
}

export function transformLayout(layout, center, rotationDeg, reference) {
  return layout.stitches.map((s) => {
    const t = transformStitch(s, center, rotationDeg, reference);
    return { a: t.a, b: t.b, char: s.char };
  });
}
