const crypto = require('crypto');

const MAX_HISTORY_ITEMS = 200;
const MAX_COUNTED_HISTORY_IDS = 5000;
const HAND_TYPED_CHARS_PER_MINUTE = 60;

function countTextLength(text) {
  return String(text || '').trim().length;
}

function normalizeHistoryItem(item = {}) {
  const refinedText = String(item.refinedText || '');
  const rawText = String(item.rawText || '');
  const finalText = refinedText || rawText;

  return {
    id: String(item.id || crypto.randomUUID()),
    createdAt: String(item.createdAt || new Date().toISOString()),
    mode: ['Dictate', 'Ask', 'Translate'].includes(item.mode) ? item.mode : 'Dictate',
    status: item.status === 'error' ? 'error' : 'completed',
    rawText,
    refinedText,
    isTestRecord: Boolean(item.isTestRecord),
    errorCode: item.errorCode ? String(item.errorCode) : undefined,
    durationMs: Math.max(0, Number(item.durationMs) || 0),
    textLength: Math.max(0, Number(item.textLength) || countTextLength(finalText)),
  };
}

function createEmptyHistoryStats() {
  return {
    schemaVersion: 1,
    completedCount: 0,
    totalDurationMs: 0,
    totalTextLength: 0,
    countedHistoryIds: [],
    daily: {},
  };
}

// 按本机本地日期归日，热力图和导出用同一口径。
function localDayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 翻译和自由提问的结果是模型写的，字数只算本人说出口的原话。
function spokenLength(item) {
  return item.mode !== 'Dictate' && item.rawText.trim() ? countTextLength(item.rawText) : item.textLength;
}

function normalizeDaily(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([day]) => /^\d{4}-\d{2}-\d{2}$/.test(day))
    .map(([day, entry]) => [day, {
      durationMs: Math.max(0, Number(entry?.durationMs) || 0),
      textLength: Math.max(0, Number(entry?.textLength) || 0),
      count: Math.max(0, Number(entry?.count) || 0),
    }]));
}

function addToDaily(daily, item) {
  const day = item.status === 'completed' && !item.isTestRecord ? localDayKey(item.createdAt) : '';
  if (!day) return daily;
  const entry = daily[day] || { durationMs: 0, textLength: 0, count: 0 };
  return {
    ...daily,
    [day]: {
      durationMs: entry.durationMs + item.durationMs,
      textLength: entry.textLength + spokenLength(item),
      count: entry.count + 1,
    },
  };
}

// 旧版统计文件没有按日数据时，从现存历史补一次；累计总数不动。
function createDailyFromItems(items = []) {
  return items.map(normalizeHistoryItem).reduce(addToDaily, {});
}

function normalizeHistoryStats(value = {}) {
  const fallback = createEmptyHistoryStats();
  const countedHistoryIds = Array.isArray(value.countedHistoryIds)
    ? value.countedHistoryIds.map(String).filter(Boolean).slice(0, MAX_COUNTED_HISTORY_IDS)
    : [];

  return {
    ...fallback,
    schemaVersion: 1,
    completedCount: Math.max(0, Number(value.completedCount) || 0),
    totalDurationMs: Math.max(0, Number(value.totalDurationMs) || 0),
    totalTextLength: Math.max(0, Number(value.totalTextLength) || 0),
    countedHistoryIds,
    daily: normalizeDaily(value.daily),
  };
}

function updateHistoryStatsForItem(stats, item) {
  const normalizedStats = normalizeHistoryStats(stats);
  const normalizedItem = normalizeHistoryItem(item);

  if (normalizedItem.status !== 'completed') return normalizedStats;
  if (normalizedStats.countedHistoryIds.includes(normalizedItem.id)) return normalizedStats;

  return {
    ...normalizedStats,
    completedCount: normalizedStats.completedCount + 1,
    totalDurationMs: normalizedStats.totalDurationMs + normalizedItem.durationMs,
    totalTextLength: normalizedStats.totalTextLength + spokenLength(normalizedItem),
    countedHistoryIds: [normalizedItem.id, ...normalizedStats.countedHistoryIds].slice(0, MAX_COUNTED_HISTORY_IDS),
    daily: addToDaily(normalizedStats.daily, normalizedItem),
  };
}

function createHistoryStatsFromItems(items = []) {
  return items
    .map(normalizeHistoryItem)
    .reduce((stats, item) => updateHistoryStatsForItem(stats, item), createEmptyHistoryStats());
}

function calculateHistoryStatsForDashboard(stats) {
  const normalizedStats = normalizeHistoryStats(stats);
  const totalMinutes = normalizedStats.totalDurationMs / 60000;
  const averageCharsPerMinute = totalMinutes > 0 ? Math.round(normalizedStats.totalTextLength / totalMinutes) : 0;
  const savedMinutes = Math.max((normalizedStats.totalTextLength / HAND_TYPED_CHARS_PER_MINUTE) - totalMinutes, 0);

  return {
    totalCount: normalizedStats.completedCount,
    completedCount: normalizedStats.completedCount,
    totalDurationMs: normalizedStats.totalDurationMs,
    totalTextLength: normalizedStats.totalTextLength,
    averageCharsPerMinute,
    savedMs: Math.round(savedMinutes * 60000),
    daily: normalizedStats.daily,
  };
}

function upsertHistoryItemWithStats(items, stats, item) {
  const normalized = normalizeHistoryItem(item);
  const remaining = Array.isArray(items)
    ? items.map(normalizeHistoryItem).filter((historyItem) => historyItem.id !== normalized.id)
    : [];

  return {
    items: [normalized, ...remaining].slice(0, MAX_HISTORY_ITEMS),
    stats: updateHistoryStatsForItem(stats, normalized),
  };
}

module.exports = {
  MAX_HISTORY_ITEMS,
  MAX_COUNTED_HISTORY_IDS,
  HAND_TYPED_CHARS_PER_MINUTE,
  normalizeHistoryItem,
  createEmptyHistoryStats,
  localDayKey,
  createDailyFromItems,
  normalizeHistoryStats,
  createHistoryStatsFromItems,
  updateHistoryStatsForItem,
  calculateHistoryStatsForDashboard,
  upsertHistoryItemWithStats,
};
