export function normalizeOutput(output) {
  return output
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/, '')
}

export function calculateScore(marks, passed, total) {
  if (
    !Number.isFinite(marks) ||
    !Number.isFinite(passed) ||
    !Number.isFinite(total) ||
    marks < 0 ||
    total <= 0 ||
    passed < 0 ||
    passed > total
  ) {
    throw new RangeError('Marks, passed tests, and total tests must be valid non-negative values.')
  }

  return (marks * passed) / total
}
