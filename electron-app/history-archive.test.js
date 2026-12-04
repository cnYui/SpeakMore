const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryRepository } = require('./history-repository');
const { localDayKey } = require('./history-stats-store');

function createMemoryJsonStore(files = {}) {
  return {
    files,
    readJsonFile: (name, fallback) => (Object.hasOwn(files, name) ? structuredClone(files[name]) : fallback),
    writeJsonFile: (name, value) => {
      files[name] = structuredClone(value);
      return value;
    },
  };
}

const record = (id, index) => ({
  id,
  createdAt: new Date(2026, 0, 1, 12, 0, index).toISOString(),
  mode: 'Dictate',
  status: 'completed',
  refinedText: '你好',
  durationMs: 1000,
});
const DAY = localDayKey(new Date(2026, 0, 1, 12));
const archived = (store) => store.files[`history-archive/${DAY}.json`].map((item) => item.id);

test('归档保留超过 200 条的记录，删除和清空同步到归档', () => {
  const store = createMemoryJsonStore();
  const repository = createHistoryRepository(store);
  for (let index = 0; index < 201; index += 1) repository.upsertHistoryItem(record(`a-${index}`, index));

  assert.equal(repository.readHistoryItems().length, 200);
  assert.equal(archived(store).length, 201);
  assert.equal(repository.readHistoryStatsForDashboard().daily[DAY].count, 201);

  repository.removeArchivedHistoryItem('a-0');
  assert.equal(archived(store).includes('a-0'), false);

  repository.clearHistoryArchive();
  assert.deepEqual(archived(store), []);
  assert.equal(repository.readHistoryStatsForDashboard().daily[DAY].durationMs, 201000);
});

test('翻译和自由提问进归档与日历，字数只算原话', () => {
  const store = createMemoryJsonStore();
  const repository = createHistoryRepository(store);
  repository.upsertHistoryItem({ ...record('t', 1), mode: 'Translate', rawText: '你好', refinedText: 'こんにちは' });
  repository.upsertHistoryItem({ ...record('q', 2), mode: 'Ask', rawText: '几点了', refinedText: '现在是晚上八点整。' });
  const stats = repository.readHistoryStatsForDashboard();

  assert.deepEqual(archived(store), ['t', 'q']);
  assert.equal(stats.totalTextLength, 5);
  assert.deepEqual(stats.daily[DAY], { durationMs: 2000, textLength: 5, count: 2 });
});

test('旧统计文件缺少 daily 时从历史回填且不改累计总数', () => {
  const store = createMemoryJsonStore({
    'history.json': [record('old', 1)],
    'history-stats.json': { completedCount: 9, totalDurationMs: 9000, totalTextLength: 18, countedHistoryIds: ['old'] },
  });
  const stats = createHistoryRepository(store).readHistoryStatsForDashboard();

  assert.equal(stats.totalDurationMs, 9000);
  assert.deepEqual(stats.daily[DAY], { durationMs: 1000, textLength: 2, count: 1 });
});
