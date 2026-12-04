/**
 * 一次性：把用户导出的备份里「重复 ID 的写译词条」预修好，方便直接导入。
 * 规则与 App 内 repairDuplicateIds() 完全一致：
 *  - 先占住课程词条 id；
 *  - customWords 从 1000 起分配，writePhrases 从 3000 起分配；
 *  - 已被占用的 id 重新分配为「当前已占用的、不小于该区间的最大 id + 1」。
 */
const fs = require('fs');
const path = require('path');

const SRC = process.argv[2];
const OUT = process.argv[3];
if (!SRC || !OUT) { console.error('usage: node repair_backup.js <src.json> <out.json>'); process.exit(1); }

const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));
const backup = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const data = backup.data || backup;

const courseIds = new Set();
[].concat(seed.units, [seed.unit1201]).forEach((u) => {
  (u.groups || []).forEach((g) => (g.words || []).forEach((w) => courseIds.add(String(w.id))));
});

const seen = new Set();
courseIds.forEach((id) => seen.add(id));

function nextFree(floor) {
  let max = floor - 1;
  seen.forEach((s) => { const n = parseInt(s, 10); if (n >= floor && n > max) max = n; });
  return String(max + 1);
}

function repairList(list, floor, stats) {
  if (!Array.isArray(list)) return list;
  return list.map((item) => {
    if (!item || !item.word) return item;
    const id = String(item.id);
    if (!seen.has(id)) { seen.add(id); return item; }
    const newId = nextFree(floor);
    seen.add(newId);
    stats.push({ from: id, to: newId, word: item.word });
    return { ...item, id: newId };
  });
}

/** 备份里的值可能是 JSON 字符串，也可能是数组 */
function parseList(v) {
  if (Array.isArray(v)) return { list: v, raw: false };
  if (typeof v === 'string') {
    try { const p = JSON.parse(v); if (Array.isArray(p)) return { list: p, raw: true }; } catch (e) { /* ignore */ }
  }
  return { list: null, raw: false };
}

const stats = [];
const customSrc = parseList(data.cet6_custom_words_v1);
const writeSrc = parseList(data.cet6_write_phrases_v1);
const custom = customSrc.list ? repairList(customSrc.list, 1000, stats) : null;
const write = writeSrc.list ? repairList(writeSrc.list, 3000, stats) : null;

const outData = { ...data };
if (custom) outData.cet6_custom_words_v1 = customSrc.raw ? JSON.stringify(custom) : custom;
if (write) outData.cet6_write_phrases_v1 = writeSrc.raw ? JSON.stringify(write) : write;

// 被改名的那几条，进度沿用旧 id 的那一份，避免全部清零
let progress = null;
try { progress = JSON.parse(data.cet6_daily_stable_v1 || '{}'); } catch (e) { progress = null; }
if (progress) {
  const used = new Set(Object.keys(progress));
  stats.forEach((s) => {
    if (!used.has(s.to) && progress[s.from]) { progress[s.to] = { ...progress[s.from] }; used.add(s.to); }
  });
  outData.cet6_daily_stable_v1 = JSON.stringify(progress);
}

const out = { ...backup, data: outData };
fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');

console.log('修复条目：' + stats.length);
stats.forEach((s) => console.log('  ' + s.from + ' → ' + s.to + '  ' + s.word));
console.log('写译词条数：' + (write ? write.length : '?'));
