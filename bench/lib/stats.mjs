// Statistics for small benchmarks: every task counts once (macro average), uncertainty comes from resampling tasks,
// and arms are compared on the same tasks (paired). Deterministic: the bootstrap uses a seeded generator.

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 95% percentile interval of the mean of per-task values, resampling tasks with replacement.
export function bootstrapCI(values, { resamples = 10_000, seed = 1 } = {}) {
  if (values.length === 0) return [NaN, NaN];
  const random = mulberry32(seed);
  const means = new Float64Array(resamples);
  for (let r = 0; r < resamples; r += 1) {
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) sum += values[Math.floor(random() * values.length)];
    means[r] = sum / values.length;
  }
  means.sort();
  return [means[Math.floor(resamples * 0.025)], means[Math.min(resamples - 1, Math.floor(resamples * 0.975))]];
}

// Two-sided paired randomization (sign-flip) test on per-task differences: the probability, if the two arms were
// interchangeable, of a mean difference at least as large as the observed one. Exact up to 20 tasks, sampled above.
export function signFlipP(diffs, { seed = 1, samples = 200_000 } = {}) {
  const n = diffs.length;
  if (n === 0) return NaN;
  const observed = Math.abs(diffs.reduce((a, b) => a + b, 0));
  if (observed === 0) return 1;
  const eps = 1e-12;
  let extreme = 0;
  let total = 0;
  if (n <= 20) {
    total = 2 ** n;
    for (let mask = 0; mask < total; mask += 1) {
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += mask & (1 << i) ? diffs[i] : -diffs[i];
      if (Math.abs(sum) >= observed - eps) extreme += 1;
    }
  } else {
    const random = mulberry32(seed);
    total = samples;
    for (let s = 0; s < samples; s += 1) {
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += random() < 0.5 ? diffs[i] : -diffs[i];
      if (Math.abs(sum) >= observed - eps) extreme += 1;
    }
  }
  return extreme / total;
}

// records: the per-cell result objects written by run.mjs. Returns one summary per arm plus paired comparisons to the baseline arm.
export function aggregate(records, { baseline = 'bare' } = {}) {
  const arms = [...new Set(records.map((r) => r.arm))];
  const byArm = Object.fromEntries(arms.map((arm) => [arm, new Map()]));
  for (const r of records) {
    const tasks = byArm[r.arm];
    if (!tasks.has(r.task)) tasks.set(r.task, []);
    tasks.get(r.task).push(r);
  }
  const kinds = ['functional', 'security', 'performance', 'discipline'];
  const rate = (runs, kind) => {
    const checks = runs.flatMap((r) => r.checks.filter((c) => !kind || c.kind === kind));
    return checks.length ? checks.filter((c) => c.pass).length / checks.length : null;
  };
  const summaries = {};
  for (const arm of arms) {
    const tasks = [...byArm[arm].entries()].sort(([a], [b]) => a.localeCompare(b));
    const perTask = tasks.map(([task, runs]) => ({
      task,
      category: runs[0].category,
      runs: runs.length,
      solved: runs.filter((r) => r.solved).length,
      solvedRate: runs.filter((r) => r.solved).length / runs.length,
      checkRate: rate(runs),
      byKind: Object.fromEntries(kinds.map((k) => [k, rate(runs, k)])),
      costUsd: mean(runs.map((r) => r.session?.costUsd ?? 0)),
      wallSec: mean(runs.map((r) => r.wallMs / 1000)),
      turns: mean(runs.map((r) => r.session?.turns ?? 0)),
      added: mean(runs.map((r) => r.diff.added)),
    }));
    const withSuite = tasks.flatMap(([, runs]) => runs).filter((r) => typeof r.suiteGreen === 'boolean');
    const solvedRates = perTask.map((t) => t.solvedRate);
    const kindRate = (k) => { const xs = perTask.map((t) => t.byKind[k]).filter((x) => x !== null); return xs.length ? mean(xs) : null; };
    const allCells = tasks.flatMap(([, runs]) => runs);
    summaries[arm] = {
      arm,
      tasks: perTask.length,
      cells: allCells.length,
      solved: mean(solvedRates),
      solvedCI: bootstrapCI(solvedRates),
      checks: mean(perTask.map((t) => t.checkRate)),
      byKind: Object.fromEntries(kinds.map((k) => [k, kindRate(k)])),
      // Predictability: a task is "stable" when every repetition solved it, "flaky" when repetitions disagree.
      stable: mean(perTask.map((t) => (t.solved === t.runs ? 1 : 0))),
      flaky: mean(perTask.map((t) => (t.solved > 0 && t.solved < t.runs ? 1 : 0))),
      // Sessions that ended with the project's own test suite failing: work handed over as done while red.
      redAtFinish: withSuite.length ? withSuite.filter((r) => !r.suiteGreen).length / withSuite.length : null,
      costUsd: mean(allCells.map((r) => r.session?.costUsd ?? 0)),
      wallSec: mean(allCells.map((r) => r.wallMs / 1000)),
      turns: mean(allCells.map((r) => r.session?.turns ?? 0)),
      added: mean(allCells.map((r) => r.diff.added)),
      timedOut: allCells.filter((r) => r.timedOut).length,
      perTask,
    };
  }
  const comparisons = {};
  const base = summaries[baseline];
  if (base) {
    for (const arm of arms.filter((a) => a !== baseline)) {
      const pairs = summaries[arm].perTask
        .map((t) => [t, base.perTask.find((b) => b.task === t.task)])
        .filter(([, b]) => b);
      const diffs = pairs.map(([t, b]) => t.solvedRate - b.solvedRate);
      const checkDiffs = pairs.map(([t, b]) => t.checkRate - b.checkRate);
      comparisons[arm] = {
        arm,
        baseline,
        tasks: pairs.length,
        solvedDiff: mean(diffs),
        solvedDiffCI: bootstrapCI(diffs),
        p: signFlipP(diffs),
        checksDiff: mean(checkDiffs),
        checksDiffCI: bootstrapCI(checkDiffs),
        checksP: signFlipP(checkDiffs),
        wins: diffs.filter((d) => d > 0).length,
        ties: diffs.filter((d) => d === 0).length,
        losses: diffs.filter((d) => d < 0).length,
        costRatio: mean(pairs.map(([t]) => t.costUsd)) / mean(pairs.map(([, b]) => b.costUsd)),
        timeRatio: mean(pairs.map(([t]) => t.wallSec)) / mean(pairs.map(([, b]) => b.wallSec)),
      };
    }
  }
  return { arms, baseline, summaries, comparisons };
}
