/**
 * 听写归档：history.json 只保留最近 200 条，这里按本地日期另存全部听写正文，供按日导出。
 * 用户删除或清空历史时必须同步删掉归档里的文字。
 */
const { normalizeHistoryItem, localDayKey } = require('./history-stats-store');

const ARCHIVE_DIR = 'history-archive';
const ARCHIVE_INDEX_FILE = `${ARCHIVE_DIR}/index.json`;

const dayFile = (day) => `${ARCHIVE_DIR}/${day}.json`;

function createHistoryArchive({ readJsonFile, writeJsonFile, readHistoryItems }) {
  function readDay(day) {
    const value = readJsonFile(dayFile(day), []);
    return Array.isArray(value) ? value : [];
  }

  function readDays() {
    const value = readJsonFile(ARCHIVE_INDEX_FILE, null);
    return Array.isArray(value?.days) ? value.days : null;
  }

  function put(days, items) {
    const byDay = new Map();
    for (const item of items.map(normalizeHistoryItem)) {
      const day = item.isTestRecord ? '' : localDayKey(item.createdAt);
      if (!day) continue;
      byDay.set(day, [...(byDay.get(day) || []), item]);
    }
    for (const [day, incoming] of byDay) {
      const ids = new Set(incoming.map((item) => item.id));
      writeJsonFile(dayFile(day), [...readDay(day).filter((item) => !ids.has(item.id)), ...incoming]);
    }
    const nextDays = [...new Set([...days, ...byDay.keys()])].sort();
    writeJsonFile(ARCHIVE_INDEX_FILE, { days: nextDays });
    return nextDays;
  }

  // 第一次用到归档时，把现有历史搬进来。
  function ensureSeeded() {
    return readDays() || put([], readHistoryItems());
  }

  return {
    ensureSeeded,
    upsert(item) {
      put(ensureSeeded(), [item]);
    },
    remove(id) {
      for (const day of ensureSeeded()) {
        const items = readDay(day);
        const rest = items.filter((item) => item.id !== id);
        if (rest.length !== items.length) writeJsonFile(dayFile(day), rest);
      }
    },
    clear() {
      for (const day of ensureSeeded()) writeJsonFile(dayFile(day), []);
      writeJsonFile(ARCHIVE_INDEX_FILE, { days: [] });
    },
  };
}

module.exports = {
  ARCHIVE_DIR,
  createHistoryArchive,
};
