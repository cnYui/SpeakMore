import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from './speakmore-cli.mjs';

const item = (id, date, extra = {}) => ({
  id,
  createdAt: date.toISOString(),
  mode: 'Dictate',
  status: 'completed',
  rawText: 'raw',
  refinedText: `text ${id}`,
  durationMs: 2000,
  ...extra,
});

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speakmore-cli-'));
  fs.mkdirSync(path.join(dir, 'history-archive'));
  const old = item('old', new Date(2026, 0, 1, 0, 10));
  const shared = item('shared', new Date(2026, 0, 2, 23, 50));
  fs.writeFileSync(path.join(dir, 'history-archive', '2026-01-01.json'), JSON.stringify([old]));
  fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify([
    shared,
    item('failed', new Date(2026, 0, 2, 9), { status: 'error' }),
    item('fake', new Date(2026, 0, 2, 9), { isTestRecord: true }),
  ]));
  return dir;
}

test('export 按本地日期合并归档和历史，过滤失败与测试记录', () => {
  const dir = fixture();
  const all = JSON.parse(run(['export', '--from', '2026-01-01', '--to', '2026-01-02', '--data-dir', dir]));
  assert.deepEqual(all.entries.map((entry) => entry.id), ['old', 'shared']);
  const one = JSON.parse(run(['export', '--date', '2026-01-02', '--data-dir', dir]));
  assert.deepEqual(one.entries.map((entry) => [entry.time, entry.text]), [['23:50:00', 'text shared']]);
  assert.match(run(['export', '--date', '2026-01-01', '--format', 'md', '--data-dir', dir]), /## 2026-01-01（1 条/);
  assert.match(run(['days', '--data-dir', dir]), /2026-01-02\t1 条\t2 秒/);
});

test('翻译和自由提问导出原话与结果，失败也保留原话', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speakmore-cli-'));
  fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify([
    item('t', new Date(2026, 0, 3, 9), { mode: 'Translate', rawText: '你好', refinedText: 'こんにちは' }),
    item('q', new Date(2026, 0, 3, 10), { mode: 'Ask', status: 'error', rawText: '几点了', refinedText: '' }),
  ]));
  const { entries } = JSON.parse(run(['export', '--date', '2026-01-03', '--data-dir', dir]));
  assert.deepEqual(entries.map((entry) => [entry.text, entry.result, entry.textLength]), [['你好', 'こんにちは', 2], ['几点了', undefined, 3]]);
  assert.match(run(['export', '--date', '2026-01-03', '--format', 'md', '--data-dir', dir]), /语音翻译）你好\n  → こんにちは[\s\S]*自由提问，失败）几点了/);
});

test('非法参数报错', () => {
  const dir = fixture();
  assert.throws(() => run(['export', '--date', '2026-13-01', '--data-dir', dir]), /日期无效/);
  assert.throws(() => run(['export', '--data-dir', dir]), /用法/);
});
