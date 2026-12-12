#!/usr/bin/env node
/* =========================================================
   build.js —— 把 _src 分片组装成最终单文件 app-build/index.html
   ---------------------------------------------------------
   数据来源（都不再依赖旧 HTML）：
   · _src/seed.json   —— 词库种子（课程单元 / 12.1 单元 / 默认生词 / 写译词库）
   · _src/writing.js  —— 每个单元的写译范文卡模板
   · _src/shell.html + app.css + app.1…5.js —— 界面与逻辑

   注意：seed.json 只是「首次安装 / 恢复内置词库」的种子。
   运行期以本机存储为准，所以这里改词库不会覆盖用户已经删改过的数据。
   ========================================================= */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, '_src');
const OUT = path.join(ROOT, 'index.html');
const ROOT_COPY = path.join(__dirname, '..', '六级词汇复盘.html');

const read = (name) => fs.readFileSync(path.join(SRC, name), 'utf8');
const seed = JSON.parse(read('seed.json'));

/* ---------- 1. 词库数据块 ---------- */
const J = (v) => JSON.stringify(v);
const countWords = (units) => units.reduce((n, u) => n + u.groups.reduce((m, g) => m + g.words.length, 0), 0);
const totalWords = countWords(seed.units) + countWords([seed.unit1201]) +
  seed.customWords.length + seed.writePhrases.length;

const dataBlock = [
  '/* ================= 词库种子（来自 _src/seed.json，仅首次安装使用） ================= */',
  'const SEED_VERSION = ' + seed.version + ';',
  '',
  'const DEFAULT_UNITS = ' + J(seed.units) + ';',
  '',
  "const STORAGE_KEY = 'cet6_daily_stable_v1';",
  "const PRACTICE_KEY = 'cet6_trans_practice_done';",
  "const CUSTOM_WORD_KEY = 'cet6_custom_words';",
  "const EDITED_ESSAY_KEY = 'cet6_edited_essay';",
  "const WORD_EDIT_KEY = 'cet6_word_edits_v1';",
  "const COURSE_DATA_KEY = 'cet6_course_data_v1';",
  "const WRITE_PHRASE_KEY = 'cet6_write_phrases_v1';",
  "const FIX_FLAG = 'cet6_restore_mastered_v1';",
  '',
  'const UNIT_1201 = ' + J(seed.unit1201) + ';',
  '// 加载动态课程数据',
  'const defaultCustomWords = ' + J(seed.customWords) + ';',
  '// 独立写译词库',
  'const defaultWritePhrases = ' + J(seed.writePhrases) + ';',
  'let writePhrases = defaultWritePhrases.map((w) => ({ ...w }));',
  read('write_examples.js'),
  ''
].join('\n');

/* ---------- 2. 写译卡模板 ---------- */
const writingBlock = [
  '/* ================= 写译卡模板（_src/writing.js） ================= */',
  read('writing.js'),
  ''
].join('\n');

/* ---------- 3. 应用逻辑 ---------- */
const appBlock = [
  read('app.1.core.js').replace('/*@DATA_BLOCK@*/', () => '/* 数据块已在脚本顶部注入 */'),
  read('app.2.data.js'),
  read('app.3.home.js'),
  read('app.4.study.js'),
  read('app.5.boot.js'),
  read('app.6.search.js'),
  read('app.7.sync.js')
].join('\n\n');

const html = read('shell.html')
  .replace('/*@STYLE@*/', () => read('app.css'))
  .replace('/*@DATA@*/', () => dataBlock)
  .replace('/*@WRITING@*/', () => writingBlock)
  .replace('/*@APP@*/', () => appBlock);

/* ---------- 4. 自检 ---------- */
['/*@STYLE@*/', '/*@DATA@*/', '/*@WRITING@*/', '/*@APP@*/', '/*@DATA_BLOCK@*/'].forEach((mark) => {
  if (html.includes(mark)) throw new Error('占位符未替换：' + mark);
});

const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
if (!scriptMatch) throw new Error('未找到主脚本');
new Function(scriptMatch[1]); /* 语法编译检查（不执行） */

/* check_bugs.js / gen_incremental.js 依赖这些标记与顺序，改动前请先看那两个脚本 */
[
  'const DEFAULT_UNITS = ',
  'const STORAGE_KEY = ',
  'const UNIT_1201 = {',
  '// 加载动态课程数据',
  'const defaultCustomWords = ',
  '// 独立写译词库',
  'const defaultWritePhrases = [',
  'let writePhrases ='
].forEach((mark) => {
  if (!html.includes(mark)) throw new Error('缺少脚本依赖标记：' + mark);
});

if (!totalWords) throw new Error('词库为空');

fs.writeFileSync(OUT, html, 'utf8');
fs.writeFileSync(ROOT_COPY, html, 'utf8');

/* ---------- 5. 词库热更新包 ---------- */
const WB_PATH = path.join(ROOT, 'wordbank.json');
const bankBody = {
  units: seed.units.concat([seed.unit1201]),
  customWords: seed.customWords,
  writePhrases: seed.writePhrases
};
let wbVersion = 1;
let wbUpdatedAt = new Date().toISOString();
try {
  const prevBank = JSON.parse(fs.readFileSync(WB_PATH, 'utf8'));
  const prevBody = { units: prevBank.units, customWords: prevBank.customWords, writePhrases: prevBank.writePhrases };
  if (JSON.stringify(prevBody) === JSON.stringify(bankBody)) {
    /* 内容没变就不涨版本号，避免客户端白更新一次 */
    wbVersion = Number(prevBank.version) || 1;
    wbUpdatedAt = prevBank.updatedAt || wbUpdatedAt;
  } else {
    wbVersion = (Number(prevBank.version) || 0) + 1;
  }
} catch (e) { wbVersion = 1; }
const wordbank = Object.assign({ version: wbVersion, updatedAt: wbUpdatedAt }, bankBody);
fs.writeFileSync(WB_PATH, JSON.stringify(wordbank, null, 1), 'utf8');

console.log('✅ 构建完成：' + OUT);
console.log('   文件大小：' + (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1) + ' KB');
console.log('   词库种子：' + totalWords + ' 条（课程 ' + countWords(seed.units) +
  ' + 12.1单元 ' + countWords([seed.unit1201]) +
  ' + 默认生词 ' + seed.customWords.length +
  ' + 写译词库 ' + seed.writePhrases.length + '）');
console.log('   单元数：' + seed.units.length + ' + 1，写译模板：4 套');
console.log('   已同步：' + path.basename(ROOT_COPY));
console.log('   词库更新包：wordbank.json v' + wbVersion);
