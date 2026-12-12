/* =========================================================
   数据维护：新增 / 去重 / 错词自动收录 / 备份导入导出
   ========================================================= */

/** 在全部词库里查找同名词（不区分大小写） */
function findWordByName(name, excludeId) {
  const target = String(name || '').trim().toLowerCase();
  if (!target) return null;
  return getAllWords().find((w) => String(w.word).toLowerCase() === target && String(w.id) !== String(excludeId)) || null;
}

function checkDuplicateWord(word, excludeId) {
  const target = String(word || '').trim();
  if (!target) return '';
  const exact = getAllWords().find((w) => String(w.word).toLowerCase() === target.toLowerCase() && String(w.id) !== String(excludeId));
  if (exact) return '「' + target + '」已存在于「' + (exact.groupName || '词库') + '」，无需重复添加。';

  if (target.length >= 3) {
    const similar = getAllWords().find((w) => {
      const a = String(w.word).toLowerCase();
      const b = target.toLowerCase();
      return a.length >= 3 && (a.startsWith(b.slice(0, 3)) || b.startsWith(a.slice(0, 3))) && a !== b;
    });
    if (similar) return '提示：词库中已有相近词「' + similar.word + '」，确认不是笔误再保存。';
  }
  return '';
}

function nextFreeId(start, end, used) {
  let id = start;
  while (id < end) {
    if (!used(id)) return id;
    id++;
  }
  return id;
}

function nextCustomId() {
  const used = new Set(Object.keys(progress).map(String));
  customWords.forEach((w) => used.add(String(w.id)));
  let max = 999;
  used.forEach((id) => {
    if (/^\d+$/.test(id)) {
      const n = Number(id);
      if (n >= 1000 && n < 3000 && n > max) max = n;
    }
  });
  return nextFreeId(max + 1, 3000, (id) => used.has(String(id)));
}

function nextWriteId() {
  const used = new Set(Object.keys(progress).map(String));
  writePhrases.forEach((w) => used.add(String(w.id)));
  let max = 2999;
  used.forEach((id) => {
    if (/^\d+$/.test(id)) {
      const n = Number(id);
      // 写译词占用 3000 以上，没有上限：之前写成 n < 4000，导致 max 永远停在 3999，
      // 于是每个新词都拿到同一个 id 4000（编辑其中一个会连带改掉全部）。
      if (n >= 3000 && n > max) max = n;
    }
  });
  return nextFreeId(max + 1, max + 1000, (id) => used.has(String(id)));
}

/**
 * 修掉历史数据里的重复 id（旧版写译词全部变成 4000 的那批）。
 * 保留第一个持有该 id 的词条，其余重新分配 id，并给它们建立各自的进度。
 * 返回修复条数，0 表示没有重复。
 */
function repairDuplicateIds() {
  const seen = new Set();
  const claim = (id) => {
    const s = String(id);
    if (seen.has(s)) return false;
    seen.add(s);
    return true;
  };
  UNITS.forEach((u) => (u.groups || []).forEach((g) => (g.words || []).forEach((w) => claim(w.id))));

  let fixed = 0;
  const nextId = (floor) => {
    let max = floor - 1;
    seen.forEach((s) => {
      if (/^\d+$/.test(s)) {
        const n = Number(s);
        if (n >= floor && n > max) max = n;
      }
    });
    return String(max + 1);
  };
  const fixList = (list, floor) => {
    list.forEach((w) => {
      if (!w || w.word == null) return;
      if (claim(w.id)) return;
      const newId = nextId(floor);
      w.id = newId;
      claim(newId);
      if (!progress[newId]) {
        progress[newId] = {
          status: 'unknown', stage: STAGE_FLIP, learnDate: w.addDate || null,
          reviewStage: 0, unknownCount: 1, lastReview: null
        };
      }
      delete wordEdits[newId];
      fixed++;
    });
  };

  fixList(customWords, 1000);
  fixList(writePhrases, 3000);
  if (!fixed) return 0;

  saveCustomData();
  persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
  if (Native.ok) Native.write('write_phrases_backup.json', writePhrases);
  saveProgress();
  saveWordEdits();
  invalidateWordIndex();
  return fixed;
}

/** localStorage 的读写都是同步的，这里保留同步写入以兼容原有调用点 */
function saveCustomWord() {
  const wordInput = $('customWordInput');
  const meaningInput = $('customMeaningInput');
  const tipBox = $('duplicateTip');
  if (!wordInput || !meaningInput) return;

  const word = wordInput.value.trim();
  const meaning = meaningInput.value.trim();
  if (!word) { toast('请输入单词', 'err'); wordInput.focus(); return; }
  if (!meaning) { toast('请输入中文释义', 'err'); meaningInput.focus(); return; }

  const tip = checkDuplicateWord(word);
  if (tipBox) {
    tipBox.textContent = tip || '';
    tipBox.style.display = tip ? 'block' : 'none';
  }
  const isDuplicate = getAllWords().some((w) => String(w.word).toLowerCase() === word.toLowerCase());
  if (isDuplicate) { toast('该单词已存在，未重复添加', 'err'); return; }

  const id = nextCustomId();
  const entry = {
    id,
    word,
    cefr: '',
    meaning,
    addDate: getTodayStr(),
    isCustom: true
  };
  customWords.push(entry);
  saveCustomData();

  progress[id] = {
    status: 'unknown',
    stage: STAGE_FLIP,
    learnDate: getTodayStr(),
    reviewStage: 0,
    unknownCount: 1,
    lastReview: null
  };
  saveProgress();

  wordInput.value = '';
  meaningInput.value = '';
  if (tipBox) tipBox.style.display = 'none';
  renderUnits();
  updateHomeStats();
  openCustomAddForm('.custom-book');
  toast('已加入「我的自定义生词本」', 'ok');
}

function saveWritePhrase() {
  const wordInput = $('writePhraseInput');
  const meaningInput = $('writeMeaningInput');
  if (!wordInput || !meaningInput) return;

  const word = wordInput.value.trim();
  const meaning = meaningInput.value.trim();
  if (!word) { toast('请输入单词或词组', 'err'); wordInput.focus(); return; }
  if (!meaning) { toast('请输入中文释义', 'err'); meaningInput.focus(); return; }

  const dup = getAllWords().find((w) => String(w.word).toLowerCase() === word.toLowerCase());
  if (dup) { toast('「' + word + '」已存在于「' + (dup.groupName || '词库') + '」', 'err'); return; }

  const entry = {
    id: nextWriteId(),
    word,
    cefr: '',
    meaning,
    addDate: getTodayStr(),
    isWritePhrase: true
  };
  writePhrases.push(entry);
  persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
  if (Native.ok) Native.write('write_phrases_backup.json', writePhrases);
  invalidateWordIndex();

  progress[entry.id] = {
    status: 'unknown',
    stage: STAGE_FLIP,
    learnDate: getTodayStr(),
    reviewStage: 0,
    unknownCount: 1,
    lastReview: null
  };
  saveProgress();

  wordInput.value = '';
  meaningInput.value = '';
  renderUnits();
  updateHomeStats();
  toast('已加入「写译核心词库」', 'ok');
}

function deleteCustomWord(id) {
  const sid = String(id);
  customWords = customWords.filter((w) => String(w.id) !== sid);
  saveCustomData();
  delete progress[sid];
  saveProgress();
  delete wordEdits[sid];
  saveWordEdits();
  renderUnits();
  updateHomeStats();
  toast('已删除该生词', 'ok');
}

function deleteWritePhrase(id) {
  const sid = String(id);
  writePhrases = writePhrases.filter((w) => String(w.id) !== sid);
  persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
  if (Native.ok) Native.write('write_phrases_backup.json', writePhrases);
  invalidateWordIndex();
  delete progress[sid];
  saveProgress();
  delete wordEdits[sid];
  saveWordEdits();
  renderUnits();
  updateHomeStats();
  toast('已删除该词条', 'ok');
}

/* ---------------- 课程词条删除 / 内置词库恢复 ---------------- */
function deleteCourseWord(id) {
  const sid = String(id);
  let removed = false;
  UNITS.forEach((unit) => {
    (unit.groups || []).forEach((group) => {
      const i = (group.words || []).findIndex((w) => String(w.id) === sid);
      if (i >= 0) { group.words.splice(i, 1); removed = true; }
    });
  });
  if (!removed) return false;
  markWordDeleted(sid);
  saveCourseData();
  delete progress[sid];
  delete wordEdits[sid];
  saveProgress();
  saveWordEdits();
  invalidateWordIndex();
  renderUnits();
  updateHomeStats();
  toast('已从本机词库删除（可用「恢复内置词库」找回）', 'ok', 2600);
  return true;
}

function countUnitWords(unit) {
  return (unit.groups || []).reduce((n, g) => n + (g.words || []).length, 0);
}

/** 把内置种子补回本机词库：只补缺，不动已有词条与进度 */
async function restoreBuiltinWordbank() {
  const ok = await dialog({
    title: '恢复内置词库',
    html: '<p class="modal-text">会把内置的课程单词、默认生词、写译词库补回本机。</p>' +
          '<p class="modal-text" style="margin-top:8px;color:#94a3b8">只补缺失的词条，你改过的内容和学习进度都不受影响。</p>',
    buttons: [{ label: '取消', value: null }, { label: '补回', value: true, kind: 'primary' }]
  });
  if (!ok) return;
  // 这是「全部补回」的操作，顺手清空删除墓碑，让之前删掉的词也能回来
  try { LS.set(DELETED_WORD_KEY, []); } catch (e) { /* ignore */ }

  let added = 0;
  seedUnits().forEach((su) => {
    let unit = UNITS.find((u) => u && String(u.id) === String(su.id));
    if (!unit) {
      UNITS.push(clone(su));
      added += countUnitWords(su);
      return;
    }
    (su.groups || []).forEach((sg) => {
      let group = (unit.groups || []).find((g) => g && (String(g.id) === String(sg.id) || g.name === sg.name));
      if (!group) {
        unit.groups.push(clone(sg));
        added += (sg.words || []).length;
        return;
      }
      const have = new Set((group.words || []).map((w) => String(w.word).toLowerCase()));
      (sg.words || []).forEach((sw) => {
        const key = String(sw.word).toLowerCase();
        if (have.has(key)) return;
        group.words.push(clone(sw));
        have.add(key);
        added++;
      });
    });
  });

  const haveCustom = new Set(customWords.map((w) => String(w.word).toLowerCase()));
  defaultCustomWords.forEach((w) => {
    const key = String(w.word).toLowerCase();
    if (haveCustom.has(key)) return;
    customWords.push(clone(w));
    haveCustom.add(key);
    added++;
  });

  const haveWrite = new Set(writePhrases.map((w) => String(w.word).toLowerCase()));
  defaultWritePhrases.forEach((w) => {
    const key = String(w.word).toLowerCase();
    if (haveWrite.has(key)) return;
    writePhrases.push(clone(w));
    haveWrite.add(key);
    added++;
  });

  saveCourseData();
  saveCustomData();
  persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
  if (Native.ok) Native.write('write_phrases_backup.json', writePhrases);
  invalidateWordIndex();
  ensureProgressForWords();
  renderUnits();
  updateHomeStats();
  toast(added ? ('已补回内置词库：' + added + ' 条') : '内置词库本来就是完整的', 'ok', 2400);
}

/** 答错时自动收词：课程内累加模糊次数，课程外自动进生词本 */
function autoAddWrongWord(word) {
  if (!word || word.id === undefined) return;
  const sid = String(word.id);
  const located = locateWord(sid);

  if (located) {
    const p = progress[sid] || initProgressFor(sid);
    p.unknownCount = (p.unknownCount || 0) + 1;
    p.status = p.stage === STAGE_MASTERED ? 'known' : 'unknown';
    saveProgress();
    return;
  }

  const exists = customWords.some((w) => String(w.word).toLowerCase() === String(word.word).toLowerCase());
  if (exists) {
    const target = customWords.find((w) => String(w.word).toLowerCase() === String(word.word).toLowerCase());
    const p = progress[target.id] || initProgressFor(target.id);
    p.unknownCount = (p.unknownCount || 0) + 1;
    saveProgress();
    return;
  }

  const id = nextCustomId();
  customWords.push({
    id,
    word: word.word,
    cefr: word.cefr || '',
    meaning: word.meaning || '',
    addDate: getTodayStr(),
    isCustom: true
  });
  saveCustomData();
  progress[id] = {
    status: 'unknown',
    stage: STAGE_FLIP,
    learnDate: getTodayStr(),
    reviewStage: 0,
    unknownCount: 1,
    lastReview: null
  };
  saveProgress();
  toast('「' + word.word + '」已自动加入生词本', 'ok');
}

/* =========================================================
   写译范文
   ========================================================= */
function saveEditedEssay(unitId) {
  const area = document.querySelector('[data-essay-area="' + unitId + '"]');
  if (!area) return;
  editedEssays[unitId] = area.innerHTML.trim();
  saveEssays();
  toast('范文学案已保存（可随时再改）', 'ok');
}

function togglePractice(unitId, checked) {
  practiceDone[unitId] = !!checked;
  savePracticeStatus();
}

/* =========================================================
   复习节奏
   ========================================================= */
function getWordIntervals(word) {
  const list = [...REVIEW_INTERVALS];
  const count = (progress[word.id] && progress[word.id].unknownCount) || 0;
  if (count >= 1 && count <= 2) { list.push(10, 14); }
  else if (count >= 3) { list.push(10, 14, 17, 19); }
  return list;
}

/** 复习计划的起算日：上次复习过就从那天算，否则从学会那天算 */
function reviewBaseDate(p) {
  if (!p) return '';
  return p.lastReview || p.learnDate || '';
}

/** 这个词今天是否到期该复习（阶段全部走完就不再到期） */
function isReviewDue(word) {
  const p = progress[word.id];
  if (!p || p.status !== 'known') return false;
  const intervals = getWordIntervals(word);
  const stage = p.reviewStage || 0;
  if (stage >= intervals.length) return false;
  return getDayDiff(reviewBaseDate(p)) >= intervals[stage];
}

function needSpelling(word) {
  // 写译词库走「汉译英」，必须有拼写关（长词组用宽松判定，见 spellCandidates）
  if (word && word.isWritePhrase) return true;
  return /^[a-zA-Z'-]+$/.test(String(word.word || '').trim());
}

/* =========================================================
   备份：导出 / 导入（合并 或 覆盖）
   ========================================================= */
function buildBackupObject() {
  return {
    backupVersion: 2,
    app: 'cet6-vocab',
    exportTime: new Date().toISOString(),
    counts: {
      words: getAllWords().length,
      custom: customWords.length,
      write: writePhrases.length
    },
    data: {
      [STORAGE_KEY]: localStorage.getItem(STORAGE_KEY),
      [PRACTICE_KEY]: localStorage.getItem(PRACTICE_KEY),
      [CUSTOM_WORD_KEY]: localStorage.getItem(CUSTOM_WORD_KEY),
      [EDITED_ESSAY_KEY]: localStorage.getItem(EDITED_ESSAY_KEY),
      [WORD_EDIT_KEY]: localStorage.getItem(WORD_EDIT_KEY),
      [COURSE_DATA_KEY]: localStorage.getItem(COURSE_DATA_KEY),
      [WRITE_PHRASE_KEY]: localStorage.getItem(WRITE_PHRASE_KEY)
    }
  };
}

async function exportBackup() {
  await flushNative();
  const backup = buildBackupObject();
  const json = JSON.stringify(backup, null, 2);
  const stamp = getTodayStr().replace(/-/g, '') + '-' + pad2(new Date().getHours()) + pad2(new Date().getMinutes());
  const fileName = '六级词汇备份-' + stamp + '.json';

  // 0) 优先让用户选保存位置（PakePlus / Tauri 对话框插件）
  try {
    const dlg = window.__TAURI__ && window.__TAURI__.dialog;
    const fs = window.__TAURI__ && window.__TAURI__.fs;
    if (dlg && dlg.save && fs && fs.writeTextFile) {
      const target = await dlg.save({ defaultPath: fileName, filters: [{ name: 'JSON 备份', extensions: ['json'] }] });
      if (target) {
        await fs.writeTextFile(target, json);
        toast('备份已导出', 'ok', 2500);
        return;
      }
    }
  } catch (e) { /* 没有对话框插件就走后面的兜底 */ }

  // 1) 打包环境：直接写进应用私有目录，最稳
  if (Native.ok) {
    const ok = await Native.write('cet6_backup_' + stamp + '.json', backup);
    await Native.write('auto_backup.json', backup);
    if (ok) { toast('备份已保存到应用数据目录', 'ok', 3000); return; }
  }

  // 2) 浏览器：下载
  try {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('备份文件已开始下载', 'ok');
    return;
  } catch (e) { /* 继续走兜底 */ }

  // 3) 兜底：弹出可复制的文本框
  await dialog({
    title: '导出备份',
    html: '<p class="modal-text">当前环境无法直接保存文件，请全选下面内容复制保存为 .json 文件。</p>' +
          '<textarea id="backupTextBox" rows="10" style="width:100%;margin-top:10px;font-size:12px;line-height:1.5;">' +
          esc(json) + '</textarea>',
    buttons: [{ label: '关闭', value: true, kind: 'primary' }]
  });
}

function mergeProgressData(localData, incoming) {
  const out = { ...(localData || {}) };
  Object.keys(incoming || {}).forEach((id) => {
    const next = incoming[id];
    const prev = out[id];
    if (!next) return;
    if (!prev) { out[id] = next; return; }
    const merged = { ...prev, ...next };
    merged.stage = Math.max(Number(prev.stage) || 0, Number(next.stage) || 0);
    merged.reviewStage = Math.max(Number(prev.reviewStage) || 0, Number(next.reviewStage) || 0);
    merged.unknownCount = Math.max(Number(prev.unknownCount) || 0, Number(next.unknownCount) || 0);
    const dates = [prev.learnDate, next.learnDate].filter(Boolean).sort();
    merged.learnDate = dates[0] || merged.learnDate;
    merged.status = merged.stage === STAGE_MASTERED ? 'known' : 'unknown';
    out[id] = merged;
  });
  return out;
}

function mergeListData(localList, incoming, keyField) {
  const out = Array.isArray(localList) ? [...localList] : [];
  const seen = new Set(out.map((w) => String(w[keyField])));
  const seenWord = new Set(out.map((w) => String(w.word).toLowerCase()));
  (Array.isArray(incoming) ? incoming : []).forEach((w) => {
    if (!w || !w.word) return;
    if (seen.has(String(w[keyField])) || seenWord.has(String(w.word).toLowerCase())) return;
    out.push(w);
    seen.add(String(w[keyField]));
    seenWord.add(String(w.word).toLowerCase());
  });
  return out;
}

function mergeEdits(localEdits, incoming) {
  const out = { ...(localEdits || {}) };
  Object.keys(incoming || {}).forEach((id) => {
    if (!out[id]) out[id] = incoming[id];
    else out[id] = { ...incoming[id], ...out[id] };
  });
  return out;
}

function parseJsonField(data, key) {
  const raw = data[key];
  if (raw == null) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  return raw;
}

async function importBackup(event) {
  const input = event && event.target ? event.target : $('importFile');
  const file = input && input.files ? input.files[0] : null;
  if (!file) return;
  input.value = '';

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (e) {
    toast('文件不是有效的 JSON 备份', 'err', 3000);
    return;
  }
  const data = parsed && parsed.data ? parsed.data : parsed;
  if (!data || typeof data !== 'object') {
    toast('备份内容为空或格式不正确', 'err', 3000);
    return;
  }

  // 增量更新包（gen_incremental.js 产物）：只更新课程 / 写译词库
  const incremental = parsed && (parsed.incremental === true || parsed.type === 'incremental');
  if (incremental) {
    const course = parseJsonField(data, COURSE_DATA_KEY);
    if (Array.isArray(course) && course.length) {
      UNITS = course.filter((u) => u && Array.isArray(u.groups));
      saveCourseData();
    }
    const phrases = parseJsonField(data, WRITE_PHRASE_KEY);
    if (Array.isArray(phrases) && phrases.length) {
      writePhrases = phrases.filter((w) => w && w.word);
      persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
      if (Native.ok) Native.write('write_phrases_backup.json', writePhrases);
    }
    invalidateWordIndex();
    flushDisabled = true;
    toast('课程数据已更新，正在刷新…', 'ok');
    setTimeout(() => location.reload(), 700);
    return;
  }

  const summary = {
    progress: Object.keys(parseJsonField(data, STORAGE_KEY) || {}).length,
    custom: (parseJsonField(data, CUSTOM_WORD_KEY) || []).length,
    write: (parseJsonField(data, WRITE_PHRASE_KEY) || []).length
  };

  const choice = await dialog({
    title: '导入备份',
    html: '<p class="modal-text">备份时间：<b>' + esc(parsed.exportTime ? String(parsed.exportTime).replace('T', ' ').slice(0, 16) : '未知') + '</b></p>' +
          '<ul class="modal-list">' +
            '<li>学习进度：' + summary.progress + ' 个词条</li>' +
            '<li>自定义生词：' + summary.custom + ' 个</li>' +
            '<li>写译词库：' + summary.write + ' 个</li>' +
          '</ul>' +
          '<p class="modal-text" style="margin-top:10px">' +
            '<b>合并</b>：保留本机较新进度，只补入缺失词条；<br>' +
            '<b>覆盖</b>：完全使用备份内容，本机当前数据会被替换。' +
          '</p>' +
          '<p class="modal-text" style="margin-top:10px;color:#94a3b8">导入前会自动把当前数据另存一份。</p>',
    buttons: [
      { label: '取消', value: null },
      { label: '合并导入', value: 'merge' },
      { label: '覆盖导入', value: 'overwrite', kind: 'danger' }
    ]
  });
  if (!choice) return;

  // 先自动备份当前状态
  const safety = buildBackupObject();
  if (Native.ok) await Native.write('pre_import_backup.json', safety);

  const apply = (key, value, fileName) => {
    if (value === null || value === undefined) return;
    LS.set(key, value);
    touchMeta(key);
    if (fileName) queueNative(fileName, value);
  };

  if (choice === 'overwrite') {
    Object.keys(data).forEach((key) => {
      if (data[key] != null) {
        LS.set(key, typeof data[key] === 'string' ? JSON.parse(data[key]) : data[key]);
        touchMeta(key);
      }
    });
    await flushNative();
    flushDisabled = true;
    toast('已覆盖导入，正在刷新…', 'ok');
    setTimeout(() => location.reload(), 600);
    return;
  }

  // 合并导入：内存与 localStorage 一起更新，原地重绘（不 reload，避免旧内存把新数据覆盖回去）
  const localProgress = LS.get(STORAGE_KEY, {}) || {};
  const incomingProgress = parseJsonField(data, STORAGE_KEY) || {};
  progress = mergeProgressData(localProgress, incomingProgress);
  saveProgress();

  const localCustom = LS.get(CUSTOM_WORD_KEY, []) || [];
  const mergedCustom = mergeListData(localCustom, parseJsonField(data, CUSTOM_WORD_KEY) || [], 'id');
  apply(CUSTOM_WORD_KEY, mergedCustom, 'custom_words_backup.json');
  if (Array.isArray(mergedCustom) && mergedCustom.length) customWords = mergedCustom;

  const localWrite = LS.get(WRITE_PHRASE_KEY, []) || [];
  const mergedWrite = mergeListData(localWrite, parseJsonField(data, WRITE_PHRASE_KEY) || [], 'id');
  apply(WRITE_PHRASE_KEY, mergedWrite, 'write_phrases_backup.json');
  if (Array.isArray(mergedWrite) && mergedWrite.length) writePhrases = mergedWrite;

  wordEdits = mergeEdits(LS.get(WORD_EDIT_KEY, {}) || {}, parseJsonField(data, WORD_EDIT_KEY) || {});
  saveWordEdits();

  const localEssays = LS.get(EDITED_ESSAY_KEY, {}) || {};
  editedEssays = { ...(parseJsonField(data, EDITED_ESSAY_KEY) || {}), ...localEssays };
  saveEssays();

  const localPractice = LS.get(PRACTICE_KEY, {}) || {};
  practiceDone = { ...(parseJsonField(data, PRACTICE_KEY) || {}), ...localPractice };
  savePracticeStatus();

  const incomingCourse = parseJsonField(data, COURSE_DATA_KEY);
  if (Array.isArray(incomingCourse) && incomingCourse.length) {
    const localCourse = LS.get(COURSE_DATA_KEY, []) || [];
    const mergedCourse = mergeListData(localCourse, incomingCourse, 'id');
    if (Array.isArray(mergedCourse) && mergedCourse.length) {
      UNITS = mergedCourse.filter((u) => u && Array.isArray(u.groups));
      saveCourseData();
    }
  }

  invalidateWordIndex();
  // 备份里可能带着历史重复 id（旧版写译词全 4000 那批），合并后顺手修一次
  repairDuplicateIds();
  ensureProgressForWords();
  await flushNative();
  if (typeof renderUnits === 'function') renderUnits();
  if (typeof updateHomeStats === 'function') updateHomeStats();
  const added = Math.max(0, (customWords.length || 0) - (localCustom.length || 0));
  toast('合并完成' + (added ? '：新增 ' + added + ' 个生词' : ''), 'ok', 2600);
}
