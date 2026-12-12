/* =========================================================
   云同步（WebDAV） + 词库热更新
   ---------------------------------------------------------
   · 传输层优先用 Tauri 原生 HTTP（不受浏览器跨域限制），
     没有 Tauri 时退回 fetch（服务端需允许跨域）。
   · 云端备份沿用「导出备份」的 JSON 结构，恢复时复用导入面板（合并 / 覆盖）。
   · 词库更新只做「增量补齐」：远端更旧的词不会删掉本机内容，
     本机删过的词（墓碑表）也不会被远端加回来。
   ========================================================= */

const SYNC_KEY = 'cet6_sync_v1';
const DELETED_WORD_KEY = 'cet6_deleted_word_ids_v1';

let syncCfg = null;

function defaultSyncCfg() {
  return {
    davUrl: '',
    davUser: '',
    davPass: '',
    davFile: 'cet6-backup.json',
    davAuto: true,
    bankUrl: ''
  };
}

function loadSyncCfg() {
  const saved = LS.get(SYNC_KEY, null);
  syncCfg = Object.assign(defaultSyncCfg(), saved && typeof saved === 'object' ? saved : {});
  return syncCfg;
}

function saveSyncCfg() {
  LS.set(SYNC_KEY, syncCfg || defaultSyncCfg());
}

/* ---------------- 删除墓碑：热更新时防止「删掉的词又回来」 ---------------- */

function deletedWordIdSet() {
  const raw = LS.get(DELETED_WORD_KEY, []);
  const list = Array.isArray(raw) ? raw : [];
  return new Set(list.map(function (id) { return String(id); }));
}

function isWordDeleted(id) {
  if (id === undefined || id === null) return false;
  return deletedWordIdSet().has(String(id));
}

function markWordDeleted(id) {
  if (id === undefined || id === null) return;
  const set = deletedWordIdSet();
  set.add(String(id));
  try { LS.set(DELETED_WORD_KEY, Array.from(set)); } catch (e) { /* 空间不足就放弃 */ }
}

function unmarkWordDeleted(id) {
  const set = deletedWordIdSet();
  set.delete(String(id));
  try { LS.set(DELETED_WORD_KEY, Array.from(set)); } catch (e) { /* ignore */ }
}

/* ---------------- 传输层 ---------------- */

function tauriHttpFetch() {
  try {
    if (window.__TAURI__ && window.__TAURI__.http && typeof window.__TAURI__.http.fetch === 'function') {
      return window.__TAURI__.http.fetch.bind(window.__TAURI__.http);
    }
  } catch (e) { /* ignore */ }
  return null;
}

function b64utf8(str) {
  try {
    return btoa(unescape(encodeURIComponent(String(str))));
  } catch (e) {
    try { return btoa(String(str)); } catch (e2) { return ''; }
  }
}

async function netRequest(method, url, body, headers) {
  const t = tauriHttpFetch();
  const opts = { method: method, headers: headers || {} };
  if (body !== null && body !== undefined) opts.body = body;
  if (t) {
    const res = await t(url, opts);
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    return { status: res.status, text: text };
  }
  const res = await fetch(url, opts);
  return { status: res.status, text: await res.text() };
}

function netErrorText(e) {
  const msg = String((e && e.message) || e || '');
  if (/Failed to fetch|NetworkError|Load failed|network error|ECONN/i.test(msg)) {
    return '连不上：检查地址和网络；如果是被跨域拦截，需要 Tauri 原生 HTTP 或给服务端加 CORS';
  }
  return msg || '请求失败';
}

/* ---------------- WebDAV ---------------- */

function davBaseUrl() {
  const u = String(syncCfg && syncCfg.davUrl || '').trim();
  if (!u) return '';
  return /\/$/.test(u) ? u : u + '/';
}

function davTargetUrl() {
  const file = String((syncCfg && syncCfg.davFile) || 'cet6-backup.json').replace(/^\/+/, '') || 'cet6-backup.json';
  return davBaseUrl() + encodeURIComponent(file);
}

function davHeaders(extra) {
  const h = Object.assign({}, extra || {});
  if (syncCfg && syncCfg.davUser) {
    h['Authorization'] = 'Basic ' + b64utf8(syncCfg.davUser + ':' + (syncCfg.davPass || ''));
  }
  return h;
}

async function davTest() {
  if (!davBaseUrl()) throw new Error('请先填写 WebDAV 地址');
  const body = '<?xml version="1.0" encoding="utf-8"?>' +
    '<D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>';
  const r = await netRequest('PROPFIND', davBaseUrl(), body, davHeaders({
    Depth: '0',
    'Content-Type': 'application/xml; charset=utf-8'
  }));
  if (r.status === 401) throw new Error('账号或密码不正确（坚果云请用「应用密码」）');
  if (r.status === 403) throw new Error('没有权限访问这个目录');
  if (r.status === 404) throw new Error('目录不存在，检查地址是否以 /dav/ 结尾');
  if (r.status === 405) throw new Error('服务器不支持 WebDAV 的 PROPFIND');
  if (r.status >= 400) throw new Error('服务器返回 HTTP ' + r.status);
  return true;
}

function setDavBusy(busy) {
  ['btnDavTest', 'btnDavPull', 'btnDavPush'].forEach(function (id) {
    const el = $(id);
    if (el) el.disabled = !!busy;
  });
}

async function davUpload() {
  setDavBusy(true);
  try {
    await davTest();
    await flushNative();
    const backup = buildBackupObject();
    backup.syncAt = new Date().toISOString();
    const text = JSON.stringify(backup);
    const r = await netRequest('PUT', davTargetUrl(), text, davHeaders({
      'Content-Type': 'application/json; charset=utf-8'
    }));
    if (r.status === 401 || r.status === 403) throw new Error('账号没有写入权限');
    if (r.status >= 400 && r.status !== 204) throw new Error('上传失败：HTTP ' + r.status);
    toast('已上传到云端 · ' + fmtDateTime(Date.now()), 'ok', 2600);
    return true;
  } catch (e) {
    toast(netErrorText(e), 'err', 4000);
    return false;
  } finally {
    setDavBusy(false);
  }
}

async function davRestore() {
  closeSettings();
  setDavBusy(true);
  try {
    const r = await netRequest('GET', davTargetUrl(), null, davHeaders({}));
    if (r.status === 404) throw new Error('云端还没有备份，先点「上传到云端」');
    if (r.status === 401) throw new Error('账号或密码不正确');
    if (r.status >= 400) throw new Error('读取失败：HTTP ' + r.status);
    let parsed = null;
    try { parsed = JSON.parse(r.text); } catch (e) { throw new Error('云端文件不是有效的 JSON'); }
    const when = parsed && parsed.exportTime ? String(parsed.exportTime).replace('T', ' ').slice(0, 16) : '未知时间';
    const counts = (parsed && parsed.counts) || {};
    const ok = await dialog({
      title: '从云端恢复',
      html: '<p class="modal-text">云端备份时间：<b>' + esc(when) + '</b></p>' +
        '<ul class="modal-list">' +
          '<li>词条：' + Number(counts.words || 0) + '</li>' +
          '<li>自定义生词：' + Number(counts.custom || 0) + '</li>' +
          '<li>写译词库：' + Number(counts.write || 0) + '</li>' +
        '</ul>' +
        '<p class="modal-text" style="margin-top:10px">下一步会打开导入面板，可选「合并」（推荐）或「覆盖」。</p>',
      buttons: [{ label: '取消', value: false }, { label: '继续', value: true, kind: 'primary' }]
    });
    if (!ok) return false;
    const file = new File([r.text], 'cloud-backup.json', { type: 'application/json' });
    await importBackup({ target: { files: [file], value: '' } });
    return true;
  } catch (e) {
    toast(netErrorText(e), 'err', 4000);
    return false;
  } finally {
    setDavBusy(false);
  }
}

function fmtDateTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function showSyncTip(remoteTime) {
  const tip = $('syncTip');
  if (!tip) return;
  const text = $('syncTipText');
  if (text) text.textContent = '☁️ 云端有更新的进度（' + String(remoteTime).replace('T', ' ').slice(5, 16) + '），点这里取回';
  tip.hidden = false;
}

function hideSyncTip() {
  const tip = $('syncTip');
  if (tip) tip.hidden = true;
}

async function davAutoCheck() {
  if (!syncCfg || !syncCfg.davAuto || !davBaseUrl()) return;
  try {
    const r = await netRequest('GET', davTargetUrl(), null, davHeaders({}));
    if (r.status !== 200) return;
    const parsed = JSON.parse(r.text);
    const remote = Date.parse(parsed && parsed.exportTime ? parsed.exportTime : '');
    if (!remote) return;
    const meta = LS.get(META_KEY, {}) || {};
    const stamps = Object.keys(meta.savedAt || {}).map(function (k) { return Number(meta.savedAt[k]) || 0; });
    const local = stamps.length ? Math.max.apply(null, stamps) : 0;
    if (remote - local > 60000) showSyncTip(parsed.exportTime);
  } catch (e) { /* 静默失败，不打扰学习 */ }
}

/* ---------------- 词库热更新 ---------------- */

async function bankCheck(silent) {
  const url = String(syncCfg && syncCfg.bankUrl || '').trim();
  if (!url) {
    if (!silent) toast('先填词库 JSON 地址', 'err');
    return false;
  }
  try {
    const sep = url.indexOf('?') >= 0 ? '&' : '?';
    const r = await netRequest('GET', url + sep + '_t=' + Date.now(), null, { 'Cache-Control': 'no-cache' });
    if (r.status === 404) throw new Error('地址 404，检查文件名和路径');
    if (r.status >= 400) throw new Error('拉取失败：HTTP ' + r.status);
    let data = null;
    try { data = JSON.parse(r.text); } catch (e) { throw new Error('不是有效的 JSON'); }
    return applyWordbank(data, silent);
  } catch (e) {
    if (!silent) toast(netErrorText(e), 'err', 4000);
    return false;
  }
}

function applyWordbank(data, silent) {
  if (!data || !Array.isArray(data.units) || !data.units.length) {
    if (!silent) toast('词库格式不对（缺少 units）', 'err');
    return false;
  }
  const meta = LS.get(META_KEY, {}) || {};
  const curVer = Number(meta.contentVersion) || 1;
  const ver = Number(data.version) || 0;
  if (ver && ver <= curVer) {
    if (!silent) toast('词库已是最新（v' + curVer + '）', 'ok', 2200);
    return false;
  }

  const tombs = deletedWordIdSet();
  const units = data.units
    .filter(function (u) { return u && Array.isArray(u.groups) && u.groups.length; })
    .map(function (u) {
      return Object.assign({}, u, {
        groups: u.groups.filter(function (g) { return g && Array.isArray(g.words); }).map(function (g) {
          return Object.assign({}, g, {
            words: g.words.filter(function (w) { return w && w.word && !tombs.has(String(w.id)); })
          });
        })
      });
    });
  if (!units.length) {
    if (!silent) toast('词库里没有有效单元', 'err');
    return false;
  }

  UNITS = units;
  saveCourseData();

  if (Array.isArray(data.customWords)) {
    const add = data.customWords.filter(function (w) { return w && w.word && !tombs.has(String(w.id)); });
    customWords = mergeListData(customWords, add, 'id');
    saveCustomData();
  }
  if (Array.isArray(data.writePhrases)) {
    const add = data.writePhrases.filter(function (w) { return w && w.word && !tombs.has(String(w.id)); });
    writePhrases = mergeListData(writePhrases, add, 'id');
    persistKey(WRITE_PHRASE_KEY, writePhrases, 'write_phrases_backup.json');
    if (Native.ok) Native.write('write_phrases_backup.json', writePhrases);
  }

  const nextMeta = LS.get(META_KEY, {}) || {};
  nextMeta.contentVersion = ver || curVer;
  nextMeta.savedAt = Date.now();
  LS.set(META_KEY, nextMeta);

  invalidateWordIndex();
  ensureProgressForWords();
  renderUnits();
  updateHomeStats();
  const el = $('bankVer');
  if (el) el.textContent = '当前 v' + (ver || curVer);
  toast('词库已更新到 v' + (ver || curVer) + '，共 ' + getAllWords().length + ' 条', 'ok', 3000);
  return true;
}

async function bankAutoCheck() {
  if (!syncCfg || !syncCfg.bankUrl) return;
  try { await bankCheck(true); } catch (e) { /* ignore */ }
}

/* ---------------- 设置面板 ---------------- */

function openSettings() {
  loadSyncCfg();
  const set = function (id, value) { const el = $(id); if (el) el.value = value; };
  set('setDavUrl', syncCfg.davUrl);
  set('setDavUser', syncCfg.davUser);
  set('setDavPass', syncCfg.davPass);
  set('setDavFile', syncCfg.davFile);
  set('setBankUrl', syncCfg.bankUrl);
  const auto = $('setDavAuto');
  if (auto) auto.value = syncCfg.davAuto ? '1' : '0';
  const ver = Number((LS.get(META_KEY, {}) || {}).contentVersion) || 1;
  const verEl = $('bankVer');
  if (verEl) verEl.textContent = '当前 v' + ver;
  const env = $('syncEnv');
  if (env) {
    env.textContent = tauriHttpFetch()
      ? '传输：Tauri 原生 HTTP（不受跨域限制）'
      : '传输：浏览器 fetch（服务端需允许跨域）';
  }
  const modal = $('settingsModal');
  if (modal) modal.hidden = false;
}

function closeSettings() {
  const modal = $('settingsModal');
  if (modal) modal.hidden = true;
}

function initSync() {
  loadSyncCfg();

  const bindInput = function (id, key, numeric) {
    const el = $(id);
    if (!el) return;
    el.addEventListener('change', function () {
      syncCfg[key] = numeric ? Number(el.value) : el.value.trim();
      saveSyncCfg();
    });
  };
  bindInput('setDavUrl', 'davUrl');
  bindInput('setDavUser', 'davUser');
  bindInput('setDavPass', 'davPass');
  bindInput('setDavFile', 'davFile');
  bindInput('setBankUrl', 'bankUrl');

  const auto = $('setDavAuto');
  if (auto) {
    auto.addEventListener('change', function () {
      syncCfg.davAuto = auto.value === '1';
      saveSyncCfg();
    });
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-set-close]')) { closeSettings(); return; }
    if (e.target.closest('#btnDavTest')) {
      setDavBusy(true);
      davTest()
        .then(function () { toast('连接成功', 'ok', 2200); })
        .catch(function (err) { toast(netErrorText(err), 'err', 4200); })
        .then(function () { setDavBusy(false); });
      return;
    }
    if (e.target.closest('#btnDavPush')) { davUpload(); return; }
    if (e.target.closest('#btnDavPull')) { davRestore(); return; }
    if (e.target.closest('#btnBankCheck')) { bankCheck(false); return; }
    if (e.target.closest('#syncTipRestore')) { davRestore(); return; }
    if (e.target.closest('#syncTipClose')) { hideSyncTip(); return; }
  });

  setTimeout(function () {
    davAutoCheck();
    bankAutoCheck();
  }, 2600);
}
