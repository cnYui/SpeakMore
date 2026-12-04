import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHeatmapWeeks, heatmapLevel, HEATMAP_WEEKS } from './dictationHeatmap'

test('heatmapLevel 说得越多档位越高', () => {
  assert.deepEqual([0, 1000, 120000, 300000, 600000].map(heatmapLevel), [0, 1, 2, 3, 4])
})

test('buildHeatmapWeeks 覆盖 53 周并停在今天', () => {
  const today = new Date(2026, 11, 4)
  const weeks = buildHeatmapWeeks({ '2026-12-04': { durationMs: 180000, textLength: 300, count: 3 } }, today)
  assert.equal(weeks.length, HEATMAP_WEEKS)
  assert.equal(weeks[0].length, 7)
  const last = weeks[weeks.length - 1]
  assert.equal(last.length, today.getDay() + 1)
  assert.equal(last[last.length - 1].date, '2026-12-04')
  assert.equal(last[last.length - 1].level, 2)
})
