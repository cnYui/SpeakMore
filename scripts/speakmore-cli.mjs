#!/usr/bin/env node
/**
 * SpeakMore 听写导出（只读）。读本机 history-archive/ 和 history.json，按本机本地日期导出。
 *
 *   node scripts/speakmore-cli.mjs days
 *   node scripts/speakmore-cli.mjs export --date today --format md
 *   node scripts/speakmore-cli.mjs export --from 2026-11-01 --to 2026-11-30 --out nov.json
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { normalizeHistoryItem, localDayKey } = require('../electron-app/history-stats-store.js');

const USAGE = `用法:
  speakmore-cli days [--format text|json]
  speakmore-cli export (--date YYYY-MM-DD|today|yesterday | --from YYYY-MM-DD --to YYYY-MM-DD)
                       [--format json|md] [--out 文件]
通用: --data-dir <userData 目录或其中的 local-data>`;

function appDataRoot() {
  if (process.platform === 'win32') return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support');
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
}

function modifiedAt(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

export function resolveDataDir(explicit) {
  const override = explicit || process.env.SPEAKMORE_USER_DATA_DIR;
  if (override) {
    const nested = path.join(override, 'local-data');
    return fs.existsSync(nested) ? nested : override;
  }
  // 开发态用 typeless-local，打包版用 SpeakMore：取最近写过历史的那个。
  const candidates = ['typeless-local', 'SpeakMore'].map((name) => path.join(appDataRoot(), name, 'local-data'));
  return candidates.sort((a, b) => modifiedAt(path.join(b, 'history.json')) - modifiedAt(path.join(a, 'history.json')))[0];
}

function readItems(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const value = JSON.parse(text);
  return Array.isArray(value) ? value : [];
}

export function loadEntries(dataDir) {
  const archiveDir = path.join(dataDir, 'history-archive');
  const archived = fs.existsSync(archiveDir)
    ? fs.readdirSync(archiveDir)
      .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .flatMap((name) => readItems(path.join(archiveDir, name)))
    : [];
  const byId = new Map();
  for (const raw of [...archived, ...readItems(path.join(dataDir, 'history.json'))]) {
    const item = normalizeHistoryItem(raw);
    // 听写取润色后的文字；翻译和自由提问取本人说的原话，模型给的译文 / 回答放在 result。
    const dictate = item.mode === 'Dictate';
    const completed = item.status === 'completed';
    const text = (dictate ? item.refinedText || item.rawText : item.rawText).trim();
    const result = dictate || !completed ? '' : item.refinedText.trim();
    const day = localDayKey(item.createdAt);
    // 翻译 / 提问即使模型调用失败，说过的原话也保留。
    if ((dictate && !completed) || item.isTestRecord || !text || !day) continue;
    byId.set(item.id, {
      id: item.id,
      date: day,
      time: new Date(item.createdAt).toTimeString().slice(0, 8),
      createdAt: item.createdAt,
      mode: item.mode,
      status: item.status,
      durationMs: item.durationMs,
      textLength: dictate ? item.textLength : text.length,
      text,
      ...(result ? { result } : {}),
    });
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function summarizeDays(entries) {
  const days = new Map();
  for (const entry of entries) {
    const day = days.get(entry.date) || { date: entry.date, count: 0, durationMs: 0, textLength: 0 };
    day.count += 1;
    day.durationMs += entry.durationMs;
    day.textLength += entry.textLength;
    days.set(entry.date, day);
  }
  return [...days.values()];
}

const MODE_NAMES = { Dictate: '听写', Translate: '语音翻译', Ask: '自由提问' };
const indent = (text) => text.replace(/\r?\n/g, '\n  ');
const seconds = (ms) => Math.round(ms / 100) / 10;

export function toMarkdown(entries) {
  return summarizeDays(entries).map((day) => [
    `## ${day.date}（${day.count} 条，${seconds(day.durationMs)} 秒，${day.textLength} 字）`,
    '',
    ...entries.filter((entry) => entry.date === day.date).map((entry) => (
      `- ${entry.time}（${seconds(entry.durationMs)} 秒，${MODE_NAMES[entry.mode]}${entry.status === 'error' ? '，失败' : ''}）${indent(entry.text)}`
        + (entry.result ? `\n  → ${indent(entry.result)}` : '')
    )),
    '',
  ].join('\n')).join('\n');
}

function parseDay(value) {
  const offset = { today: 0, yesterday: -1 }[value];
  if (offset !== undefined) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return localDayKey(date);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || localDayKey(`${value}T12:00:00`) !== value) {
    throw new Error(`日期无效: ${value}`);
  }
  return value;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 2) {
    const name = rest[index].replace(/^--/, '');
    if (!['date', 'from', 'to', 'format', 'out', 'data-dir'].includes(name) || rest[index + 1] === undefined) {
      throw new Error(`无法识别的参数: ${rest[index]}`);
    }
    options[name] = rest[index + 1];
  }
  return { command, options };
}

export function run(argv) {
  const { command, options } = parseArgs(argv);
  if (command !== 'days' && command !== 'export') throw new Error(USAGE);
  const dataDir = resolveDataDir(options['data-dir']);
  if (!fs.existsSync(dataDir)) throw new Error(`找不到 SpeakMore 数据目录: ${dataDir}`);
  const entries = loadEntries(dataDir);

  if (command === 'days') {
    const days = summarizeDays(entries);
    if (options.format === 'json') return `${JSON.stringify(days, null, 2)}\n`;
    return days.map((day) => `${day.date}\t${day.count} 条\t${seconds(day.durationMs)} 秒\t${day.textLength} 字\n`).join('');
  }

  if (!options.date && !options.from && !options.to) throw new Error(USAGE);
  const from = parseDay(options.date || options.from || '0001-01-01');
  const to = parseDay(options.date || options.to || 'today');
  const selected = entries.filter((entry) => entry.date >= from && entry.date <= to);
  const format = options.format || 'json';
  if (format !== 'json' && format !== 'md') throw new Error(`不支持的格式: ${format}`);
  const output = format === 'md'
    ? toMarkdown(selected)
    : `${JSON.stringify({ from, to, days: summarizeDays(selected), entries: selected }, null, 2)}\n`;
  if (!options.out) return output;
  fs.writeFileSync(options.out, output, 'utf8');
  return `已写入 ${selected.length} 条到 ${options.out}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(run(process.argv.slice(2)));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
