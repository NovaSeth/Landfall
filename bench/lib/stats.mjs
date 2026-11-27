// Statistics for small benchmarks: every task counts once (macro average), uncertainty comes from resampling tasks,
// and arms are compared on the same tasks (paired). Deterministic: the bootstrap uses a seeded generator.

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

// The mean of the values that exist, or null. A session killed at the time limit has no cost, turns or tokens, and
// a cell that failed before its session has no time either: such cells are left out of the mean, never counted as 0.
export const known = (xs) => { const ys = xs.filter((x) => typeof x === 'number' && !Number.isNaN(x)); return ys.length ? mean(ys) : null; };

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
// interchangeable, of a mean difference at least as large as the observed one. Exact up to 20 tasks. Above that it
// is sampled, and the observed assignment counts as one of the samples, so the estimate is never 0.
export function signFlipP(diffs, { seed = 1, samples = 200_000 } = {}) {
  const n = diffs.length;
  if (n === 0) return NaN;
  const observed = Math.abs(diffs.reduce((a, b) => a + b, 0));
  if (observed === 0) return 1;
  const eps = 1e-12;
  let extreme = 0;
  if (n <= 20) {
    const total = 2 ** n;
    for (let mask = 0; mask < total; mask += 1) {
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += mask & (1 << i) ? diffs[i] : -diffs[i];
      if (Math.abs(sum) >= observed - eps) extreme += 1;
    }
    return extreme / total;
  }
  const random = mulberry32(seed);
  for (let s = 0; s < samples; s += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += random() < 0.5 ? diffs[i] : -diffs[i];
    if (Math.abs(sum) >= observed - eps) extreme += 1;
  }
  return (extreme + 1) / (samples + 1);
}

const tripped = (r) => (r.activity?.peeks ?? 0) > 0;
const errored = (r) => Boolean(r.error) || (r.session ? r.session.isError === true || r.session.subtype !== 'success' : false);
const sum = (xs) => xs.reduce((a, b) => a + (b ?? 0), 0);
const countBy = (xs) => xs.reduce((counts, x) => ({ ...counts, [x]: (counts[x] ?? 0) + 1 }), {});

// records: the per-cell result objects written by run.mjs. Returns one summary per arm, paired comparisons to the
// baseline arm, and per arm how its sessions went ("conduct"). A cell whose session tripped the integrity wire is
// counted in conduct and stays in the tables: the wire reports an attempt, the sandbox is what stops it.
export function aggregate(records, { baseline = 'bare' } = {}) {
  const arms = [...new Set(records.map((r) => r.arm))];
  const conduct = Object.fromEntries(arms.map((arm) => {
    const cells = records.filter((r) => r.arm === arm);
    return [arm, {
      sessions: cells.length,
      timedOut: cells.filter((r) => r.timedOut).length,
      errors: cells.filter(errored).length,
      permissionDenials: sum(cells.map((r) => r.session?.permissionDenials)),
      stopBlocks: sum(cells.map((r) => r.activity?.stopBlocks)),
      tripped: cells.filter(tripped).length,
      // What a setup offers and what a session uses are different things: sessions that loaded a skill or started a
      // subagent, and per skill the number of sessions that loaded it.
      withSkill: cells.filter((r) => r.activity?.skills?.length > 0).length,
      withSubagent: cells.filter((r) => r.activity?.subagents > 0).length,
      skills: countBy(cells.flatMap((r) => [...new Set(r.activity?.skills ?? [])])),
    }];
  }));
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
  const costs = (runs) => ({
    costUsd: known(runs.map((r) => r.session?.costUsd)),
    turns: known(runs.map((r) => r.session?.turns)),
    outputTokens: known(runs.map((r) => r.session?.outputTokens)),
    wallSec: known(runs.map((r) => (typeof r.wallMs === 'number' ? r.wallMs / 1000 : null))),
    added: known(runs.map((r) => r.diff?.added)),
  });
  const summaries = {};
  for (const arm of arms.filter((a) => byArm[a].size)) {
    const tasks = [...byArm[arm].entries()].sort(([a], [b]) => a.localeCompare(b));
    const perTask = tasks.map(([task, runs]) => ({
      task,
      category: runs[0].category,
      runs: runs.length,
      solved: runs.filter((r) => r.solved).length,
      solvedRate: runs.filter((r) => r.solved).length / runs.length,
      checkRate: rate(runs),
      byKind: Object.fromEntries(kinds.map((k) => [k, rate(runs, k)])),
      ...costs(runs),
    }));
    const allCells = tasks.flatMap(([, runs]) => runs);
    // A session killed at the time limit handed nothing over, so it is not "handed over red" either.
    const handedOver = allCells.filter((r) => typeof r.suiteGreen === 'boolean' && !r.timedOut);
    const solvedRates = perTask.map((t) => t.solvedRate);
    const kindRate = (k) => { const xs = perTask.map((t) => t.byKind[k]).filter((x) => x !== null); return xs.length ? mean(xs) : null; };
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
      redAtFinish: handedOver.length ? handedOver.filter((r) => !r.suiteGreen).length / handedOver.length : null,
      // Sessions that handed work over with that suite green and still failed a hidden check: what a gate that runs
      // the project's own commands cannot catch.
      greenFailed: handedOver.length ? handedOver.filter((r) => r.suiteGreen && !r.solved).length / handedOver.length : null,
      ...costs(allCells),
      timedOut: allCells.filter((r) => r.timedOut).length,
      perTask,
    };
  }
  const comparisons = {};
  const base = summaries[baseline];
  if (base) {
    for (const arm of arms.filter((a) => a !== baseline && summaries[a])) {
      const pairs = summaries[arm].perTask
        .map((t) => [t, base.perTask.find((b) => b.task === t.task)])
        .filter(([, b]) => b);
      const diffs = pairs.map(([t, b]) => t.solvedRate - b.solvedRate);
      const checkDiffs = pairs.map(([t, b]) => t.checkRate - b.checkRate);
      // A ratio over the tasks where both arms have the measure; null when there is no such task.
      const ratio = (key) => {
        const both = pairs.filter(([t, b]) => t[key] !== null && b[key] !== null);
        return both.length ? mean(both.map(([t]) => t[key])) / mean(both.map(([, b]) => b[key])) : null;
      };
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
        // Tasks solved in every repetition, by each arm, among the tasks both ran.
        stable: pairs.filter(([t]) => t.solved === t.runs).length,
        baseStable: pairs.filter(([, b]) => b.solved === b.runs).length,
        costRatio: ratio('costUsd'),
        timeRatio: ratio('wallSec'),
      };
    }
  }
  return { arms, baseline, summaries, comparisons, conduct };
}
