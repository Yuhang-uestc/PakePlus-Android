/* 一次性脚本：从重构前的 index.backup.html 里把「词库种子」与「写译范文模板」
   抽取成 _src/seed.json 与 _src/writing.js。
   之后 build.js 只依赖这两个数据文件，不再解析旧 HTML。
   跑完即可删除本文件（也可以留着当追溯工具）。 */
const fs = require('fs');
const path = require('path');

const SRC = __dirname;
const BACKUP = path.join(SRC, '..', 'index.backup.html');
const backup = fs.readFileSync(BACKUP, 'utf8');

function slice(startMarker, endMarker) {
  const a = backup.indexOf(startMarker);
  if (a < 0) throw new Error('缺少起始标记：' + startMarker);
  const b = backup.indexOf(endMarker, a + startMarker.length);
  if (b < 0) throw new Error('缺少结束标记：' + endMarker);
  return backup.slice(a + startMarker.length, b).trim().replace(/;$/, '');
}

const units = eval('(' + slice('const DEFAULT_UNITS = ', 'const STORAGE_KEY = ') + ')');
const unit1201 = eval('(' + slice('const UNIT_1201 = ', '// 加载动态课程数据') + ')');
let customWords = eval('(' + slice('const defaultCustomWords = ', '// 独立写译词库') + ')');
const writePhrases = eval('(' + slice('const defaultWritePhrases = ', 'let writePhrases =') + ')');

// 去掉与课程单词重复的那条默认生词（id 1027 outstanding，课程里已有 id 9）
const DUP_IDS = [1027];
customWords = customWords.filter((w) => !DUP_IDS.includes(w.id));

const seed = {
  version: 2,
  note: '词库种子：仅在首次安装 / 恢复内置词库时使用；日常以本机存储（localStorage + 私有目录 JSON）为准。',
  units,
  unit1201,
  customWords,
  writePhrases
};
fs.writeFileSync(path.join(SRC, 'seed.json'), JSON.stringify(seed, null, 2), 'utf8');

/* ---------- 写译卡模板 ---------- */
function extractTemplates(src) {
  const re = /writingCard\.innerHTML\s*=\s*`/g;
  const out = [];
  let m;
  while ((m = re.exec(src))) {
    let i = re.lastIndex;
    const stack = [{ type: 'tpl', brace: 0 }];
    let text = '';
    while (i < src.length) {
      const top = stack[stack.length - 1];
      const c = src[i];
      if (top.type === 'tpl') {
        if (c === '\\') { text += c + (src[i + 1] || ''); i += 2; continue; }
        if (c === '`') {
          stack.pop();
          if (!stack.length) { i += 1; break; }
          text += c; i += 1; continue;
        }
        if (c === '$' && src[i + 1] === '{') {
          stack.push({ type: 'code', brace: 0 });
          text += '${'; i += 2; continue;
        }
        text += c; i += 1; continue;
      }
      if (c === '`') { stack.push({ type: 'tpl' }); text += c; i += 1; continue; }
      if (c === '"' || c === "'") {
        const q = c;
        text += c; i += 1;
        while (i < src.length) {
          text += src[i];
          if (src[i] === '\\') { text += src[i + 1] || ''; i += 2; continue; }
          if (src[i] === q) { i += 1; break; }
          i += 1;
        }
        continue;
      }
      if (c === '{') { top.brace += 1; text += c; i += 1; continue; }
      if (c === '}') {
        if (top.brace === 0) { stack.pop(); text += c; i += 1; continue; }
        top.brace -= 1; text += c; i += 1; continue;
      }
      text += c; i += 1;
    }
    out.push(text);
    re.lastIndex = i;
  }
  return out;
}

const tpls = extractTemplates(backup);
if (tpls.length !== 4) throw new Error('模板数量异常：' + tpls.length);

const normalize = (text) => text
  .replace(/id="editableEssayArea"/g, 'data-essay-area="${u.id}"')
  .replace(/ onclick="speak\('[^"]*'\)"/g, '');

const [t0, t1, t2, t3] = tpls.map(normalize);

const writingJs = `/* 写译范文模板（原样取自重构前版本，仅把编辑区改成 data-essay-area、去掉发音按钮）。
   这是「每个单元范文卡」的固定文案，属于界面内容而非词库数据。 */
function writingTplDefault(u) {
  return \`${t0}\`;
}

function writingTpl1124(u) {
  return \`${t1}\`;
}

function writingTpl1130(u) {
  return \`${t2}\`;
}

function writingTplPractice(u, practiceHtml) {
  return \`${t3}\`;
}
`;
fs.writeFileSync(path.join(SRC, 'writing.js'), writingJs, 'utf8');

const countWords = (us) => us.reduce((n, u) => n + u.groups.reduce((m, g) => m + g.words.length, 0), 0);
console.log('seed.json 已生成');
console.log('  课程单元：', units.length, '词：', countWords(units));
console.log('  12.1 单元：', countWords([unit1201]));
console.log('  默认生词：', customWords.length);
console.log('  写译词库：', writePhrases.length);
console.log('  合计：', countWords(units) + countWords([unit1201]) + customWords.length + writePhrases.length);
