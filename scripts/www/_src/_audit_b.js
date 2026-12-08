/* 审计 B：生词本 / 写译词库 / 范文 / 备份导入 / 删词恢复 / 持久化 / 复盘模式 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8877;

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(p));
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: !!pass, detail: detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail)) });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : '  >> ' + JSON.stringify(detail)));
}

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.filter((t) => t.type === 'page').pop();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const pageErrors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      pageErrors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
  });
  await new Promise((r) => ws.addEventListener('open', r));
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  await send('Page.enable');

  async function ev(body) {
    const r = await send('Runtime.evaluate', {
      expression: `(async function(){(function(){document.querySelectorAll('.modal-layer').forEach(function(n){ if(n.id==='wordEditor'){ n.hidden=true; n.classList.remove('open'); } else { n.remove(); } });})();try{${body}}catch(e){return JSON.stringify({__err:String((e&&e.stack)||e)})}})()`,
      returnByValue: true,
      awaitPromise: true
    });
    const v = r.result && r.result.result ? r.result.result.value : undefined;
    if (typeof v === 'string' && v.indexOf('"__err"') >= 0) return { __err: JSON.parse(v).__err };
    return v;
  }

  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?v=' + Date.now() });
  await sleep(1500);
  await ev(`
    progress = {}; customWords = []; writePhrases = []; wordEdits = {}; editedEssays = {}; practiceDone = {};
    UNITS = []; localStorage.clear(); location.href = 'http://127.0.0.1:${PORT}/index.html?fresh=' + Date.now();
  `);
  await sleep(1800);

  /* ---------- B1 基线 ---------- */
  {
    const r = await ev(`
      return {
        units: UNITS.length,
        all: getAllWords().length,
        custom: customWords.length,
        write: writePhrases.length,
        known: Object.keys(progress).filter(function(k){ return progress[k].status === 'known'; }).length
      };`);
    check('B1 baseline counts', r && r.all === 387 && r.custom === 54 && r.write === 86 && r.known === 0, r);
  }

  /* ---------- B2 生词本：新增 ---------- */
  {
    const r = await ev(`
      var before = customWords.length;
      openCustomAddForm('.custom-book');
      await new Promise(function(res){ setTimeout(res, 80); });
      var opened = !!document.querySelector('.custom-add-block.open');
      document.getElementById('customWordInput').value = 'auditword';
      document.getElementById('customMeaningInput').value = '审计测试词';
      saveCustomWord();
      await new Promise(function(res){ setTimeout(res, 120); });
      var hits = getAllWords().filter(function(w){ return w.word === 'auditword'; });
      var w = hits[0];
      return {
        before: before, after: customWords.length, opened: opened,
        hits: hits.length, id: w && w.id, hasProgress: !!(w && progress[w.id]),
        inDom: document.body.textContent.indexOf('auditword') >= 0,
        inputCleared: !document.getElementById('customWordInput').value,
        formClosed: !document.querySelector('.custom-add-block.open')
      };`);
    check('B2 add custom word', r && r.after === r.before + 1 && r.hits === 1 && r.hasProgress && r.inDom && r.inputCleared, r);
    globalThis.customId = r && r.id;
  }

  /* ---------- B3 生词本：重名拦截 ---------- */
  {
    const r = await ev(`
      var before = customWords.length;
      document.getElementById('customWordInput').value = 'AuditWord';
      document.getElementById('customMeaningInput').value = '重名测试';
      saveCustomWord();
      await new Promise(function(res){ setTimeout(res, 100); });
      return { before: before, after: customWords.length, toast: (document.querySelector('.toast')||{}).textContent || '' };`);
    check('B3 duplicate rejected', r && r.after === r.before, r);
  }

  /* ---------- B4 生词本：空单词拦截 ---------- */
  {
    const r = await ev(`
      var before = customWords.length;
      document.getElementById('customWordInput').value = '   ';
      document.getElementById('customMeaningInput').value = '空词测试';
      saveCustomWord();
      await new Promise(function(res){ setTimeout(res, 100); });
      return { before: before, after: customWords.length, toast: (document.querySelector('.toast')||{}).textContent || '' };`);
    check('B4 empty word rejected', r && r.after === r.before, r);
  }

  /* ---------- B5 生词本：编辑释义 ---------- */
  {
    const r = await ev(`
      var wid = String(${JSON.stringify(globalThis.customId)});
      openWordEditor(wid);
      await new Promise(function(res){ setTimeout(res, 80); });
      document.getElementById('weMeaning').value = '审计修改后的释义';
      document.getElementById('weSave').click();
      await new Promise(function(res){ setTimeout(res, 150); });
      var w = findWordById(wid);
      return {
        field: getWordField(w, 'meaning'),
        stored: (wordEdits[wid]||{}).meaning,
        inDom: document.body.textContent.indexOf('审计修改后的释义') >= 0
      };`);
    check('B5 edit custom meaning persists', r && r.field === '审计修改后的释义' && r.stored === '审计修改后的释义' && r.inDom, r);
  }

  /* ---------- B6 写译词库：新增 ---------- */
  {
    const r = await ev(`
      var before = writePhrases.length;
      document.getElementById('writePhraseInput').value = 'audit phrase';
      document.getElementById('writeMeaningInput').value = '审计短语';
      saveWritePhrase();
      await new Promise(function(res){ setTimeout(res, 120); });
      var hits = writePhrases.filter(function(w){ return w.word === 'audit phrase'; });
      return {
        before: before, after: writePhrases.length, hits: hits.length,
        id: hits[0] && hits[0].id, idOk: !!(hits[0] && Number(hits[0].id) >= 3000),
        inDom: document.body.textContent.indexOf('audit phrase') >= 0
      };`);
    check('B6 add write phrase', r && r.after === r.before + 1 && r.hits === 1 && r.idOk && r.inDom, r);
    globalThis.writeId = r && r.id;
  }

  /* ---------- B7 写译词库：删除（含确认弹窗） ---------- */
  {
    const r = await ev(`
      var before = writePhrases.length;
      deleteWritePhrase(String(${JSON.stringify(globalThis.writeId)}));
      await new Promise(function(res){ setTimeout(res, 120); });
      var dlg = document.querySelector('.modal-layer .primary-btn');
      var hadDialog = !!dlg;
      if (dlg) dlg.click();
      await new Promise(function(res){ setTimeout(res, 200); });
      return { before: before, after: writePhrases.length, hadDialog: hadDialog,
               stillThere: writePhrases.some(function(w){ return String(w.id) === String(${JSON.stringify(globalThis.writeId)}); }) };`);
    check('B7 delete write phrase', r && r.after === r.before - 1 && !r.stillThere, r);
  }

  /* ---------- B8 生词本：删除 ---------- */
  {
    const r = await ev(`
      var wid = String(${JSON.stringify(globalThis.customId)});
      var before = customWords.length;
      deleteCustomWord(wid);
      await new Promise(function(res){ setTimeout(res, 120); });
      var dlg = document.querySelector('.modal-layer .primary-btn');
      if (dlg) dlg.click();
      await new Promise(function(res){ setTimeout(res, 200); });
      return { before: before, after: customWords.length,
               gone: !findWordById(wid), progGone: !progress[wid],
               inDom: document.body.textContent.indexOf('审计修改后的释义') >= 0 };`);
    check('B8 delete custom word', r && r.after === r.before - 1 && r.gone && r.progGone && !r.inDom, r);
  }

  /* ---------- B9 范文编辑 + 已完成勾选 ---------- */
  {
    const r = await ev(`
      var area = document.querySelector('[data-essay-area]');
      var key = area.getAttribute('data-essay-area');
      area.innerHTML = '审计范文文本ABC';
      area.dispatchEvent(new Event('input', {bubbles:true}));
      saveEditedEssay(key);
      renderUnits();
      await new Promise(function(res){ setTimeout(res, 150); });
      var area2 = document.querySelector('[data-essay-area="' + key + '"]');
      var essayOk = !!area2 && area2.innerHTML.indexOf('审计范文文本ABC') >= 0;

      var areaEl = document.querySelector('[data-essay-area="' + key + '"]');
      var block = areaEl ? areaEl.closest('.unit-block') : null;
      var unit = { id: key };
      if (block) { var t = block.querySelector('.unit-title'); unit.id = (t && t.textContent) || key; }
      var cb = block ? block.querySelector('.practice-check input') : null;
      var hasCb = !!cb;
      var unitKey = key;
      if (cb) { cb.checked = true; cb.dispatchEvent(new Event('change', {bubbles:true})); }
      await new Promise(function(res){ setTimeout(res, 150); });
      var cb2 = block ? block.querySelector('.practice-check input') : null;
      return { key: key, essayOk: essayOk, hasCb: hasCb, practiceSaved: !!(cb2 && cb2.checked), stored: practiceDone[unitKey] };
    `);
    check('B9 essay + practice persist', r && r.essayOk && r.practiceSaved && r.stored === true, r);
    globalThis.practiceKey = r && r.key;
  }

  /* ---------- B10 备份：导出 key 集合 ---------- */
  {
    const r = await ev(`
      var keys = Object.keys(localStorage).sort();
      return { count: keys.length, keys: keys, hasFn: typeof exportBackup === 'function', hasImport: typeof importBackup === 'function' };`);
    check('B10 backup local keys = 9', r && r.count === 9 && r.hasFn && r.hasImport, r);
  }

  /* ---------- B11 合并导入：新增生词 + 进度 ---------- */
  {
    const r = await ev(`
      var beforeCustom = customWords.length;
      var beforeKnown = Object.keys(progress).filter(function(k){ return progress[k].status === 'known'; }).length;
      var payload = { app: 'cet6-review', version: 2, exportedAt: new Date().toISOString(), data: {} };
      payload.data[CUSTOM_WORD_KEY] = JSON.stringify([{ id: 9001, word: 'importedword', meaning: '导入测试词', addDate: '2026-12-01', cefr: '自定义' }]);
      payload.data[STORAGE_KEY] = JSON.stringify({ '9001': { status: 'known', stage: 3, reviewStage: 0, correctCount: 1, wrongCount: 0, unknownCount: 0, learnDate: '2026-12-01', lastReview: '' } });
      payload.data[WORD_EDIT_KEY] = JSON.stringify({ '9001': { meaning: '导入并改过的释义' } });
      var file = new File([JSON.stringify(payload)], 'backup.json', { type: 'application/json' });
      importBackup({ target: { files: [file], value: '' } });
      var mergeBtn = null, btns = [], labels = [];
      for (var poll = 0; poll < 25; poll++) {
        await new Promise(function(res){ setTimeout(res, 100); });
        btns = Array.prototype.slice.call(document.querySelectorAll('.modal-layer button'));
        labels = btns.map(function(b){ return b.textContent; });
        mergeBtn = btns.filter(function(b){ return b.textContent.indexOf('合并') >= 0; })[0];
        if (mergeBtn) break;
      }
      if (!mergeBtn) return { labels: labels, error: 'no merge button' };
      mergeBtn.click();
      await new Promise(function(res){ setTimeout(res, 500); });
      var w = getAllWords().filter(function(x){ return x.word === 'importedword'; });
      var afterKnown = Object.keys(progress).filter(function(k){ return progress[k].status == 'known'; }).length;
      return {
        labels: labels, beforeCustom: beforeCustom, afterCustom: customWords.length,
        hits: w.length, meaning: w[0] && w[0].meaning, knownDelta: afterKnown - beforeKnown,
        inDom: document.body.textContent.indexOf('importedword') >= 0
      };`);
    check('B11 merge import (custom + progress + edits)', r && r.hits === 1 && r.meaning === '导入并改过的释义' && r.afterCustom === r.beforeCustom + 1 && r.knownDelta === 1 && r.inDom, r);
  }

  /* ---------- B12 删除课程词 + 恢复内置词库 ---------- */
  {
    const r = await ev(`
      var victim = getAllWords().filter(function(w){ return !w.isDerivative && !w.isCustom && !w.isWrite && /^[0-9]+$/.test(String(w.id)); })[0];
      var vid = String(victim.id), vword = victim.word;
      var __origDialog = dialog;
      dialog = async function(){ return true; };
      deleteCourseWord(vid);
      await new Promise(function(res){ setTimeout(res, 250); });
      var gone = !findWordById(vid);
      var pend = restoreBuiltinWordbank();
      var hadPromise = !!pend && typeof pend.then === 'function';
      await pend;
      await new Promise(function(res){ setTimeout(res, 300); });
      dialog = __origDialog;
      var back = getAllWords().filter(function(w){ return String(w.id) === vid && w.word === vword; }).length;
      return { vid: vid, vword: vword, gone: gone, hadDlg: hadPromise, back: back, all: getAllWords().length };`);
    check('B12 delete course word then restore', r && r.gone && r.hadDlg && r.back === 1 && r.all === 388, r);
  }

  /* ---------- B13 空复盘范围提示 ---------- */
  {
    const r = await ev(`
      startTodayReview();
      await new Promise(function(res){ setTimeout(res, 120); });
      var t1 = (document.querySelector('.toast')||{}).textContent || '';
      var home1 = !!document.querySelector('#homeView') && getComputedStyle(document.querySelector('#homeView')).display !== 'none';
      startWeekReview();
      await new Promise(function(res){ setTimeout(res, 120); });
      var t2 = (document.querySelector('.toast')||{}).textContent || '';
      return { t1: t1, home1: home1, t2: t2, view: !!document.querySelector('#studyView.active') };`);
    check('B13 empty review range toasts', r && r.t1.indexOf('暂时没有') >= 0 && r.home1 && r.t2.indexOf('暂时没有') >= 0, r);
  }

  /* ---------- B14 已掌握补验证 ---------- */
  {
    const r = await ev(`
      var ids = Object.keys(progress);
      var wid = null;
      for (var i = 0; i < ids.length; i++) { if (progress[ids[i]].status === 'known') { wid = ids[i]; break; } }
      if (!wid) { wid = ids[0]; }
      progress[wid].status = 'known';
      progress[wid].stage = STAGE_MASTERED;
      saveProgress();
      var __origDialog2 = dialog;
      dialog = async function(){ return true; };
      var pend2 = startMasteredRecheck();
      var hadDlg = !!pend2 && typeof pend2.then === 'function';
      await pend2;
      await new Promise(function(res){ setTimeout(res, 400); });
      dialog = __origDialog2;
      return { wid: wid, hadDlg: hadDlg, len: currentStudyList.length, view: !!document.querySelector('#studyView.active'), mode: currentStudyMode };`);
    check('B14 mastered recheck starts', r && r.hadDlg && r.len > 0 && r.view, r);
  }

  /* ---------- B15 刷新后持久化 ---------- */
  {
    const pKey = globalThis.practiceKey || 'today_1123';
    const before = await ev(`
      return { custom: customWords.length, write: writePhrases.length,
               essay: (function(){ var a = document.querySelector('[data-essay-area]'); return a ? a.innerHTML : ''; })(),
               practice: !!practiceDone[${JSON.stringify(pKey)}], known: Object.keys(progress).filter(function(k){ return progress[k].status === 'known'; }).length };`);
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?v=' + Date.now() });
    await sleep(900);
    for (let i = 0; i < 30; i++) {
      const ready = await ev(`return typeof getAllWords === 'function' && typeof customWords !== 'undefined' && !!document.querySelector('#homeView');`);
      if (ready === true) break;
      await sleep(150);
    }
    const after = await ev(`
      var a = document.querySelector('[data-essay-area]');
      return { custom: customWords.length, write: writePhrases.length,
               essay: a ? a.innerHTML : '', practice: !!practiceDone[${JSON.stringify(pKey)}],
               known: Object.keys(progress).filter(function(k){ return progress[k].status === 'known'; }).length,
               imported: getAllWords().some(function(w){ return w.word === 'importedword'; }) };`);
    check('B15 reload persistence',
      after && before && after.custom === before.custom && after.write === before.write &&
      String(after.essay).indexOf('审计范文文本ABC') >= 0 && after.practice === true && after.imported &&
      after.known === before.known && after.known >= 1,
      { before, after });
  }

  /* ---------- B16 语音容错 ---------- */
  {
    const r = await ev(`
      var ok = true, msg = '';
      try { speak('hello'); } catch (e) { ok = false; msg = String(e); }
      var btn = document.querySelector('.mini-audio'); if (btn) btn.click();
      await new Promise(function(res){ setTimeout(res, 120); });
      var ed = document.getElementById('wordEditor');
      var editorOpen = !!ed && !ed.hidden && getComputedStyle(ed).display !== 'none';
      var btns = document.querySelectorAll('.mini-audio').length;
      var hi = document.querySelectorAll('.highlight-word').length;
      return { ok: ok, msg: msg, hasSynth: typeof window.speechSynthesis !== 'undefined', audioBtns: btns, highlights: hi, editorOpen: editorOpen };`);
    check('B16 speak + audio buttons', r && r.ok && r.audioBtns > 0 && r.highlights > 0 && r.editorOpen === false, r);
  }

  /* ---------- B17 随机模式与完成页 ---------- */
  {
    const r = await ev(`
      startRandomModeByRange('unknown');
      await new Promise(function(res){ setTimeout(res, 150); });
      var n = currentStudyList.length;
      var view = !!document.querySelector('#studyView.active');
      var title = (document.querySelector('#studyTitle')||{}).textContent || '';
      backHome();
      await new Promise(function(res){ setTimeout(res, 100); });
      return { n: n, view: view, title: title, home: getComputedStyle(document.querySelector('#homeView')).display !== 'none' };`);
    check('B17 random unknown mode + back home', r && r.view && r.home && r.n > 0 && r.title.indexOf('随机自测') >= 0, r);
  }

  /* ---------- B18 滑动手势 ---------- */
  {
    const r = await ev(`
      startGroupStudy(UNITS[0], UNITS[0].groups[0]);
      await new Promise(function(res){ setTimeout(res, 200); });
      var before = currentIndex;
      var area = document.getElementById('cardArea') || document.querySelector('.flip-card');
      function touch(type, x, y) {
        var t = new Touch({ identifier: 1, target: area, clientX: x, clientY: y });
        area.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
      }
      touch('touchstart', 300, 400);
      touch('touchmove', 180, 402);
      touch('touchend', 170, 402);
      await new Promise(function(res){ setTimeout(res, 300); });
      return { before: before, after: currentIndex, len: currentStudyList.length };`);
    check('B18 swipe left goes next', r && r.after === r.before + 1, r);
  }

  const failed = results.filter((x) => !x.pass);
  console.log('\n' + JSON.stringify({ total: results.length, passed: results.length - failed.length, failed: failed.map((f) => f.name), pageErrors }, null, 2));
  ws.close();
  server.close();
  await sleep(100);
  process.exit(0);
})();
