/* =========================================================
   六级词汇 · 课程配套复盘   （单文件离线版）
   结构：基础工具 / 存储层 / 数据层 / 首页渲染 / 学习引擎
   说明：数据层（DEFAULT_UNITS、UNIT_1201、默认生词、默认写译词、
         存储键）由构建脚本从 index.backup.html 原样切片注入，
         保证词条、ID、范文一个字节都不变。
   ========================================================= */

/*@DATA_BLOCK@*/

/* ---------------- 学习阶段与复习节奏（与原版一致） ---------------- */
const STAGE_FLIP = 0;
const STAGE_CHOICE = 1;
const STAGE_SPELL = 2;
const STAGE_MASTERED = 3;
const REVIEW_INTERVALS = [1, 2, 4, 7];

/* ---------------- 运行时状态 ---------------- */
let UNITS = [];
let progress = {};
let practiceDone = { 'today_1123': true, 'today_1124': false };
let customWords = [];
let wordEdits = {};
let editedEssays = {};

/* 学习会话状态在 app.4.study.js 中声明，这里只保留与存储相关的临时变量 */
let editSaveTimer = null;
/** 覆盖/增量导入后置为 true：页面卸载时不再把旧内存写回去 */
let flushDisabled = false;

/** 保证每个词条都有进度对象（导入合并后调用） */
function ensureProgressForWords() {
  let changed = false;
  getAllWords().forEach((w) => {
    if (!progress[w.id]) { progress[w.id] = defaultProgress(); changed = true; }
  });
  if (changed) saveProgress();
}
let wordIndexCache = null;

/* =========================================================
   基础工具
   ========================================================= */
const $ = (id) => document.getElementById(id);

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
}
/** 先转义再换行，用于任意用户文本 */
function br(value) {
  // 数据里的换行有 \n 和字面量 <br> 两种写法，统一成真正的换行再转义
  const normalized = String(value == null ? '' : value).replace(/<br\s*\/?>/gi, '\n');
  return esc(normalized).replace(/\r\n|\r|\n/g, '<br>');
}
function pad2(n) { return String(n).padStart(2, '0'); }

function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function debounce(fn, wait) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

/** 本地日期（修复原版用 UTC 导致 0:00-7:59 算成前一天的问题） */
function dateToStr(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function getTodayStr() { return dateToStr(new Date()); }

/* 发音：原版用浏览器自带的语音合成（Android WebView / 桌面 Chrome 都支持） */
function ttsUrl(text) {
  return 'https://dict.youdao.com/dictvoice?type=2&audio=' + encodeURIComponent(String(text).trim());
}
let ttsAudio = null;
function speakOnline(text) {
  try {
    if (!ttsAudio) ttsAudio = new Audio();
    ttsAudio.pause();
    ttsAudio.src = ttsUrl(text);
    const p = ttsAudio.play();
    if (p && p.catch) p.catch(function () { toast('发音加载失败，检查一下网络', 'err'); });
  } catch (e) {
    toast('当前环境不支持发音', 'err');
  }
}
function speak(text) {
  if (!text) return;
  const t = String(text).trim();
  if (!t) return;
  if ('speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(t);
      u.lang = 'en-US';
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
      return;
    } catch (e) { /* WebView 里可能没有可用引擎，落到在线发音 */ }
  }
  speakOnline(t);
}
function getWeekStart() {
  const d = new Date();
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  return dateToStr(d);
}
function getDayDiff(dateStr) {
  if (!dateStr) return 0;
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return 0;
  const learn = new Date(y, m - 1, d);
  const now = new Date();
  learn.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);
  return Math.floor((now - learn) / 86400000);
}

function formatDuration(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return sec + ' 秒';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + ' 分 ' + (sec % 60) + ' 秒';
  return Math.floor(min / 60) + ' 小时 ' + (min % 60) + ' 分';
}

/* =========================================================
   存储层：localStorage 为主，原生文件为安全网
   ========================================================= */
const LS = {
  has(key) { try { return localStorage.getItem(key) !== null; } catch (e) { return false; } },
  raw(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      console.warn('[存储] 解析失败：' + key, e);
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn('[存储] 写入失败：' + key, e);
      return false;
    }
  },
  del(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
};

const META_KEY = 'cet6_meta_v1';
const META = { savedAt: {}, lastBoot: 0, seedVersion: 0 };

function loadMeta() {
  const m = LS.get(META_KEY, null);
  if (m && typeof m === 'object') {
    META.savedAt = m.savedAt && typeof m.savedAt === 'object' ? m.savedAt : {};
    META.lastBoot = Number(m.lastBoot) || 0;
    META.seedVersion = Number(m.seedVersion) || 0;
  }
}
function touchMeta(key) {
  META.savedAt[key] = Date.now();
  LS.set(META_KEY, { version: 2, savedAt: META.savedAt, lastBoot: META.lastBoot, seedVersion: META.seedVersion || 0 });
}

/** PakePlus / Tauri 私有目录双写（老版本调用的接口保持兼容） */
const Native = {
  get ok() {
    try { return !!(window.__TAURI__ && window.__TAURI__.fs && window.__TAURI__.path); }
    catch (e) { return false; }
  },
  async filePath(name) {
    const p = window.__TAURI__.path;
    const dir = await p.appDataDir();
    return p.join(dir, name);
  },
  async write(name, data) {
    try {
      const fs = window.__TAURI__.fs;
      await fs.writeTextFile(await this.filePath(name), JSON.stringify(data, null, 2));
      return true;
    } catch (e) {
      return false;
    }
  },
  async read(name) {
    try {
      const fs = window.__TAURI__.fs;
      const path = await this.filePath(name);
      if (fs.exists && !(await fs.exists(path))) return null;
      return JSON.parse(await fs.readTextFile(path));
    } catch (e) {
      return null;
    }
  },
  async mtime(name) {
    try {
      const fs = window.__TAURI__.fs;
      if (!fs.stat) return 0;
      const st = await fs.stat(await this.filePath(name));
      const m = st && st.mtime;
      if (!m) return 0;
      const t = m instanceof Date ? m.getTime() : (typeof m === 'number' ? m : new Date(m).getTime());
      return isNaN(t) ? 0 : t;
    } catch (e) {
      return 0;
    }
  }
};

/** 兼容旧代码里 backupToNativeFile / loadFromNativeFile 的调用方式 */
async function backupToNativeFile(key, data, filename) {
  await Native.write(filename, data);
}
async function loadFromNativeFile(key, filename) {
  const data = await Native.read(filename);
  if (data != null) {
    LS.set(key, data);
    touchMeta(key);
  }
  return data;
}

const nativeQueue = new Map();
function queueNative(name, data, delay) {
  if (!Native.ok) return;
  const prev = nativeQueue.get(name);
  if (prev) clearTimeout(prev.timer);
  const timer = setTimeout(() => {
    nativeQueue.delete(name);
    Native.write(name, data).then((ok) => {
      if (!ok) console.warn('[备份] 写入失败：' + name);
    });
  }, delay == null ? 800 : delay);
  nativeQueue.set(name, { data, timer });
}
async function flushNative() {
  const jobs = [...nativeQueue.entries()];
  nativeQueue.clear();
  for (const [name, item] of jobs) {
    clearTimeout(item.timer);
    await Native.write(name, item.data);
  }
}

function persistKey(key, value, fileName) {
  const ok = LS.set(key, value);
  touchMeta(key);
  if (fileName) queueNative(fileName, value);
  return ok;
}

/** 启动时：本地缺失、或原生备份明显更新时，用备份回填 */
async function restoreFromNative(entries) {
  if (!Native.ok) return [];
  const restored = [];
  for (const entry of entries) {
    try {
      const saved = Number(META.savedAt[entry.key]) || 0;
      const fileTime = await Native.mtime(entry.file);
      const hasLocal = LS.has(entry.key);
      if (!hasLocal || (saved && fileTime > saved + 3000)) {
        const data = await Native.read(entry.file);
        if (data == null) continue;
        if (hasLocal && fileTime <= saved + 3000) continue;
        LS.set(entry.key, data);
        touchMeta(entry.key);
        restored.push(entry.label);
      }
    } catch (e) { /* 忽略单个文件的异常 */ }
  }
  return restored;
}

/* =========================================================
   轻量 UI：toast / 对话框
   ========================================================= */
function toast(message, type, ms) {
  const layer = $('toastLayer');
  if (!layer) return;
  const last = layer.lastElementChild;
  if (last && last.dataset.msg === message) return;
  while (layer.firstChild) layer.removeChild(layer.firstChild);
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.dataset.msg = message;
  el.textContent = message;
  layer.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  }, ms || 2200);
}

/**
 * 通用对话框
 * @param {{title:string, html:string|Node, buttons:{label:string,value:any,kind?:string}[]}} opts
 * @returns {Promise<any>} 取消时为 null
 */
function dialog(opts) {
  return new Promise((resolve) => {
    const layer = document.createElement('div');
    layer.className = 'modal-layer';
    layer.innerHTML =
      '<div class="modal-mask" data-cancel="1"></div>' +
      '<div class="modal-card" role="dialog" aria-modal="true">' +
        '<div class="modal-head"><div class="modal-title"></div>' +
          '<button class="icon-btn" type="button" data-cancel="1" aria-label="关闭">✕</button></div>' +
        '<div class="modal-body"></div>' +
        '<div class="modal-foot"><div class="spacer"></div></div>' +
      '</div>';
    layer.querySelector('.modal-title').textContent = opts.title || '';
    const body = layer.querySelector('.modal-body');
    if (opts.html instanceof Node) body.appendChild(opts.html);
    else body.innerHTML = opts.html || '';

    const foot = layer.querySelector('.modal-foot');
    const finish = (value) => {
      layer.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const buttons = (opts.buttons || [{ label: '知道了', value: true, kind: 'primary' }]);
    buttons.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = (b.kind === 'primary' ? 'primary-btn' : b.kind === 'danger' ? 'danger-btn' : 'ghost-btn');
      btn.textContent = b.label;
      btn.addEventListener('click', () => finish(b.value));
      foot.appendChild(btn);
    });
    layer.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) finish(null);
    });
    const onKey = (e) => {
      if (e.key === 'Escape') finish(null);
      if (e.key === 'Enter') {
        const primary = foot.querySelector('.primary-btn');
        if (primary) { e.preventDefault(); primary.click(); }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(layer);
    const primary = foot.querySelector('.primary-btn');
    if (primary) primary.focus({ preventScroll: true });
  });
}

/* =========================================================
   数据层
   ========================================================= */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadCourseData() {
  let units = LS.get(COURSE_DATA_KEY, null);
  // 本机存储是词库的唯一事实来源：只有完全没有数据时才落种子，之后不再自动补词
  if (!Array.isArray(units) || !units.length) units = seedUnits().map((u) => clone(u));
  // 兼容早期结构异常的数据，避免渲染时抛错
  units = units.filter((u) => u && Array.isArray(u.groups));
  UNITS = units;
  saveCourseData();
}

function saveCourseData() {
  persistKey(COURSE_DATA_KEY, UNITS, 'course_data_backup.json');
}

function loadProgress() {
  const saved = LS.get(STORAGE_KEY, null);
  if (saved && typeof saved === 'object') progress = saved;
  else if (window.__INITIAL_PROGRESS__ && typeof window.__INITIAL_PROGRESS__ === 'object') progress = { ...window.__INITIAL_PROGRESS__ };
  else progress = {};
  invalidateWordIndex();
}

function saveProgress() {
  persistKey(STORAGE_KEY, progress, 'study_progress_backup.json');
  updateHomeStats();
}

function loadPracticeStatus() {
  const saved = LS.get(PRACTICE_KEY, null);
  if (saved && typeof saved === 'object') practiceDone = { 'today_1123': true, 'today_1124': false, ...saved };
  else if (window.__INITIAL_PRACTICE__ && typeof window.__INITIAL_PRACTICE__ === 'object') practiceDone = { ...window.__INITIAL_PRACTICE__ };
}

function savePracticeStatus() {
  persistKey(PRACTICE_KEY, practiceDone, 'practice_backup.json');
}

function defaultProgress() {
  return {
    status: 'unknown',
    stage: STAGE_FLIP,
    learnDate: null,
    reviewStage: 0,
    unknownCount: 1,
    lastReview: null
  };
}

/** 重置为新词条；不覆盖已有进度 */
function initProgressFor(wordId, dateStr) {
  if (!progress[wordId]) {
    progress[wordId] = {
      status: 'unknown',
      stage: STAGE_FLIP,
      learnDate: dateStr || getTodayStr(),
      reviewStage: 0,
      unknownCount: 1,
      lastReview: null
    };
  }
  return progress[wordId];
}

function loadCustomData() {
  let saved = LS.get(CUSTOM_WORD_KEY, null);
  if (!Array.isArray(saved)) {
    saved = window.__INITIAL_CUSTOM_WORDS__ && Array.isArray(window.__INITIAL_CUSTOM_WORDS__) && window.__INITIAL_CUSTOM_WORDS__.length
      ? window.__INITIAL_CUSTOM_WORDS__
      : null;
  }

  // 以本机存储为准（允许删除内置生词，删了不会自己长回来）
  if (Array.isArray(saved)) customWords = saved.filter((w) => w && w.word);
  else customWords = defaultCustomWords.map((w) => ({ ...w }));

  let changed = false;
  customWords.forEach((w) => {
    if (!progress[w.id]) {
      progress[w.id] = {
        status: 'unknown',
        stage: STAGE_FLIP,
        learnDate: w.addDate || getTodayStr(),
        reviewStage: 0,
        unknownCount: 1,
        lastReview: null
      };
      changed = true;
    }
  });
  if (changed) saveProgress();
  invalidateWordIndex();
}

function saveCustomData() {
  persistKey(CUSTOM_WORD_KEY, customWords, 'custom_words_backup.json');
  invalidateWordIndex();
}

function loadWordEdits() {
  const saved = LS.get(WORD_EDIT_KEY, null);
  wordEdits = saved && typeof saved === 'object' ? saved : {};
  invalidateWordIndex();
}

function saveWordEdits() {
  persistKey(WORD_EDIT_KEY, wordEdits, 'word_edits_backup.json');
  invalidateWordIndex();
}

function loadEssays() {
  const saved = LS.get(EDITED_ESSAY_KEY, null);
  if (saved && typeof saved === 'object') editedEssays = saved;
  else if (window.__INITIAL_ESSAYS__ && typeof window.__INITIAL_ESSAYS__ === 'object') editedEssays = { ...window.__INITIAL_ESSAYS__ };
  else editedEssays = {};
}

function saveEssays() {
  persistKey(EDITED_ESSAY_KEY, editedEssays, 'edited_essay_backup.json');
}

/**
 * 加载独立写译词库：
 * 1) 优先读原生私有目录备份（PakePlus 打包后更可靠）
 * 2) 其次读 localStorage
 * 3) 与默认 86 条按 id 合并（默认始终保留，只补用户新增）
 */
async function loadWritePhrases() {
  let savedList = null;
  if (Native.ok) {
    const fromFile = await Native.read('write_phrases_backup.json');
    if (Array.isArray(fromFile)) savedList = fromFile;
  }
  if (!savedList) {
    const fromLS = LS.get(WRITE_PHRASE_KEY, null);
    if (Array.isArray(fromLS)) savedList = fromLS;
  }

  // 以本机 / 原生文件为准（允许删除内置写译词），没有数据时才落种子
  writePhrases = Array.isArray(savedList)
    ? savedList.filter((w) => w && w.word)
    : defaultWritePhrases.map((w) => ({ ...w }));
  persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
  if (Native.ok) await Native.write('write_phrases_backup.json', writePhrases);
  invalidateWordIndex();
}

/* ---------------- 词库种子版本迁移（每个版本只跑一次） ---------------- */
/** 历史上与课程单词重复、需要清掉的默认生词 id */
const DROPPED_SEED_IDS = ['1027'];

function seedUnits() {
  return DEFAULT_UNITS.concat([UNIT_1201]);
}

/**
 * 只在「本机还没记录过当前种子版本」时做一次补齐：
 * 1) 老设备补上后来新增的内置单元（例如 12.1 单元）；
 * 2) 清掉与课程单词重复的历史默认生词。
 * 之后本机存储完全说了算：用户删掉的词不会再自己长回来。
 */
function migrateSeed() {
  const version = Number(META.seedVersion) || 0;
  if (version >= SEED_VERSION) return;

  let courseChanged = false;
  seedUnits().forEach((su) => {
    if (!su || !su.id) return;
    if (!UNITS.some((u) => u && String(u.id) === String(su.id))) {
      UNITS.push(clone(su));
      courseChanged = true;
    }
  });

  const before = customWords.length;
  customWords = customWords.filter((w) => !DROPPED_SEED_IDS.includes(String(w.id)));
  const customChanged = customWords.length !== before;

  if (courseChanged) saveCourseData();
  if (customChanged) saveCustomData();
  META.seedVersion = SEED_VERSION;
  touchMeta(META_KEY);
  invalidateWordIndex();
  if (customChanged) setTimeout(() => toast('已清理 1 条与课程重复的生词：outstanding', 'ok', 2600), 600);
}

/* ---------------- 迁移与修复（保留原版语义） ---------------- */
function migrateProgressStage() {
  const hasFixed = LS.raw(FIX_FLAG) !== null;
  let changed = false;
  Object.keys(progress).forEach((id) => {
    const p = progress[id];
    if (!p || typeof p !== 'object') { delete progress[id]; changed = true; return; }
    if (p.stage === undefined || p.stage === null) {
      p.stage = p.status === 'known' ? STAGE_MASTERED : STAGE_FLIP;
      changed = true;
    }
    if (!hasFixed && (p.unknownCount === 0 || p.unknownCount === undefined)) {
      p.stage = STAGE_MASTERED;
      changed = true;
    }
    const want = p.stage === STAGE_MASTERED ? 'known' : 'unknown';
    if (p.status !== want) { p.status = want; changed = true; }
    if (typeof p.unknownCount !== 'number') { p.unknownCount = 0; changed = true; }
    if (typeof p.reviewStage !== 'number') { p.reviewStage = 0; changed = true; }
  });
  try { localStorage.setItem(FIX_FLAG, '1'); } catch (e) { /* ignore */ }
  if (changed) persistKey(STORAGE_KEY, progress, 'study_progress_backup.json');
}

/**
 * 形近度：字符重合 + 公共前缀加成 − 长度差惩罚。
 * 只用于挑干扰项，不参与任何存储。
 */
function getWordSimilarity(a, b) {
  const x = String(a || '').toLowerCase();
  const y = String(b || '').toLowerCase();
  if (!x || !y) return 0;
  const setX = new Set(x.split(''));
  const setY = new Set(y.split(''));
  let inter = 0;
  setX.forEach((ch) => { if (setY.has(ch)) inter++; });
  let score = inter / Math.max(setX.size, setY.size, 1);
  let prefix = 0;
  while (prefix < Math.min(x.length, y.length) && x[prefix] === y[prefix]) prefix++;
  score += Math.min(prefix, 5) * 0.12;
  score -= Math.abs(x.length - y.length) * 0.02;
  return score;
}

/* =========================================================
   词库索引
   ========================================================= */
function invalidateWordIndex() { wordIndexCache = null; }

/**
 * 从「派生词：A 中文」里拆出派生词。
 * 与原版严格一致：只按第一个空格切分、不按逗号继续拆，保证词条总数不变。
 */
function extractDerivatives(rootWord) {
  const list = [];
  const text = String(rootWord.meaning || '').replaceAll('<br>', '\n');
  const re = /派生词：([^\n]+)/g;
  let match;
  let idx = 0;
  while ((match = re.exec(text)) !== null) {
    const derivText = match[1].trim();
    const splitIdx = derivText.indexOf(' ');
    if (splitIdx === -1) continue;
    const dWord = derivText.slice(0, splitIdx).trim();
    const dMeaning = derivText.slice(splitIdx + 1).trim();
    if (!/^[a-zA-Z][a-zA-Z' -]*$/.test(dWord)) continue;
    list.push({
      id: 'd_' + rootWord.id + '_' + idx,
      word: dWord,
      meaning: dMeaning,
      cefr: '派生词',
      isDerivative: true,
      rootWord: rootWord.word
    });
    idx++;
  }
  return list;
}

function applyEditsToWord(word) {
  const edits = wordEdits[word.id];
  if (!edits) return word;
  const next = { ...word };
  ['word', 'meaning', 'writing', 'translation'].forEach((field) => {
    if (edits[field] !== undefined && edits[field] !== null && edits[field] !== '') {
      next[field] = edits[field];
    }
  });
  return next;
}

function getWordField(word, field) {
  const edits = wordEdits[word.id];
  if (edits && edits[field]) return edits[field];
  return word[field] || '';
}

function buildWordIndex() {
  const map = new Map();
  const list = [];
  const add = (raw, meta) => {
    if (!raw || raw.id === undefined) return;
    const applied = applyEditsToWord({ ...raw, ...meta });
    map.set(String(raw.id), { raw, applied, meta });
    list.push(applied);
  };

  // 主词优先：记住所有主词，自动拆出的派生词若与某个主词同名就不再重复出现
  const mainWords = new Set();
  const markMain = (w) => { if (w && w.word) mainWords.add(String(w.word).trim().toLowerCase()); };
  UNITS.forEach((unit) => unit.groups.forEach((group) => group.words.forEach(markMain)));
  customWords.forEach(markMain);
  writePhrases.forEach(markMain);

  UNITS.forEach((unit) => {
    unit.groups.forEach((group) => {
      group.words.forEach((w) => {
        const meta = { unitId: unit.id, unitName: unit.name, groupId: group.id, groupName: group.name };
        add(w, meta);
        extractDerivatives(w).forEach((d) => {
          if (mainWords.has(String(d.word).trim().toLowerCase())) return;
          add(d, meta);
        });
      });
    });
  });
  customWords.forEach((w) => {
    add(w, { unitId: 'custom_book', unitName: '我的自定义生词本', groupId: 'custom_group', groupName: '我的自定义生词本' });
  });
  writePhrases.forEach((w) => {
    add(w, { unitId: 'write_book', unitName: '写译核心词库', groupId: 'write_group', groupName: '写译核心词库' });
  });

  wordIndexCache = { map, list };
  return wordIndexCache;
}

function wordIndex() { return wordIndexCache || buildWordIndex(); }

function getAllWords() { return wordIndex().list; }

function locateWord(id) {
  return wordIndex().map.get(String(id)) || null;
}

function findWordById(id) {
  const found = locateWord(id);
  return found ? found.applied : null;
}

/* =========================================================
   单词编辑（列表内点开即可改）
   ========================================================= */
function scheduleSaveWordEdit(wordId, field, value) {
  clearTimeout(editSaveTimer);
  editSaveTimer = setTimeout(() => saveWordEditFields(wordId, { [field]: value }), 300);
}

function saveWordEditImmediately(wordId, field, value) {
  clearTimeout(editSaveTimer);
  saveWordEditFields(wordId, { [field]: value });
}

/** @param {object} fields 只传需要修改的字段；传空字符串表示撤销该项覆盖 */
function saveWordEditFields(wordId, fields) {
  const local = wordEdits[wordId] || {};
  const raw = locateWord(wordId);
  const base = raw ? raw.raw : null;

  Object.keys(fields).forEach((field) => {
    const value = fields[field];
    const original = base ? String(base[field] == null ? '' : base[field]) : '';
    if (!value || String(value).trim() === '' || String(value) === original) delete local[field];
    else local[field] = String(value).trim();
  });

  if (Object.keys(local).length === 0) delete wordEdits[wordId];
  else wordEdits[wordId] = local;

  // 自定义生词本同步改动，避免下次合并时被默认值覆盖
  const custom = customWords.find((w) => String(w.id) === String(wordId));
  if (custom) {
    ['word', 'meaning', 'writing', 'translation'].forEach((field) => {
      if (fields[field] !== undefined) custom[field] = fields[field];
    });
    saveCustomData();
  }

  saveWordEdits();
  return true;
}

function resetWordEdits(wordId) {
  delete wordEdits[wordId];
  saveWordEdits();
}
