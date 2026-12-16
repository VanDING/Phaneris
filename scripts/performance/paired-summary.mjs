export function summarizePairs(groups) {
  // Paired bootstrap, resampling whole processes to keep within-process effects.
  let seed = 1215
  const pick = () => Math.floor(((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296) * groups.length)
  const q = (values, p) => values.toSorted((x, y) => x - y)[Math.ceil(p * values.length) - 1]
  const summary = {}
  for (const label of Object.keys(groups[0])) {
    const pair = (set, p) =>
      [0, 1].map((i) =>
        q(
          set.flatMap((g) => g[label][i]),
          p,
        ),
      )
    const ratios = Array.from({ length: 4000 }, () => {
      const [old, current] = pair(
        groups.map(() => groups[pick()]),
        0.95,
      )
      return old / current
    })
    const p95 = pair(groups, 0.95)
    summary[label] = {
      p50: pair(groups, 0.5),
      p95,
      ratio: p95[0] / p95[1],
      interval: [q(ratios, 0.025), q(ratios, 0.975)],
    }
  }
  return summary
}
