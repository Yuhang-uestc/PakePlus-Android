/* =========================================================
   事件绑定 / 启动
   ========================================================= */

function handleAction(el, e) {
  const act = el.dataset.act;
  switch (act) {
    case 'answer':
      handleChoiceAnswer(el);
      return;
    case 'choice-continue':
      continueAfterChoice();
      return;
    case 'flip':
      if (isTypingTarget(e.target) || (e.target.closest && e.target.closest('[data-field]'))) return;
      if (Date.now() < tapGuardUntil) return;
      flipCurrent();
      return;
    case 'toggle-unit': {
      const block = el.closest('.unit-block');
      if (block) block.classList.toggle('open');
      return;
    }
    case 'toggle-group': {
      const card = el.closest('.group-card');
      if (!card) return;
      const open = card.classList.toggle('open');
      el.textContent = open ? '收起单词 ▴' : '展开单词 ▾';
      return;
    }
    case 'toggle-add': {
      const box = el.closest('.custom-add-block');
      const block = el.closest('.unit-block');
      if (block) block.classList.add('open');
      if (box) {
        const willOpen = !box.classList.contains('open');
        box.classList.toggle('open');
        if (willOpen) {
          const input = box.querySelector('input[type="text"], textarea');
          if (input) setTimeout(() => input.focus({ preventScroll: true }), 80);
        }
      }
      return;
    }
    case 'start-group':
      startGroupByIndex(Number(el.dataset.ui), Number(el.dataset.gi));
      return;
    case 'start-custom':
      startCustomBookStudy();
      return;
    case 'start-write':
      startWriteBookStudy();
      return;
    case 'open-settings':
      openSettings();
      return;
    case 'save-custom':
      saveCustomWord();
      return;
    case 'save-write':
      saveWritePhrase();
      return;
    case 'submit-spell':
      handleSpellingSubmit(false);
      return;
    case 'hint-spell': {
      showSpellHint();
      return;
    }
    default:
      return;
  }
}

function onClick(e) {
  if (e.target.closest('[data-close]')) { closeWordEditor(); return; }
  if (e.target.closest('#weSave')) { submitWordEditor(); return; }
  if (e.target.closest('#weReset')) { resetWordEditorFields(); return; }
  if (e.target.closest('#weDelete')) { deleteEditingWord(); return; }
  if (e.target.closest('#btnExport')) { exportBackup(); return; }
  if (e.target.closest('#btnImport')) { const f = $('importFile'); if (f) f.click(); return; }
  const audioBtn = e.target.closest('.mini-audio');
  if (audioBtn) { e.stopPropagation(); speak(audioBtn.dataset.word); return; }

  const hiWord = e.target.closest('.highlight-word');
  if (hiWord) { speak(hiWord.textContent); return; }

  if (e.target.closest('#btnRestoreSeed')) { restoreBuiltinWordbank(); return; }

  const tab = e.target.closest('.mode-tab');
  if (tab && tab.dataset.mode) { switchModeTab(tab.dataset.mode); return; }

  const rangeBtn = e.target.closest('[data-range]');
  if (rangeBtn) { startRandomModeByRange(rangeBtn.dataset.range); return; }

  const actEl = e.target.closest('[data-act]');
  if (actEl) { handleAction(actEl, e); return; }

  const row = e.target.closest('[data-word-id]');
  if (row) { openWordEditor(row.dataset.wordId); }
}

function bindEvents() {
  document.addEventListener('click', onClick);

  const file = $('importFile');
  if (file) {
    file.addEventListener('change', (event) => { importBackup(event); });
  }

  const editor = $('wordEditor');
  if (editor) {
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitWordEditor(); }
      if (e.key === 'Escape') { e.preventDefault(); closeWordEditor(); }
    });
  }

  // 卡片内的就地编辑（翻面后改释义 / 例句 / 翻译 / 单词）
  const area = $('cardArea');
  if (area) {
    area.addEventListener('input', (e) => {
      const field = e.target.closest('[data-field]');
      if (!field || !field.dataset.wid) return;
      scheduleSaveWordEdit(field.dataset.wid, field.dataset.field, field.textContent.trim());
    });
    area.addEventListener('focusout', (e) => {
      const field = e.target.closest('[data-field]');
      if (!field || !field.dataset.wid) return;
      saveWordEditImmediately(field.dataset.wid, field.dataset.field, field.textContent.trim());
    });
  }

  window.addEventListener('pagehide', () => { flushNative(); saveAllSilently(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { flushNative(); saveAllSilently(); }
  });
}

/** 静默兜底：仅当数据确实变化过才会写盘，避免无谓 IO */
function saveAllSilently() {
  if (flushDisabled) return;
  try {
    if (Object.keys(progress).length) persistKey(STORAGE_KEY, progress, 'study_progress_backup.json');
    if (customWords.length) persistKey(CUSTOM_WORD_KEY, customWords, 'custom_words_backup.json');
    if (writePhrases.length) persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
    if (Object.keys(wordEdits).length) persistKey(WORD_EDIT_KEY, wordEdits, 'word_edits_backup.json');
    if (Object.keys(editedEssays).length) persistKey(EDITED_ESSAY_KEY, editedEssays, 'edited_essay_backup.json');
    persistKey(PRACTICE_KEY, practiceDone, 'practice_backup.json');
  } catch (e) { /* 退出阶段忽略异常 */ }
}

/** 动态数据层：仅补缺失，不覆盖本地已有数据 */
function seedFromInitial() {
  let changed = false;
  if (window.__INITIAL_PROGRESS__ && typeof window.__INITIAL_PROGRESS__ === 'object') {
    Object.keys(window.__INITIAL_PROGRESS__).forEach((id) => {
      if (!progress[id]) { progress[id] = Object.assign(defaultProgress(), window.__INITIAL_PROGRESS__[id]); changed = true; }
    });
  }
  if (Array.isArray(window.__INITIAL_CUSTOM_WORDS__) && window.__INITIAL_CUSTOM_WORDS__.length) {
    const ids = new Set(customWords.map((w) => String(w.id)));
    window.__INITIAL_CUSTOM_WORDS__.forEach((w) => {
      if (w && w.word && !ids.has(String(w.id))) { customWords.push(w); ids.add(String(w.id)); changed = true; }
    });
    if (changed) saveCustomData();
  }
  if (window.__INITIAL_PRACTICE__ && typeof window.__INITIAL_PRACTICE__ === 'object') {
    Object.keys(window.__INITIAL_PRACTICE__).forEach((id) => {
      if (practiceDone[id] === undefined) { practiceDone[id] = window.__INITIAL_PRACTICE__[id]; changed = true; }
    });
  }
  if (window.__INITIAL_ESSAYS__ && typeof window.__INITIAL_ESSAYS__ === 'object') {
    Object.keys(window.__INITIAL_ESSAYS__).forEach((id) => {
      if (!editedEssays[id]) { editedEssays[id] = window.__INITIAL_ESSAYS__[id]; changed = true; }
    });
  }
  if (changed) {
    invalidateWordIndex();
    saveProgress();
  }
}

async function boot() {
  loadMeta();

  const restored = await restoreFromNative([
    { key: STORAGE_KEY, file: 'study_progress_backup.json', label: '学习进度' },
    { key: CUSTOM_WORD_KEY, file: 'custom_words_backup.json', label: '自定义生词本' },
    { key: WORD_EDIT_KEY, file: 'word_edits_backup.json', label: '单词修改' },
    { key: EDITED_ESSAY_KEY, file: 'edited_essay_backup.json', label: '范文修改' },
    { key: PRACTICE_KEY, file: 'practice_backup.json', label: '写译勾选' },
    { key: COURSE_DATA_KEY, file: 'course_data_backup.json', label: '课程数据' }
  ]);

  loadCourseData();
  loadProgress();
  loadPracticeStatus();
  loadCustomData();
  loadWordEdits();
  loadEssays();
  await loadWritePhrases();
  const fixedIds = repairDuplicateIds();
  migrateSeed();
  migrateProgressStage();
  seedFromInitial();

  bindEvents();
  bindKeyboard();
  bindSwipe();
  initSync();

  renderUnits();
  updateHomeStats();

  if (restored.length) {
    setTimeout(() => toast('已从本机备份恢复：' + restored.join('、'), 'ok', 3200), 400);
  }
  if (fixedIds > 0) {
    setTimeout(() => toast('已修复 ' + fixedIds + ' 条重复 ID 的词条', 'ok', 2800), 700);
  }
  document.documentElement.classList.add('ready');
}

document.addEventListener('DOMContentLoaded', boot);
