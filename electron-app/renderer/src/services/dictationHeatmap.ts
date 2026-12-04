/**
 * 首页听写热力图的日期网格与着色档位
 */
import type { VoiceDayStats } from './historyStore'

export const HEATMAP_WEEKS = 53
/** 非零档位的下限（分钟）：1 档 <2，2 档 2–5，3 档 5–10，4 档 ≥10 */
export const HEATMAP_LEVEL_MINUTES = [2, 5, 10]

export type HeatmapDay = VoiceDayStats & { date: string; month: number; level: number }

export function heatmapLevel(durationMs: number): number {
  if (!(durationMs > 0)) return 0
  const minutes = durationMs / 60000
  return 1 + HEATMAP_LEVEL_MINUTES.filter((threshold) => minutes >= threshold).length
}

const pad = (value: number) => String(value).padStart(2, '0')

/** 返回按周分列的网格（周日在上），最后一列是本周，到今天为止。 */
export function buildHeatmapWeeks(daily: Record<string, VoiceDayStats>, today = new Date()): HeatmapDay[][] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() - (HEATMAP_WEEKS - 1) * 7)
  const total = (HEATMAP_WEEKS - 1) * 7 + today.getDay() + 1
  const weeks: HeatmapDay[][] = []
  for (let offset = 0; offset < total; offset += 1) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
    const stats = daily[date] ?? { durationMs: 0, textLength: 0, count: 0 }
    if (offset % 7 === 0) weeks.push([])
    weeks[weeks.length - 1].push({ ...stats, date, month: day.getMonth(), level: heatmapLevel(stats.durationMs) })
  }
  return weeks
}
