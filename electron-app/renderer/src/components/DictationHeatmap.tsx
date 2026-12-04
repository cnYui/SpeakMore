import { Box, Tooltip, Typography } from '@mui/material'
import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n'
import { buildHeatmapWeeks } from '../services/dictationHeatmap'
import type { VoiceDayStats } from '../services/historyStore'
import { cardSx, typo } from '../uiTokens'

/** 0 档是没说话的底色，1–4 档说得越多蓝得越亮越饱和。 */
const LEVEL_COLORS = ['rgba(100,116,139,0.14)', '#c3dcff', '#86bbff', '#3d93ff', '#0062ff']
const CELL = 11
const GAP = 3
const columnSx = { display: 'grid', gridTemplateRows: `18px repeat(7, ${CELL}px)`, rowGap: `${GAP}px` }

function formatDuration(durationMs: number, language: string) {
  const totalSeconds = Math.round(durationMs / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (language === 'zh-CN') return minutes ? `${minutes} 分 ${seconds} 秒` : `${seconds} 秒`
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

const swatchSx = (level: number) => ({ width: CELL, height: CELL, borderRadius: '3px', bgcolor: LEVEL_COLORS[level] })

export default function DictationHeatmap({ daily }: { daily: Record<string, VoiceDayStats> }) {
  const { t, language } = useI18n()
  const scrollRef = useRef<HTMLDivElement>(null)
  const weeks = buildHeatmapWeeks(daily)
  const monthName = new Intl.DateTimeFormat(language, { month: 'short' })
  const weekdayName = new Intl.DateTimeFormat(language, { weekday: 'narrow' })

  // 窗口放不下 53 周时，默认露出最近的日期。
  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollLeft = element.scrollWidth
  }, [])

  return (
    <Box sx={{ ...cardSx, p: 2, minWidth: 0 }}>
      <Typography sx={{ ...typo.heading, mb: 1.5 }}>{t('dashboard.heatmap.title')}</Typography>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Box sx={columnSx}>
          <span />
          {[0, 1, 2, 3, 4, 5, 6].map((weekday) => (
            <Typography key={weekday} sx={{ ...typo.caption, lineHeight: `${CELL}px`, color: 'text.secondary' }}>
              {weekday % 2 ? weekdayName.format(new Date(2023, 0, 1 + weekday)) : ''}
            </Typography>
          ))}
        </Box>
        <Box ref={scrollRef} sx={{ overflowX: 'auto', pb: 0.5, minWidth: 0, flex: 1 }}>
          <Box sx={{ display: 'flex', gap: `${GAP}px`, width: 'max-content' }}>
            {weeks.map((week, index) => (
              <Box key={week[0].date} sx={{ ...columnSx, width: CELL }}>
                <Typography sx={{ ...typo.caption, color: 'text.secondary', whiteSpace: 'nowrap' }}>
                  {index > 0 && week[0].month !== weeks[index - 1][0].month ? monthName.format(new Date(2023, week[0].month, 1)) : ''}
                </Typography>
                {week.map((day) => {
                  const label = day.count
                    ? `${day.date} · ${formatDuration(day.durationMs, language)} · ${day.textLength} ${t('dashboard.heatmap.chars')} · ${day.count} ${t('dashboard.heatmap.times')}`
                    : `${day.date} · ${t('dashboard.heatmap.empty')}`
                  return (
                    <Tooltip key={day.date} title={label} arrow disableInteractive>
                      <Box aria-label={label} data-level={day.level} sx={swatchSx(day.level)} />
                    </Tooltip>
                  )
                })}
              </Box>
            ))}
          </Box>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: `${GAP}px`, mt: 1 }}>
        <Typography sx={{ ...typo.caption, color: 'text.secondary', mr: 0.5 }}>{t('dashboard.heatmap.less')}</Typography>
        {LEVEL_COLORS.map((color, level) => <Box key={color} sx={swatchSx(level)} />)}
        <Typography sx={{ ...typo.caption, color: 'text.secondary', ml: 0.5 }}>{t('dashboard.heatmap.more')}</Typography>
      </Box>
    </Box>
  )
}
