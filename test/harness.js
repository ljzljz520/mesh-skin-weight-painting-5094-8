// 极简断言与测试运行器（零依赖）
let passed = 0;
let failed = 0;
const failures = [];

export function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log(`  FAIL - ${name}: ${err.message}`);
  }
}

export function assert(cond, message) {
  if (!cond) throw new Error(message || '断言失败');
}

export function approx(a, b, tol = 1e-9) {
  return Math.abs(a - b) <= tol;
}

export function assertApprox(a, b, tol, message) {
  if (!approx(a, b, tol)) {
    throw new Error(`${message || '近似断言失败'}: 期望 ${b}, 实际 ${a}, 容差 ${tol}`);
  }
}

export function summary() {
  console.log(`\n通过 ${passed} / ${passed + failed}`);
  if (failed > 0) {
    for (const f of failures) console.log(`[FAIL] ${f.name}\n  ${f.err.stack}`);
    process.exitCode = 1;
  }
}
