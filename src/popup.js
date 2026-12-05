const $ = id => document.getElementById(id);
let ppIsPlaying = false;

const ICON_PLAY = '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="display:block;margin-left:1px"><path d="M4.5 3.2v9.6a.4.4 0 0 0 .62.34l7.2-4.8a.4.4 0 0 0 0-.68l-7.2-4.8a.4.4 0 0 0-.62.34z"/></svg>';
const ICON_PAUSE = '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style="display:block"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>';

const PRIMARY_HOST = 'https://reaction-ember.com';
const DISCOVERY_URLS = [
  'https://raw.githubusercontent.com/llcce44/reaction-ember/main/endpoints.json',
  'https://cdn.jsdelivr.net/gh/llcce44/reaction-ember@main/endpoints.json',
];
let PLATFORM_URL = PRIMARY_HOST;
let _discovered = null;
let _discoveryTried = 0;

try {
  chrome.storage.local.get(['rs_apiHost', 'rs_endpoints'], (r) => {
    if (r && r.rs_apiHost) PLATFORM_URL = r.rs_apiHost;
    if (r && Array.isArray(r.rs_endpoints)) _discovered = r.rs_endpoints;
  });
} catch (e) {}

async function discoverHosts() {
  if (Date.now() - _discoveryTried < 10 * 60 * 1000) return _discovered || [];
  _discoveryTried = Date.now();
  for (const src of DISCOVERY_URLS) {
    try {
      const resp = await fetch(src, { cache: 'no-cache' });
      if (!resp.ok) continue;
      const cfg = await resp.json();
      const hosts = Array.isArray(cfg && cfg.api) ? cfg.api.filter(h => /^https:\/\//.test(h)) : [];
      if (hosts.length) {
        _discovered = hosts;
        try { chrome.storage.local.set({ rs_endpoints: hosts }); } catch (e) {}
        return hosts;
      }
    } catch (e) {  }
  }
  return _discovered || [];
}

async function apiFetch(path, opts) {
  opts = opts || {};
  const h = new Headers(opts.headers || {});
  h.set('X-RE-Client', 'ext');
  opts = { ...opts, headers: h };
  const tryHosts = async (hosts) => {
    for (const host of hosts) {
      try {
        const resp = await fetch(host + path, opts);
        if (resp.status >= 500) {
          const ct = resp.headers.get('Content-Type') || '';
          if (!ct.includes('json')) continue;
        }
        if (host !== PLATFORM_URL) {
          PLATFORM_URL = host;
          try { chrome.storage.local.set({ rs_apiHost: host }); } catch (e) {}
        }
        return resp;
      } catch (e) {  }
    }
    return null;
  };
  const known = [PLATFORM_URL, ...(_discovered || []).filter(h => h !== PLATFORM_URL)];
  let resp = await tryHosts(known);
  if (resp) return resp;
  const fresh = (await discoverHosts()).filter(h => !known.includes(h));
  if (fresh.length) {
    resp = await tryHosts(fresh);
    if (resp) return resp;
  }
  throw new Error('all_hosts_failed');
}

let curMode = 'idle';
let popupTabId = null;
let dragging = false;
let totalDur = 0;

(function initTheme(){
  const ORDER = ['system', 'light', 'dark'];
  const LABEL = { system: '跟随系统 / Auto', light: '日间 / Light', dark: '夜间 / Dark' };
  const SUN = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3.1"/><path d="M8 1.4v1.5M8 13.1v1.5M1.4 8h1.5M13.1 8h1.5M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M12.7 3.3l-1.1 1.1M4.4 11.6l-1.1 1.1"/></svg>';
  const MOON = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M13.2 9.8A5.6 5.6 0 0 1 6.2 2.8a5.7 5.7 0 1 0 7 7z"/></svg>';
  const AUTO = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.6"/><path d="M8 2.4a5.6 5.6 0 0 1 0 11.2z" fill="currentColor" stroke="none"/></svg>';
  const ICON = { system: AUTO, light: SUN, dark: MOON };
  let mode = 'system';
  const apply = (m) => {
    const root = document.documentElement;
    if (m === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', m);
    root.style.colorScheme = m === 'system' ? 'light dark' : m;
  };
  const paint = () => {
    apply(mode);
    const btn = document.getElementById('themeBtn');
    if (btn) { btn.innerHTML = ICON[mode]; btn.title = LABEL[mode] + '(点击切换)'; }
  };
  try { chrome.storage.local.get('re-theme', (r) => { if (r && r['re-theme']) mode = r['re-theme']; paint(); }); } catch (e) { paint(); }
  document.addEventListener('DOMContentLoaded', () => {
    paint();
    const btn = document.getElementById('themeBtn');
    if (btn) btn.onclick = () => {
      mode = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
      try { chrome.storage.local.set({ 're-theme': mode }); } catch (e) {}
      paint();
    };
  });
  try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (mode === 'system') apply('system'); }); } catch (e) {}
})();

(function initDiagCollapse(){
  let collapsed = false;
  function paint(){
    const body = document.getElementById('diagBody');
    const chev = document.getElementById('diagChevron');
    const brief = document.getElementById('diagBrief');
    if (!body) return;
    if (collapsed){
      body.style.maxHeight = '0'; body.style.opacity = '0';
      if (chev) chev.style.transform = 'rotate(-90deg)';
      if (brief){ const ev = document.getElementById('evcount'); brief.textContent = ev ? (ev.textContent + ' ev') : ''; }
    } else {
      body.style.maxHeight = '200px'; body.style.opacity = '1';
      if (chev) chev.style.transform = 'rotate(0deg)';
      if (brief) brief.textContent = '';
    }
  }
  try { chrome.storage.local.get('ui_diagCollapsed', (r) => { collapsed = !!(r && r.ui_diagCollapsed); paint(); }); } catch(e){ paint(); }
  document.addEventListener('DOMContentLoaded', () => {
    paint();
    const head = document.getElementById('diagHead');
    if (head) head.onclick = () => {
      collapsed = !collapsed;
      try { chrome.storage.local.set({ ui_diagCollapsed: collapsed }); } catch(e){}
      paint();
    };
  });
  window.__refreshDiagBrief = () => { if (collapsed) paint(); };
})();


const fmt = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h
    ? h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0')
    : m + ':' + String(sec).padStart(2, '0');
};

const PLAT_LABELS = { bilibili:'哔哩哔哩', youtube:'YouTube', mgtv:'芒果TV', qq:'腾讯视频', iq:'爱奇艺国际', iqiyi:'爱奇艺', wetv:'WeTV' };
const PLAT_I18N_KEY = { bilibili:'plat_bilibili', youtube:'plat_youtube', qq:'plat_qq', mgtv:'plat_mgtv', iq:'plat_iq', iqiyi:'plat_iqiyi', wetv:'plat_wetv' };
const PLAT_ICONS = {
  bilibili:'<path d="M4.5 2.5 6 4M11.5 2.5 10 4" /><rect x="2" y="4" width="12" height="8.5" rx="2"/><circle cx="6" cy="8.2" r="0.6" fill="currentColor" stroke="none"/><circle cx="10" cy="8.2" r="0.6" fill="currentColor" stroke="none"/>',
  youtube:'<rect x="1.8" y="4" width="12.4" height="8" rx="2.4"/><path d="M6.6 6.4 10 8 6.6 9.6z" fill="currentColor" stroke="none"/>',
  mgtv:'<circle cx="8" cy="8" r="6"/><path d="M5.5 8.5V6l2.5 3 2.5-3v2.5" />',
  qq:'<circle cx="8" cy="8" r="6"/><path d="M6 6.5s.7-1 2-1 2 1 2 1M6 10c1.2.8 2.8.8 4 0"/>',
  iq:'<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M6.5 6.5l3 1.5-3 1.5z" fill="currentColor" stroke="none"/>',
  iqiyi:'<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M6.5 6.5l3 1.5-3 1.5z" fill="currentColor" stroke="none"/>',
  wetv:'<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M5 6.2l1.4 3.6L8 6.8l1.6 3L11 6.2" fill="none"/>',
};
function updateCurTabCard(st){
  const card = document.getElementById('curTabCard');
  if (!card) return;
  const iconBox = document.getElementById('ctPlatIcon');
  const title = document.getElementById('ctTitle');
  const sub = document.getElementById('ctSub');
  const dot = document.getElementById('ctDot');
  const lang = (window.i18n && window.i18n.getLang) ? window.i18n.getLang() : 'zh';
  if (st && st.platform) {
    const platName = PLAT_I18N_KEY[st.platform]
      ? t(PLAT_I18N_KEY[st.platform])
      : (lang === 'en' ? st.platform : (PLAT_LABELS[st.platform] || st.platform));
    if (iconBox) {
      const inner = PLAT_ICONS[st.platform] || '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/>';
      iconBox.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
      iconBox.style.background = 'var(--acc-tint)'; iconBox.style.color = 'var(--acc-text)';
    }
    if (title) title.textContent = platName;
    if (sub) sub.textContent = (st.videoId || '') + (st.duration ? ' · ' + fmt(st.duration) : '');
    if (dot) { dot.style.background = 'var(--ok, #5aa889)'; dot.title = t('ct_ready'); }
    card.style.borderColor = 'var(--acc)';
  } else {
    if (iconBox) {
      iconBox.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M5 6.5l6 3M11 6.5l-6 3" stroke-opacity="0.5"/></svg>';
      iconBox.style.background = 'var(--field)'; iconBox.style.color = 'var(--muted)';
    }
    if (title) title.textContent = t('ct_noVideo');
    if (sub) sub.textContent = t('ct_noVideoSub');
    if (dot) { dot.style.background = 'var(--muted)'; dot.title = ''; }
    card.style.borderColor = 'var(--line)';
  }
}

const WAVE_BARS = 48;
let waveData = new Array(WAVE_BARS).fill(0);
let waveDrawRAF = null;
function cssVar(name){ try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#e8743b'; } catch(e){ return '#e8743b'; } }
function pushWaveLevel(level){
  const w = document.getElementById('waveWrap');
  if (w && w.style.display === 'none') w.style.display = 'block';
  waveData.push(Math.max(0, Math.min(1, level || 0)));
  if (waveData.length > WAVE_BARS) waveData.shift();
  if (!waveDrawRAF) drawWave();
}
function drawWave(){
  const cv = document.getElementById('waveCanvas');
  if (!cv) { waveDrawRAF = null; return; }
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  const acc = cssVar('--acc') || '#e8743b';
  const tint = cssVar('--line') || '#332c27';
  const n = waveData.length;
  const gap = 2;
  const bw = (W - gap * (n - 1)) / n;
  const mid = H / 2;
  for (let i = 0; i < n; i++) {
    const lv = waveData[i];
    const h = Math.max(2, lv * (H - 4));
    const x = i * (bw + gap);
    ctx.fillStyle = (i > n - 8) ? acc : tint;
    ctx.globalAlpha = 0.4 + 0.6 * (i / n);
    const r = Math.min(bw / 2, 2);
    roundRect(ctx, x, mid - h / 2, bw, h, r);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  waveDrawRAF = requestAnimationFrame(drawWave);
}
function roundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function showWave(on){
  const w = document.getElementById('waveWrap');
  if (w) w.style.display = on ? 'block' : 'none';
  if (!on) {
    waveData = new Array(WAVE_BARS).fill(0);
    if (waveDrawRAF) { cancelAnimationFrame(waveDrawRAF); waveDrawRAF = null; }
  }
}

const AD = (() => {
  const SEGS = 24;
  const S = { perm: 'granted', ins: [], outs: [], hasLabels: false, prefs: {}, current: null, mode: 'idle', ready: false };
  let port = null, rms = 0, lastLevelAt = 0, meterTimer = null, openMenuEl = null, heardTimer = null, alertKind = null;

  const toDb = r => (r > 0 ? Math.max(-60, 20 * Math.log10(r)) : -60);
  const lit = r => Math.round(((toDb(r) + 60) / 60) * SEGS);
  const fmtDb = r => { const d = Math.round(toDb(r)); return (d < 0 ? '−' + (-d) : String(d)) + ' dB'; };
  const ico = (id, cls) => `<svg class="ico ${cls || 'ico-13'}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const escA = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isRec = m => (m === 'recording' || m === 'paused');
  function note(txt) { const w = $('warn'); if (w) w.innerHTML = `<span style="color:var(--warn)">${escA(txt)}</span>`; }

  function cleanLabel(l) { return String(l || '').replace(/^(Default|默认|Communications|通信)\s*[-–—:]\s*/i, '').trim(); }
  function describe(d, kind) {
    const l = String(d.label || '').toLowerCase();
    const isIn = kind === 'in';
    let icon = isIn ? 'i-mic' : 'i-speaker', sub = '', warn = false;
    if (/blackhole|soundflower|loopback|vb-audio|virtual|cable/.test(l)) { icon = 'i-wave'; sub = t('ad_virtual'); warn = true; }
    else if (/airpods|bluetooth|buds|蓝牙|headset|wh-|wf-/.test(l)) { icon = 'i-headphones'; sub = isIn ? t('ad_btMic') : t('ad_bt'); }
    else if (/hdmi|displayport|display|monitor|ultrafine/.test(l)) { icon = 'i-monitor'; sub = t('ad_display'); }
    else if (/usb/.test(l)) sub = 'USB';
    else if (/built-in|internal|macbook|imac|mac mini|mac studio|内建|内置/.test(l)) sub = t('ad_builtin');
    const parts = []; if (d.isDefault) parts.push(t('ad_sysDefault')); if (sub) parts.push(sub);
    return { icon, sub: parts.join(' · '), warn };
  }
  function fold(list) {
    const def = list.find(d => d.id === 'default');
    const out = [];
    for (const d of list) {
      if (d.id === 'default') continue;
      out.push(Object.assign({}, d, { label: cleanLabel(d.label), isDefault: !!(def && def.group && def.group === d.group) }));
    }
    if (def && !out.some(d => d.isDefault)) out.unshift({ id: 'default', group: def.group || '', label: cleanLabel(def.label), isDefault: true });
    out.sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
    return out;
  }
  function selectedMic() {
    const ins = S.ins, cur = S.current;
    if (cur && cur.live) {
      const hit = ins.find(d => d.id === cur.id) || (cur.group && ins.find(d => d.group === cur.group)) || ins.find(d => d.label && d.label === cleanLabel(cur.label));
      if (hit) return hit;
    }
    if (S.prefs.micId) { const p = ins.find(d => d.id === S.prefs.micId); if (p) return p; }
    return ins.find(d => d.isDefault) || ins[0] || null;
  }

  function closeMenu() {
    if (!openMenuEl) return;
    openMenuEl.hidden = true;
    if (openMenuEl._btn) openMenuEl._btn.setAttribute('aria-expanded', 'false');
    openMenuEl = null;
  }
  function toggleMenu(btn, menu, render) {
    if (!btn || !menu || btn.disabled) return;
    if (openMenuEl === menu) { closeMenu(); return; }
    closeMenu();
    render(menu);
    menu.hidden = false; menu._btn = btn; btn.setAttribute('aria-expanded', 'true'); openMenuEl = menu;
  }
  document.addEventListener('pointerdown', e => {
    if (openMenuEl && !openMenuEl.contains(e.target) && !(openMenuEl._btn && openMenuEl._btn.contains(e.target))) closeMenu();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  function optionHtml(d, kind, selected, withMini) {
    const ds = describe(d, kind);
    return `<div class="re-option" role="option" tabindex="0" data-id="${escA(d.id)}" aria-selected="${selected ? 'true' : 'false'}">` +
      `<span class="check">${ico('i-check')}</span><span class="kind">${ico(ds.icon)}</span>` +
      `<span class="txt"><span class="name">${escA(d.label || t('rec_micDefault'))}</span>${ds.sub ? `<span class="sub${ds.warn ? ' warn' : ''}">${escA(ds.sub)}</span>` : ''}</span>` +
      (withMini && selected ? '<span class="end"><span class="re-mini" id="micMini"><i></i><i></i><i></i><i></i><i></i></span></span>' : '') + '</div>';
  }
  function bindOptions(menu, onPick) {
    menu.querySelectorAll('.re-option').forEach(o => {
      o.onclick = () => onPick(o.dataset.id);
      o.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(o.dataset.id); } };
    });
  }
  function renderMicMenu(menu) {
    const sel = selectedMic();
    let h = `<div class="re-menu-head">${escA(t('rec_micMenuHead'))}</div>`;
    for (const d of S.ins) h += optionHtml(d, 'in', !!(sel && d.id === sel.id), true);
    h += `<div class="re-menu-foot">${ico('i-sync', 'ico')}<span>${escA(t('rec_micMenuFoot'))}</span></div>`;
    menu.innerHTML = h;
    bindOptions(menu, pickMic);
    paintMeter();
  }
  function renderMicBtn() {
    const sel = selectedMic();
    const ds = sel ? describe(sel, 'in') : { icon: 'i-mic' };
    const cantSwitch = !!(S.current && S.current.switchable === false);
    for (const id of ['micSelBtn', 'micSelBtnC']) {
      const b = $(id); if (!b) continue;
      b.querySelector('.lead use').setAttribute('href', '#' + ds.icon);
      b.querySelector('.name').textContent = sel ? (sel.label || t('rec_micDefault')) : t('rec_micDefault');
      b.disabled = cantSwitch && isRec(S.mode);
      b.title = b.disabled ? t('msg_micNoSwitchRec') : '';
    }
    const c = $('micCount'); if (c) c.textContent = S.ins.length ? t('rec_micInputs', { n: S.ins.length }) : '';
    const miss = $('micMissing');
    if (miss) {
      const gone = !!(S.prefs.micId && S.ins.length && !S.ins.some(d => d.id === S.prefs.micId));
      miss.style.display = gone ? 'flex' : 'none';
      if (gone) miss.textContent = t('rec_micMissing', { label: S.prefs.micLabel || t('rec_micDefault') });
    }
    const smp = $('micSample');
    if (smp) smp.textContent = (S.current && S.current.sampleRate) ? `${Math.round(S.current.sampleRate / 1000)} kHz · ${t(S.current.channels > 1 ? 'ad_stereo' : 'ad_mono')}` : '';
  }
  async function pickMic(id) {
    closeMenu();
    const r = await send('setMic', { id });
    if (r && r.ok) {
      S.prefs.micId = (id === 'default') ? '' : id;
      const d = S.ins.find(x => x.id === id); S.prefs.micLabel = d ? d.label : '';
      S.current = r.current || null;
      if (alertKind === 'silent') hideAlert();
      if (!r.current && !isRec(S.mode)) reconnectPort();
    } else if (r && r.reason === 'noGraph') note(t('msg_micNoSwitchRec'));
    else if (r) note(t('msg_micSwitchFail', { msg: r.reason || '' }));
    renderMicBtn();
  }

  function buildMeter() { const m = $('micMeter'); if (m && !m.children.length) m.innerHTML = '<i></i>'.repeat(SEGS); }
  function paintMeter() {
    if (lastLevelAt && performance.now() - lastLevelAt > 400) rms = 0;
    const m = $('micMeter');
    if (m) {
      const n = lit(rms), segs = m.children;
      for (let i = 0; i < segs.length; i++) {
        const on = i < n;
        segs[i].className = on ? 'on' : '';
        segs[i].style.opacity = on ? String((0.55 + 0.45 * (i / (SEGS - 1))).toFixed(2)) : '';
      }
      const db = $('micDb'); if (db) db.textContent = fmtDb(rms);
    }
    const mini = document.getElementById('micMini');
    if (mini) {
      const pct = Math.max(0.15, Math.min(1, (toDb(rms) + 60) / 60));
      const sh = [0.5, 0.85, 0.65, 1, 0.45], bars = mini.children;
      for (let i = 0; i < bars.length; i++) bars[i].style.height = Math.round(100 * pct * sh[i]) + '%';
    }
  }
  function level(r) {
    rms = Math.max(0, +r || 0); lastLevelAt = performance.now();
    if (!meterTimer) meterTimer = setInterval(paintMeter, 66);
  }
  async function connectPort() {
    if (port || !S.ready || S.perm !== 'granted' || isRec(S.mode)) return;
    try {
      const tab = await activeTab(); if (!tab) return;
      const p = chrome.tabs.connect(tab.id, { name: 're-mic' });
      port = p;
      p.onMessage.addListener(m => { if (m && m.type === 'micLevel') level(m.rms); });
      p.onDisconnect.addListener(() => { if (port === p) port = null; });
    } catch (e) { port = null; }
  }
  function disconnectPort() { if (port) { try { port.disconnect(); } catch (e) {} port = null; } rms = 0; paintMeter(); }
  function reconnectPort() { disconnectPort(); connectPort(); }

  function check(msg) {
    const row = $('micCheck'); if (!row) return;
    if (msg.heard) {
      row.style.display = 'flex';
      $('micCheckTxt').innerHTML = `<span class="ok">${ico('i-check')}${escA(t('rec_checkHeard'))}</span>`;
      $('micCheckCount').textContent = '';
      $('micCheckBar').style.width = '100%';
      clearTimeout(heardTimer); heardTimer = setTimeout(() => { row.style.display = 'none'; }, 1500);
      return;
    }
    const p = Math.max(0, Math.min(1, +msg.p || 0));
    if (p >= 1) { row.style.display = 'none'; return; }
    clearTimeout(heardTimer);
    row.style.display = 'flex';
    $('micCheckTxt').textContent = t('rec_checkTitle');
    $('micCheckCount').textContent = t('rec_checkCount', { n: Math.min(3, Math.floor(p * 3 + 1e-6)) });
    $('micCheckBar').style.width = Math.round(p * 100) + '%';
  }

  function showAlert(kind, label) {
    alertKind = kind;
    const a = $('micAlert'); if (!a) return;
    const name = label || (S.current && S.current.label) || (selectedMic() || {}).label || t('rec_micDefault');
    const un = kind === 'unplugged';
    $('micAlertTitle').textContent = t(un ? 'alert_unplugTitle' : 'alert_silentTitle');
    $('micAlertBody').textContent = t(un ? 'alert_unplugBody' : 'alert_silentBody', { label: name });
    $('micAlertCauses').style.display = un ? 'none' : 'flex';
    $('micCause1').textContent = t('alert_cause1'); $('micCause2').textContent = t('alert_cause2'); $('micCause3').textContent = t('alert_cause3');
    $('micAlertSwitchTxt').textContent = t('alert_switch');
    $('micAlertGo').textContent = t(un ? 'alert_resume' : 'alert_continue');
    a.style.display = 'flex';
    const row = $('micCheck'); if (row) row.style.display = 'none';
  }
  function hideAlert() { alertKind = null; const a = $('micAlert'); if (a) a.style.display = 'none'; }
  $('micAlertClose').onclick = () => hideAlert();
  $('micAlertGo').onclick = () => { const k = alertKind; hideAlert(); if (k === 'unplugged') send('resumeRecording'); };
  $('micAlertSwitch').onclick = () => {
    const rec = isRec(S.mode);
    const btn = $(rec ? 'micSelBtnC' : 'micSelBtn'), menu = $(rec ? 'micMenuC' : 'micMenu');
    toggleMenu(btn, menu, renderMicMenu);
    try { btn.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  };

  function renderPerm() {
    const card = $('micPermCard'), pick = $('micPick'); if (!card || !pick) return;
    const rec = isRec(S.mode);
    const need = S.ready && S.perm !== 'granted';
    card.style.display = (need && !rec) ? 'flex' : 'none';
    pick.style.display = (!need && !rec) ? 'flex' : 'none';
    if (!need) return;
    const denied = S.perm === 'denied';
    $('micPermTitle').textContent = t(denied ? 'perm_deniedTitle' : 'perm_title');
    $('micPermBody').textContent = t(denied ? 'perm_deniedBody' : 'perm_body');
    $('micPermBtnTxt').textContent = t('perm_btn');
    const steps = $('micPermSteps'), btn = $('micPermBtn');
    steps.style.display = 'flex';
    $('micPermStepsHead').textContent = t('perm_stepsHead');
    $('micPermStep1').innerHTML = t('perm_step1', { link: `<a href="#" id="micPermSettings">${escA(t('perm_step1Link'))}</a>` });
    $('micPermStep2').textContent = t('perm_step2');
    $('micPermStep3').textContent = t('perm_step3');
    if (denied) card.insertBefore(steps, btn); else card.appendChild(steps);
    const a = document.getElementById('micPermSettings');
    if (a) a.onclick = async (e) => {
      e.preventDefault();
      let origin = '';
      try { const tab = await activeTab(); origin = new URL(tab.url).origin; } catch (e2) {}
      const scheme = /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
      try { chrome.tabs.create({ url: scheme + '://settings/content/siteDetails?site=' + encodeURIComponent(origin) }); } catch (e3) {}
    };
  }
  $('micPermBtn').onclick = async () => {
    const r = await send('requestMicPerm');
    if (r && r.perm) S.perm = r.perm;
    if (r && r.ok) await init(); else renderPerm();
  };

  function selectedOut() { const id = S.prefs.outId; return (id && S.outs.find(d => d.id === id)) || null; }
  function renderOutBtn() {
    const b = $('outSelBtn'); if (!b) return;
    const sel = selectedOut();
    const ds = sel ? describe(sel, 'out') : { icon: 'i-speaker' };
    b.querySelector('.lead use').setAttribute('href', '#' + ds.icon);
    b.querySelector('.name').textContent = sel ? sel.label : t('out_system');
    const n = $('outNote');
    if (n) { const show = S.ready && S.perm !== 'granted'; n.style.display = show ? 'flex' : 'none'; n.textContent = show ? t('out_needPerm') : ''; }
  }
  function renderOutMenu(menu) {
    const sel = selectedOut();
    const sys = (S.outs.find(d => d.isDefault) || {}).label || '';
    let h = `<div class="re-menu-head">${escA(t('out_menuHead'))}</div>`;
    h += `<div class="re-option" role="option" tabindex="0" data-id="default" aria-selected="${sel ? 'false' : 'true'}"><span class="check">${ico('i-check')}</span><span class="kind">${ico('i-speaker')}</span>` +
         `<span class="txt"><span class="name">${escA(t('out_system'))}</span>${sys ? `<span class="sub">${escA(t('out_systemNow', { label: sys }))}</span>` : ''}</span></div>`;
    if (S.perm === 'granted') for (const d of S.outs) { if (d.isDefault) continue; h += optionHtml(d, 'out', !!(sel && d.id === sel.id), false); }
    h += `<div class="re-menu-foot">${ico('i-sync', 'ico')}<span>${escA(t(S.perm === 'granted' ? 'rec_micMenuFoot' : 'out_needPerm'))}</span></div>`;
    menu.innerHTML = h;
    bindOptions(menu, pickOut);
  }
  async function pickOut(id) {
    closeMenu();
    const r = await send('setOutput', { id: id === 'default' ? '' : id });
    S.prefs.outId = (id === 'default') ? '' : id;
    renderOutBtn();
    if (r && r.applied === false) note(t('out_unsupported'));
  }
  $('outSelBtn').onclick = () => toggleMenu($('outSelBtn'), $('outMenu'), renderOutMenu);
  $('outTestBtn').onclick = async () => {
    const r = await send('testTone', { id: S.prefs.outId || '' });
    if (r && !r.ok) note(r.reason === 'suspended' ? t('out_testFail') : (r.reason === 'unsupported' ? t('out_unsupported') : t('msg_micSwitchFail', { msg: r.reason || '' })));
  };
  $('micSelBtn').onclick = () => toggleMenu($('micSelBtn'), $('micMenu'), renderMicMenu);
  $('micSelBtnC').onclick = () => toggleMenu($('micSelBtnC'), $('micMenuC'), renderMicMenu);

  function onMode(m) {
    S.mode = m;
    const rec = isRec(m);
    const row = $('micRecRow'); if (row) row.style.display = rec ? 'flex' : 'none';
    closeMenu();
    renderPerm(); renderMicBtn();
    if (rec) {
      disconnectPort();
      if (S.ready) send('listDevices').then(r => { if (r && r.ok && r.current) { S.current = r.current; renderMicBtn(); } }).catch(() => {});
    }
    else {
      const ck = $('micCheck'); if (ck) ck.style.display = 'none';
      if (alertKind) hideAlert();
      connectPort();
    }
  }
  async function init() {
    buildMeter();
    const r = await send('listDevices');
    if (!r || !r.ok) { S.ready = false; return; }
    S.perm = r.perm; S.hasLabels = !!r.hasLabels; S.prefs = r.prefs || {}; S.current = r.current || null;
    S.ins = fold(r.inputs || []); S.outs = fold(r.outputs || []);
    S.ready = true;
    S.mode = r.mode || curMode;
    renderPerm(); renderMicBtn(); renderOutBtn();
    if (isRec(S.mode)) {
      if (r.micSilent) showAlert('silent', r.current && r.current.label);
      else if (r.micCheckP != null) check({ p: r.micCheckP });
      if (r.current && r.current.live === false) showAlert('unplugged', r.current.label);
    }
    onMode(S.mode);
  }
  function rerender() { renderPerm(); renderMicBtn(); renderOutBtn(); if (alertKind) showAlert(alertKind); }
  function onMessage(msg) {
    switch (msg.type) {
      case 'micLevel': level(msg.rms != null ? msg.rms : (msg.level || 0) / 2.2); return true;
      case 'micCheck': check(msg); return true;
      case 'micSilent': showAlert('silent', msg.label); return true;
      case 'micOk': if (alertKind === 'silent') hideAlert(); return true;
      case 'micEnded': if (S.current) S.current.live = false; showAlert('unplugged', msg.label); renderMicBtn(); return true;
      case 'micFallback': S.prefs.micId = ''; S.prefs.micLabel = ''; renderMicBtn(); return true;
      case 'devicesChanged': case 'micPerm': init(); return true;
    }
    return false;
  }
  return { init, onMode, onMessage, rerender, hideAlert };
})();

window.onLangChanged = function (lang) {
  AD.rerender();
  if ($('langBtn')) $('langBtn').textContent = (lang === 'zh') ? 'EN' : '中';
  try { setMode(curMode); } catch (e) {}
  try { fillLangList(); } catch (e) {}
  try { renderVideoCardPrev(); } catch (e) {}
  try {
    send('getState').then((st) => {
      if (st && st.platform) $('ctx').textContent = t('ctx_info', { platform: st.platform, videoId: st.videoId || t('unknown') });
      updateCurTabCard(st);
    });
  } catch (e) {}
  try { refreshSlaveStat(); } catch (e) {}
  try {
    document.querySelectorAll('#topNotice .notice-item-msg[data-i18n-key]').forEach((el) => {
      let vars = null;
      try { vars = el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : null; } catch (e) {}
      const txt = t(el.dataset.i18nKey, vars);
      el.textContent = txt;
      el.dataset.raw = txt;
    });
  } catch (e) {}
  ['dualSummary', 'fileSummary'].forEach((id) => {
    const el = $(id);
    if (el && el.style.display !== 'none' && el.getAttribute('data-log')) {
      try { renderSummary(id, JSON.parse(el.getAttribute('data-log'))); } catch (e) {}
    }
  });
};
if (window.i18n) {
  window.i18n.initI18n((lang) => {
    if ($('langBtn')) $('langBtn').textContent = (lang === 'zh') ? 'EN' : '中';
  });
  const lb = $('langBtn');
  if (lb) lb.onclick = () => {
    window.i18n.toggle();
    if (typeof reCheckAnnounce === 'function') reCheckAnnounce();
  };
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isSupportedUrl(url) {
  if (!url) return false;
  return /^https:\/\/(www\.youtube\.com\/watch|www\.bilibili\.com\/(?:[A-Za-z-]{2,10}\/)?video\/|v\.qq\.com\/x\/(cover|page)\/|[^/]*\.mgtv\.com\/b\/|www\.iq\.com\/play\/|[^/]*\.iqiyi\.com\/v_|wetv\.vip\/(?:[^/]+\/)?play\/)/.test(url);
}

let injectedOnce = false;
async function ensureInjected(tabId) {
  if (injectedOnce) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['src/adapters.js', 'src/video-export.js', 'src/content.js']
    });
    injectedOnce = true;
    await new Promise(r => setTimeout(r, 300));
  } catch (e) {  }
}

async function send(cmd, extra) {
  const tab = await activeTab();
  popupTabId = tab ? tab.id : null;
  if (!tab) return;
  if (!isSupportedUrl(tab.url)) {
    $('warn').dataset.isNoVideoPage = '1';
    $('warn').innerHTML = `<span style="color:var(--warn)">${t('msg_noVideoPage')}</span>`;
    return;
  }
  try { return await chrome.tabs.sendMessage(tab.id, { cmd, ...extra }); }
  catch (e) {
    await ensureInjected(tab.id);
    try { return await chrome.tabs.sendMessage(tab.id, { cmd, ...extra }); }
    catch (e2) {
      $('warn').innerHTML = `<span style="color:var(--warn)">${t('msg_connectFail')}</span>`;
    }
  }
}

function setPageUsable(ok, why) {
  pageUsable = ok;
  const ids = ['recBtn', 'pauseBtn', 'resumeBtn', 'continueBtn', 'exportBtn'];
  for (const id of ids) {
    const el = $(id);
    if (!el) continue;
    if (!ok) { el.disabled = true; el.title = why || t('msg_noVideoPage'); }
    else if (el.title === (why || t('msg_noVideoPage'))) el.title = '';
  }
  if (!ok && why) {
    $('warn').dataset.isNoVideoPage = '1';
    $('warn').innerHTML = `<span style="color:var(--warn)">${why}</span>`;
  }
}
let pageUsable = true;

function refreshPlayerVisibility() {
  const playing = (curMode === 'playing');
  $('player').style.display = playing ? 'block' : 'none';
  const hint = document.getElementById('fileHint');
  if (hint) hint.style.display = playing ? 'none' : 'block';
}
function setFileHint(msg) {
  const hint = document.getElementById('fileHint');
  if (hint) hint.textContent = msg;
}

(async () => {
  try {
    const tab = await activeTab();
    if (!tab || !isSupportedUrl(tab.url)) setPageUsable(false, t('msg_noVideoPage'));
  } catch (e) {}

  const st = await send('getState');
  updateCurTabCard(st);
  if (!st) setPageUsable(false, t('msg_noVideoPage'));
  if (st) {
    if (st.hasVideo === false && st.wasmKernel) {
      setPageUsable(false, t('msg_wasmKernel'));
    } else {
      setPageUsable(true);
    }
    $('ctx').textContent = t('ctx_info', { platform: st.platform, videoId: st.videoId || t('unknown') });
    AD.init();
    exportBlocked = !!st.audioMissing;
    { const note = $('exportNote'); if (note) note.textContent = t('msg_exportNeedsAudio'); }
    setMode(st.mode);
    if (typeof st.hideControls === 'boolean') $('hideCtrl').checked = st.hideControls;
    if (st.totalDur) { totalDur = st.totalDur; $('ppTot').textContent = fmt(totalDur); }
    if (st.mode === 'playing') {
      $('player').style.display = 'block';
      ppIsPlaying = !st.playPaused;
      $('ppBtn').innerHTML = st.playPaused ? ICON_PLAY : ICON_PAUSE;
      if (st.clock != null && totalDur) {
        $('ppCur').textContent = fmt(st.clock);
        $('ppSeek').value = Math.round((st.clock / totalDur) * 1000);
      }
    }
    if ((st.mode === 'recording' || st.mode === 'paused') && Array.isArray(st.micHistory)) {
      waveData = st.micHistory.slice(-WAVE_BARS);
      while (waveData.length < WAVE_BARS) waveData.unshift(0);
      showWave(true);
      if (!waveDrawRAF) drawWave();
    }
    if ((st.mode === 'recording' || st.mode === 'paused') && st.recSeconds) {
      $('recTime').textContent = fmt(st.recSeconds);
      const wt = document.getElementById('waveTime'); if (wt) wt.textContent = fmt(st.recSeconds);
    }
    if (st.payload) {
      let pasted = null;
      try { pasted = await new Promise(res => chrome.storage.local.get(['ui_fileJson', 'ui_fileJsonAt'], res)); } catch (e) {}
      const pasteNewer = pasted && pasted.ui_fileJson && (pasted.ui_fileJsonAt || 0) > (st.payloadAt || 0);
      if (!pasteNewer) {
        $('json').value = JSON.stringify(st.payload, null, 1);
        $('warn').innerHTML = `<span class="ok">${t('msg_restored')}</span>`;
      }
    }
  }
  refreshPlayerVisibility();
  try {
    chrome.storage.local.get(['ui_fileJson', 'ui_upFileLog', 'ui_upFileName'], (r) => {
      if (r && r.ui_fileJson && !$('json').value) {
        $('json').value = r.ui_fileJson;
        try { renderSummary('fileSummary', JSON.parse(r.ui_fileJson)); } catch (e) {}
        refreshPlayerVisibility();
      }
      if (r && r.ui_upFileLog) {
        upFileLog = r.ui_upFileLog;
        if ($('upFileStat')) $('upFileStat').innerHTML = fileStatHtml(r.ui_upFileName, upFileLog);
        setUpSource('file');
      }
      probeUploadRec().then(() => { if (!upFileLog) setUpSource(upHasRec ? 'rec' : 'file'); });
    });
  } catch (e) {}
  try {
    chrome.storage.local.get(['rs_lastUrl', 'rs_fileEnded'], (r) => {
      if (r && r.rs_lastUrl) $('reactionUrl').value = r.rs_lastUrl;
    });
  } catch (e) {}
  try {
    chrome.storage.local.get('rs_autoReady', (r) => { runAutoReady(r && r.rs_autoReady); });
  } catch (e) {}
})();

let _autoReadyDone = false;
async function runAutoReady(ar) {
  if (_autoReadyDone) return;
  if (!ar || (Date.now() - ar.ts > 5 * 60 * 1000)) {
    if (ar) chrome.storage.local.remove('rs_autoReady');
    return;
  }
  _autoReadyDone = true;
  chrome.storage.local.remove('rs_autoReady');
  setWatchMode('dual');
  activateTab('sectWatch');
  const sl = await chrome.runtime.sendMessage({ cmd: 'sync_getSlave' });
  if (!(sl && sl.slaveInfo && (sl.slaveInfo.href || sl.slaveInfo.videoId))) {
    await refreshSlaveStat();
    $('fetchStat').innerHTML = `<span style="color:var(--muted)">${esc(t('auto_notMarked'))}</span>`;
    _autoReadyDone = false;
    return;
  }
  const host = (() => { try { return new URL(sl.slaveInfo.href || '').hostname; } catch { return ''; } })();
  $('slaveStat').innerHTML = `${t('watch_slaveSet')}<span class="ok">${t('msg_set')}</span> · ${host}`;
  const rv = (sl.slaveInfo.platform && sl.slaveInfo.videoId)
    ? { platform: sl.slaveInfo.platform, videoId: String(sl.slaveInfo.videoId).replace(/_p\d+$/, '') }
    : parseVideoLink(sl.slaveInfo.href);
  if (!(rv && rv.platform && rv.videoId)) return;
  $('fetchStat').textContent = t('msg_fetchingLog');
  try {
    const resp = await apiFetch(`/get?rvPlatform=${rv.platform}&rvId=${encodeURIComponent(rv.videoId)}`);
    const d = await resp.json();
    if (d && d.ok && d.log) {
      const logStr = JSON.stringify(d.log);
      $('dualJson').value = logStr;
      chrome.storage.local.set({ ui_dualJson: logStr });
      const n = (d.log.events || d.log).length || '?';
      $('fetchStat').innerHTML = `<span class="ok">${t('msg_fetchedLog', { n })}</span>`;
      renderSummary('dualSummary', d.log);
      showTopNotice(t('auto_ready'), 'auto_ready');
    } else {
      $('fetchStat').innerHTML = `<span style="color:var(--muted)">${t('msg_logNotFound')}</span>`;
    }
  } catch (e) {
    $('fetchStat').innerHTML = `<span style="color:var(--muted)">${t('msg_queryFail', { err: esc(e.message) })}</span>`;
  }
}

try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if ('sync_slaveTabId' in changes || 'sync_slaveInfo' in changes) refreshSlaveStat();
    if ('rs_autoReady' in changes && changes.rs_autoReady.newValue) {
      runAutoReady(changes.rs_autoReady.newValue);
    }
  });
} catch (e) {}

let exportBlocked = false;
function setExportable(audioMissing) {
  exportBlocked = !!audioMissing;
  const note = $('exportNote');
  if (note) { note.textContent = t('msg_exportNeedsAudio'); }
  setMode(curMode);
}

function setMode(m) {
  curMode = m;
  const badgeKey = { idle: 'badge_idle', recording: 'badge_recording', paused: 'badge_paused', playing: 'badge_playing' };
  $('mode').textContent = t(badgeKey[m] || 'badge_idle');
  $('mode').className = 'badge' + (m === 'recording' ? ' live' : m === 'paused' ? ' pause' : m === 'playing' ? ' play' : '');
  $('recBtn').classList.toggle('active', m === 'recording' || m === 'paused');
  $('recBtn').textContent = (m === 'recording' || m === 'paused') ? t('rec_stop') : t('rec_start');
  $('recBtn').disabled = (m === 'playing');
  $('pauseBtn').disabled = (m !== 'recording');
  $('resumeBtn').disabled = (m !== 'paused');
  $('continueBtn').disabled = (m === 'recording' || m === 'paused' || m === 'playing') || !pageUsable;
  {
    const rec = (m === 'recording' || m === 'paused');
    for (const id of ['exportBtn', 'exportVideoBtn', 'exportAudioBtn', 'exportLogBtn']) {
      const el = $(id); if (!el) continue;
      el.disabled = rec || (id === 'exportBtn' && (!pageUsable || exportBlocked));
      el.title = rec ? t('msg_stopRecFirst') : (id === 'exportBtn' && exportBlocked ? t('msg_exportNeedsAudio') : '');
    }
    const note = $('exportNote'); if (note) note.style.display = (!rec && exportBlocked) ? 'block' : 'none';
  }
  $('continueBtn').title = (m === 'playing') ? t('msg_stopReplayFirst') : '';
  { const rn = document.getElementById('replayingNote'); if (rn) rn.style.display = (m === 'playing') ? 'block' : 'none'; }
  if (!pageUsable) { $('recBtn').disabled = true; $('pauseBtn').disabled = true; $('resumeBtn').disabled = true; }
  if (m !== 'recording' && m !== 'paused') $('recTime').textContent = '';
  showWave(m === 'recording' || m === 'paused');
  { const wd = document.getElementById('waveRecDot'); if (wd) wd.style.background = (m === 'paused') ? 'var(--muted)' : 'var(--warn)'; }
  AD.onMode(m);
  $('ppBtn').innerHTML = (m === 'playing') ? ICON_PAUSE : ICON_PLAY;
  refreshPlayerVisibility();
}

$('recBtn').onclick = () => {
  if (curMode === 'recording' || curMode === 'paused') send('stopRecording');
  else { AD.hideAlert(); send('startRecording'); }
};

$('pauseBtn').onclick = () => send('pauseRecording');
$('resumeBtn').onclick = () => send('resumeRecording');

let _continueArmed = 0;
$('continueBtn').onclick = async () => {
  let payload;
  try { payload = JSON.parse($('json').value); }
  catch (e) { $('warn').textContent = t('msg_pasteFirst'); _continueArmed = 0; return; }
  const hasSeg = (payload.segments && payload.segments.length) || (payload.events && payload.events.length);
  if (!hasSeg) { $('warn').textContent = t('msg_noContinue'); _continueArmed = 0; return; }

  const chk = await send('checkAudio', { payload });
  const segs = payload.segments && payload.segments.length
    ? payload.segments : [{ events: payload.events, audio: payload.audio }];
  const noAudio = chk ? chk.missing > 0
                      : !segs.some(sg => sg && (sg.audio || sg.audioBytes || sg.audioBlobUrl));
  const lostLine = (chk && chk.missing > 0) ? t('msg_audioLost', { n: chk.total, m: chk.missing }) + '<br>' : '';
  if (noAudio && !_continueArmed) {
    _continueArmed = 1;
    const box = $('continueWarn');
    box.innerHTML = `<b style="color:var(--warn)">${t('rec_continueWarn')}</b><br>` + lostLine + t('msg_noPriorAudio');
    box.style.display = 'block';
    $('continueBtn').textContent = t('rec_continueAnyway');
    return;
  }
  _continueArmed = 0;
  $('continueBtn').textContent = t('rec_continue');
  $('continueWarn').style.display = 'none';
  $('warn').textContent = '';
  send('resumeFromImport', { payload });
};

$('loadUrlBtn').onclick = () => {
  const url = $('reactionUrl').value.trim();
  if (!url) { $('warn').textContent = t('msg_needLink'); return; }

  const go = () => {
    const offset = parseFloat($('offset').value) || 0;
    $('loadProg').style.display = 'block';
    $('loadBar').style.width = '0%';
    $('loadTxt').textContent = t('msg_downloading');
    $('loadUrlBtn').disabled = true;
    $('warn').textContent = '';
    chrome.storage.local.remove('rs_fileEnded');
    send('loadReactionFile', { url, offset });
  };

  let origin = '';
  try { origin = new URL(url).origin + '/*'; } catch (e) {}
  if (!origin || !chrome.permissions) { go(); return; }

  chrome.permissions.contains({ origins: [origin] }, (has) => {
    if (has) { go(); return; }
    chrome.permissions.request({ origins: [origin] }, (granted) => {
      if (granted) { go(); return; }
      $('warn').innerHTML = '<span style="color:var(--warn)">' + esc(t('msg_needHostPerm')) + '</span>';
      $('loadUrlBtn').disabled = false;
    });
  });
};

$('exportBtn').onclick = () => {
  $('exportProg').style.display = 'block';
  $('exportBar').style.width = '0%';
  $('exportTxt').textContent = t('prepProgress');
  $('exportBtn').disabled = true;
  $('warn').textContent = '';
  send('exportAudio');
};
$('exportAudioBtn').onclick = () => {
  $('exportProg').style.display = 'block';
  $('exportBar').style.width = '0%';
  $('exportTxt').textContent = t('prepProgress');
  $('warn').textContent = '';
  send('exportAudioOnly');
};
$('exportVideoBtn').onclick = () => {
  $('exportProg').style.display = 'block';
  $('exportBar').style.width = '0%';
  $('exportTxt').style.color = '';
  $('exportTxt').textContent = t('prepProgress');
  $('warn').textContent = '';
  send('exportVideo');
};

const VC = { card: 'bi', cover: null };
async function renderVideoCardPrev() {
  const X = window.__reVideoExport, pv = $('videoCardPrev');
  if (!X || !pv) return;
  for (const b of document.querySelectorAll('.vcOpt')) b.classList.toggle('on', b.dataset.card === VC.card);
  pv.style.cursor = VC.card === 'custom' ? 'pointer' : 'default';
  pv.title = VC.card === 'custom' ? t('rec_cardCustomTip') : '';
  try {
    const c = await X.makeFrameCanvas({ card: VC.card, cover: VC.cover, lang: window.i18n.getLang() });
    pv.getContext('2d').drawImage(c, 0, 0, pv.width, pv.height);
  } catch (e) {}
}
function setVideoCard(card) {
  VC.card = card;
  try { chrome.storage.local.set({ rs_videoCard: card }); } catch (e) {}
  renderVideoCardPrev();
}
chrome.storage.local.get(['rs_videoCard', 'rs_videoCover'], (r) => {
  VC.cover = (r && r.rs_videoCover) || null;
  const c = r && r.rs_videoCard;
  VC.card = (c === 'single' || (c === 'custom' && VC.cover)) ? c : 'bi';
  renderVideoCardPrev();
});
for (const b of document.querySelectorAll('.vcOpt')) {
  b.onclick = () => {
    if (b.dataset.card !== 'custom') { setVideoCard(b.dataset.card); return; }
    if (VC.cover && VC.card !== 'custom') { setVideoCard('custom'); return; }
    $('videoCoverFile').click();
  };
}
$('videoCardPrev').onclick = () => { if (VC.card === 'custom') $('videoCoverFile').click(); };
$('videoCoverFile').onchange = async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    window.__reVideoExport.drawCover(c.getContext('2d'), 1280, 720, bmp);
    try { bmp.close(); } catch (x) {}
    VC.cover = c.toDataURL('image/jpeg', 0.9);
    await chrome.storage.local.set({ rs_videoCover: VC.cover });
    setVideoCard('custom');
  } catch (err) {
    $('warn').innerHTML = '<span style="color:var(--warn)">' + esc(t('rec_cardCustomFail')) + '</span>';
  }
};

$('exportLogBtn').onclick = () => {
  $('warn').textContent = '';
  send('exportLog');
};

async function startPlay() {
  let payload;
  try { payload = JSON.parse($('json').value); }
  catch (e) { $('warn').textContent = t('msg_jsonParseFail'); return; }
  payload.offset = parseFloat($('offset').value) || payload.offset || 0;
  payload.hideControls = $('hideCtrl').checked;
  $('warn').textContent = '';
  try {
    const chk = await send('checkAudio', { payload });
    if (chk && chk.total > 0 && chk.ok === 0) showTopNotice(t('msg_replayNoAudio'), 'replay_noaudio');
  } catch (e) {}
  send('startPlayback', { payload });
}

$('hideCtrl').addEventListener('change', () => {
  send('toggleControls', { hide: $('hideCtrl').checked });
});

let ppLockUntil = 0, ppWant = null;
$('ppBtn').onclick = () => {
  if (curMode !== 'playing') { startPlay(); return; }
  const want = !ppIsPlaying ? false : true;
  ppWant = want;
  ppLockUntil = Date.now() + 600;
  ppIsPlaying = !want;
  $('ppBtn').innerHTML = want ? ICON_PLAY : ICON_PAUSE;
  send('setPlayPaused', { paused: want });
};
if ($('ppVol')) {
  try { chrome.storage.local.get('ui_reactionVolume', (r) => {
    if (r && typeof r.ui_reactionVolume === 'number') {
      const pct = Math.round(r.ui_reactionVolume * 100);
      $('ppVol').value = pct; $('ppVolVal').textContent = pct + '%';
    }
  }); } catch (e) {}
  $('ppVol').addEventListener('input', () => {
    const pct = parseInt($('ppVol').value, 10);
    $('ppVolVal').textContent = pct + '%';
    send('setVolume', { volume: pct / 100 });
  });
}
if ($('startJsonBtn')) $('startJsonBtn').onclick = () => startPlay();

$('ppSeek').addEventListener('input', () => {
  dragging = true;
  const t = ($('ppSeek').value / 1000) * totalDur;
  $('ppCur').textContent = fmt(t);
  if (curMode === 'playing') send('seekPlayback', { t });
});
$('ppSeek').addEventListener('change', () => {
  dragging = false;
  const t = ($('ppSeek').value / 1000) * totalDur;
  if (curMode === 'playing') { send('resumePlayback'); send('seekPlayback', { t }); }
});

$('stopReplayBtn').onclick = () => {
  send('stopPlayback');
  $('warn').innerHTML = `<span class="ok">${t('msg_replayStopped')}</span>`;
};
$('overlayBtn').onclick = () => {
  send('openOverlay');
  if (curMode !== 'playing') startPlay();
  $('warn').innerHTML = `<span class="ok">${t('msg_floated')}</span>`;
};

$('resetBtn').onclick = async () => {
  if (!confirm(t('msg_confirmReset'))) return;
  send('reset');
  setExportable(false);
  send('stopPlayback');
  await chrome.runtime.sendMessage({ cmd: 'sync_clearSlave' });
  chrome.storage.local.remove(['ui_dualJson', 'dual_session', 'ui_fileJson']);
  $('json').value = '';
  $('dualJson').value = '';
  $('evcount').textContent = '0';
  $('clock').textContent = $('target').textContent = $('actual').textContent = $('drift').textContent = '0.00s';
  $('ppCur').textContent = $('ppTot').textContent = '0:00';
  $('ppSeek').value = 0;
  $('player').style.display = 'none';
  if ($('fetchStat')) $('fetchStat').textContent = '';
  if ($('dualSummary')) $('dualSummary').style.display = 'none';
  if ($('fileSummary')) $('fileSummary').style.display = 'none';
  if ($('topNotice')) $('topNotice').innerHTML = '';
  chrome.storage.local.remove('rs_pendingNotice');
  chrome.storage.local.remove('rs_fileEnded');
  chrome.storage.local.remove('rs_upForm');
  clearUpFile(); upHasRec = false; refreshUploadReady();
  upTags = [];
  if ($('upVideoUrl')) $('upVideoUrl').value = '';
  if ($('upName')) $('upName').value = '';
  if ($('upTagChips')) $('upTagChips').innerHTML = '';
  if ($('upLang')) $('upLang').value = '';
  if ($('uploadLogStat')) $('uploadLogStat').textContent = '';
  send('ed_reset');
  $('editPanel').style.display = 'none';
  if ($('editStat')) $('editStat').textContent = '';
  edTotal = 0; edNewTotal = 0; edMarkA = null; edMarkB = null;
  edEvPoints = []; edWaveform = null; edKeep = null; edCurT = 0;
  drawEdViz();
  showWave(false);
  refreshSlaveStat();
  refreshPlayerVisibility();
  $('warn').textContent = t('msg_resetDone');
};

$('json').addEventListener('input', () => {
  refreshPlayerVisibility();
  try { renderSummary('fileSummary', JSON.parse($('json').value)); } catch (e) { $('fileSummary').style.display = 'none'; }
  try { chrome.storage.local.set({ ui_fileJson: $('json').value, ui_fileJsonAt: Date.now() }); } catch (e) {}
  _continueArmed = 0;
  if ($('continueBtn')) $('continueBtn').textContent = t('rec_continue');
  if ($('continueWarn')) $('continueWarn').style.display = 'none';
});

function activateTab(tabId) {
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === tabId);
  });
  document.querySelectorAll('.sect').forEach((s) => {
    s.classList.toggle('tab-active', s.id === tabId);
  });
  try { chrome.storage.local.set({ rs_activeTab: tabId }); } catch (e) {}
  if (tabId === 'sectEdit' && typeof drawEdViz === 'function') setTimeout(drawEdViz, 30);
}
document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => activateTab(t.dataset.tab));
});
try {
  chrome.storage.local.get('rs_activeTab', (r) => {
    activateTab((r && r.rs_activeTab) || 'sectWatch');
  });
} catch (e) { activateTab('sectWatch'); }


chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender && sender.tab && popupTabId != null && sender.tab.id !== popupTabId) return;
  switch (msg.type) {
    case 'mode':
      if (msg.mode === 'recording' && msg.segCount == null) exportBlocked = false;
      setMode(msg.mode);
      if (msg.mode === 'playing') { $('loadProg').style.display = 'none'; $('loadUrlBtn').disabled = false; }
      break;
    case 'dlProgress':
      if ($('loadProg').style.display !== 'none') {
        $('loadBar').style.width = (msg.pct || 0) + '%';
        $('loadTxt').textContent = t('msg_downloading') + ' ' + (msg.pct || 0) + '%';
      }
      break;
    case 'event': $('evcount').textContent = msg.count; break;
    case 'recTime': $('recTime').textContent = fmt(msg.seconds);
      { const wt = document.getElementById('waveTime'); if (wt) wt.textContent = fmt(msg.seconds); }
      break;
    case 'micLevel': pushWaveLevel(msg.level); AD.onMessage(msg); break;
    case 'micCheck': case 'micSilent': case 'micOk': case 'micFallback': case 'micEnded': case 'devicesChanged': case 'micPerm':
      AD.onMessage(msg); break;
    case 'reset':
      upHasRec = false; clearUpFile(); refreshUploadReady();
      $('json').value = '';
      $('evcount').textContent = '0';
      setExportable(false);
      refreshPlayerVisibility();
      break;
    case 'loading':
      $('warn').innerHTML = msg.on ? '<span style="color:var(--acc)">⏳ ' + (msg.text || t('msg_loading')) + '</span>' : '';
      break;
    case 'exportProgress':
      $('exportProg').style.display = 'block';
      $('exportBar').style.width = (msg.pct || 0) + '%';
      $('exportTxt').textContent = msg.text || '';
      break;
    case 'exportWarn':
      $('warn').innerHTML = `<span style="color:var(--warn)">${esc(msg.msg)}</span>`;
      break;
    case 'exportDone':
      setMode(curMode);
      $('loadUrlBtn').disabled = false;
      if (!msg.ok) { $('loadProg').style.display = 'none'; }
      if (msg.ok) {
        $('exportBar').style.width = '100%';
        $('exportTxt').textContent = '✓ ' + msg.msg;
        setTimeout(() => { $('exportProg').style.display = 'none'; }, 2500);
      } else {
        $('exportTxt').textContent = '✗ ' + msg.msg;
        $('exportTxt').style.color = 'var(--warn)';
        $('warn').innerHTML = '<span style="color:var(--warn)">' + msg.msg + '</span>';
      }
      break;
    case 'tick':
      const f2 = x => (Number(x) || 0).toFixed(2) + 's';
      $('clock').textContent = f2(msg.clock);
      $('target').textContent = f2(msg.target);
      $('actual').textContent = f2(msg.actual);
      $('drift').textContent = (Number(msg.drift) || 0).toFixed(3) + 's';
      $('drift').parentElement.style.opacity = Math.abs(msg.drift) > 0.3 ? '1' : '.6';
      totalDur = msg.total || totalDur;
      $('ppTot').textContent = fmt(totalDur);
      if (!dragging) {
        $('ppCur').textContent = fmt(msg.clock);
        $('ppSeek').value = totalDur ? Math.round((msg.clock / totalDur) * 1000) : 0;
      }
      if (!(Date.now() < ppLockUntil && ppWant !== null && msg.paused !== ppWant)) {
        if (Date.now() >= ppLockUntil) ppWant = null;
        $('ppBtn').innerHTML = msg.paused ? ICON_PLAY : ICON_PAUSE;
        ppIsPlaying = !msg.paused;
      }
      break;
    case 'recorded':
      probeUploadRec();
      $('json').value = JSON.stringify(msg.payload, null, 1);
      setExportable(msg.audioMissing);
      refreshPlayerVisibility();
      $('warn').innerHTML = `<span class="ok">${t('msg_recDone')}</span>`;
      break;
    case 'ed_loaded':
      edTotal = msg.total; edNewTotal = msg.total;
      edEvPoints = msg.evPoints || [];
      edWaveform = msg.waveform || null;
      $('editPanel').style.display = 'block';
      $('editStat').innerHTML = `<span class="ok">${t('msg_importedTag')}</span> · ${edDurStat(msg)} · ${t('msg_eventsN', {n: msg.events})}` + edDurWarn(msg);
      $('edTot').textContent = fmt(msg.total);
      $('edCur').textContent = '0:00'; $('edSeek').value = 0;
      $('edKeepInfo').textContent = t('edit_keepFull');
      $('edMarkStat').textContent = 'A:— B:—';
      edCurT = 0;
      edKeep = null;
      renderEdMarks([]);
      drawEdViz();
      break;
    case 'ed_error':
      $('editStat').innerHTML = `<span style="color:var(--warn)">${esc(msg.msg)}</span>`;
      break;
    case 'ed_preview':
      $('edPreviewHint').textContent = msg.inVideo
        ? t('msg_previewing', { oldT: msg.oldT, src: msg.src })
        : t('msg_previewingAudio', { oldT: msg.oldT });
      break;
    case 'ed_busy':
      $('edPreviewHint').textContent = msg.text || '';
      break;
    case 'ed_tick':
      if (!edDragging) {
        $('edCur').textContent = fmt(msg.cur);
        $('edSeek').value = msg.total ? Math.round((msg.cur / msg.total) * 1000) : 0;
      }
      edCurT = msg.cur || 0;
      updateEdVizHead();
      if (msg.end) {
        edPlaying = false; $('edPlay').innerHTML = ICON_PLAY;
      } else if (msg.playing && !edPlaying) {
        edPlaying = true; $('edPlay').innerHTML = ICON_PAUSE;
      }
      break;
    case 'ed_playState':
      edPlaying = !!msg.playing;
      { const pb = document.getElementById('edPlay'); if (pb) pb.innerHTML = edPlaying ? ICON_PAUSE : ICON_PLAY; }
      break;
    case 'ed_marks':
      edMarkA = msg.a; edMarkB = msg.b;
      $('edMarkStat').textContent = `A:${msg.a != null ? fmt(msg.aNew) : '—'}  B:${msg.b != null ? fmt(msg.bNew) : '—'}`;
      drawEdViz();
      break;
    case 'ed_keep':
      edNewTotal = msg.newTotal;
      edMarkA = null; edMarkB = null;
      $('edTot').textContent = fmt(msg.newTotal);
      $('edKeepInfo').textContent = t('edit_keepStat', { newTotal: fmt(msg.newTotal), origTotal: fmt(msg.origTotal), cuts: msg.cuts });
      $('edMarkStat').textContent = 'A:— B:—';
      edKeep = msg.keep || null;
      renderEdMarks(msg.keep, msg.origTotal);
      drawEdViz();
      updateEdVizHead();
      break;
    case 'ed_exportProgress':
      $('edExportProg').style.display = 'block';
      $('edExportBar').style.width = msg.pct + '%';
      $('edExportTxt').textContent = msg.text || (msg.pct + '%');
      break;
    case 'ed_exportDone':
      if (msg.ok) { $('edExportBar').style.width = '100%'; $('edExportTxt').textContent = msg.msg; }
      else { $('edExportTxt').textContent = msg.msg; }
      setTimeout(() => { $('edExportProg').style.display = 'none'; }, 4000);
      break;
    case 'dual_stopped':
      $('dualJson').value = '';
      chrome.storage.local.remove('ui_dualJson');
      $('player').style.display = 'none';
      if ($('fetchStat')) $('fetchStat').textContent = '';
      if ($('dualSummary')) $('dualSummary').style.display = 'none';
      refreshSlaveStat();
      break;
    case 'partNotice':
    case 'playNotice':
    case 'topNotice':
      if (msg.notice && msg.notice.key) showTopNotice(t(msg.notice.key, msg.notice.vars), msg.notice.key, msg.notice.vars);
      else if (msg.msg) showTopNotice(msg.msg);
      break;
    case 'fileEnded':
      setMode('idle');
      break;
    case 'fileSummary':
      renderSummary('fileSummary', msg.log);
      try { chrome.storage.local.set({ ui_fileJson: JSON.stringify(msg.log), ui_fileJsonAt: Date.now() }); } catch (e) {}
      $('player').style.display = 'block';
      break;
  }
});

async function refreshSlaveStat() {
  try {
    const sl = await chrome.runtime.sendMessage({ cmd: 'sync_getSlave' });
    if (sl && sl.slaveTabId != null) {
      const host = (() => { try { return new URL(sl.slaveInfo && sl.slaveInfo.href || '').hostname; } catch { return ''; } })();
      $('slaveStat').innerHTML = `${t('watch_slaveSet')}<span class="ok">${t('msg_set')}</span>${host ? ' · ' + host : ''}`;
    } else {
      $('slaveStat').textContent = t('watch_slaveNone');
    }
  } catch (e) {}
}

let watchMode = 'file';

function setWatchMode(m) {
  watchMode = m;
  const fileOn = m === 'file';
  $('modeFile').style.background = fileOn ? 'var(--acc-tint)' : 'var(--panel-2)';
  $('modeFile').style.color = fileOn ? 'var(--acc-text)' : 'var(--muted)';
  $('modeFile').style.borderColor = fileOn ? 'var(--acc)' : 'var(--line)';
  $('modeFile').style.fontWeight = fileOn ? '600' : '400';
  $('modeDual').style.background = !fileOn ? 'var(--acc-tint)' : 'var(--panel-2)';
  $('modeDual').style.color = !fileOn ? 'var(--acc-text)' : 'var(--muted)';
  $('modeDual').style.borderColor = !fileOn ? 'var(--acc)' : 'var(--line)';
  $('modeDual').style.fontWeight = !fileOn ? '600' : '400';
  $('filePanel').style.display = fileOn ? 'block' : 'none';
  $('dualPanel').style.display = fileOn ? 'none' : 'block';
  chrome.storage.local.set({ ui_watchMode: m });
}

$('modeFile').onclick = () => setWatchMode('file');
$('modeDual').onclick = () => setWatchMode('dual');

$('markSlaveBtn').onclick = async () => {
  const tab = await activeTab();
  if (!tab) return;
  $('slaveStat').textContent = t('watch_slaveMarking');
  const r = await chrome.runtime.sendMessage({ cmd: 'sync_markSlave', tabId: tab.id });
  if (r && r.ok) {
    const host = (() => { try { return new URL(r.snap.href).hostname; } catch { return ''; } })();
    $('slaveStat').innerHTML = `${t('watch_slaveSet')}<span class="ok">${t('msg_set')}</span> · ${host} · ${r.snap.paused ? t('badge_paused') : t('msg_playingShort')}`;
    let rv = (r.snap && r.snap.platform && r.snap.videoId)
      ? { platform: r.snap.platform, videoId: String(r.snap.videoId).replace(/_p\d+$/, '') }
      : parseVideoLink(r.snap && r.snap.href);
    if (rv && rv.platform && rv.videoId) {
      $('fetchStat').textContent = t('msg_fetchingLog');
      try {
        const resp = await apiFetch(`/get?rvPlatform=${rv.platform}&rvId=${encodeURIComponent(rv.videoId)}`);
        const d = await resp.json();
        if (d && d.ok && d.log) {
          const logStr = JSON.stringify(d.log);
          $('dualJson').value = logStr;
          chrome.storage.local.set({ ui_dualJson: logStr });
          const n = (d.log.events || d.log).length || '?';
          $('fetchStat').innerHTML = `<span class="ok">${t('msg_fetchedLog', { n })}</span>`;
          renderSummary('dualSummary', d.log);
        } else if (d && d.error === 'not_found') {
          $('fetchStat').innerHTML = `<span style="color:var(--muted)">${t('msg_logNotFound')}</span>`;
        } else {
          $('fetchStat').innerHTML = `<span style="color:var(--muted)">${t('msg_logFetchFail', { err: (d && d.error) || t('unknown') })}</span>`;
        }
      } catch (e) {
        $('fetchStat').innerHTML = `<span style="color:var(--muted)">${t('msg_queryFail', { err: esc(e.message) })}</span>`;
      }
    } else {
      $('fetchStat').innerHTML = `<span style="color:var(--muted)">${t('msg_logNotFound')}</span>`;
    }
  } else {
    $('slaveStat').innerHTML = `${t('watch_slaveSet')}<span style="color:var(--warn)">${t('msg_uploadFail', { reason: (r && r.reason) || t('msg_noVideoInTab') })}</span>`;
  }
};

$('startDualBtn').onclick = async () => {
  let events;
  try {
    const parsed = JSON.parse($('dualJson').value.trim());
    events = Array.isArray(parsed) ? parsed : (parsed.events || (parsed.segments && parsed.segments[0] && parsed.segments[0].events));
    if (!Array.isArray(events) || !events.length) throw new Error('no events');
  } catch (e) {
    $('warn').innerHTML = `<span style="color:var(--warn)">${t('msg_jsonInvalid')}</span>`;
    return;
  }
  const sl = await chrome.runtime.sendMessage({ cmd: 'sync_getSlave' });
  if (!sl || sl.slaveTabId == null) {
    $('warn').innerHTML = `<span style="color:var(--warn)">${t('msg_markFirst')}</span>`;
    return;
  }
  const offset = parseFloat($('dualOffset').value) || 0;
  await chrome.runtime.sendMessage({ cmd: 'sync_beMaster' });
  send('sync_startDual', { events, offset });
  $('player').style.display = 'block';
  $('warn').innerHTML = `<span class="ok">${t('msg_dualStarted')}</span>`;
};

$('dualJson').addEventListener('input', () => {
  chrome.storage.local.set({ ui_dualJson: $('dualJson').value });
  try { renderSummary('dualSummary', JSON.parse($('dualJson').value)); } catch (e) { $('dualSummary').style.display = 'none'; }
});

let upSource = 'file';
let upFileLog = null;
let upMismatchAck = null;
let upHasRec = false;

function refreshUploadReady() {
  const btn = $('uploadLogBtn'), st = $('uploadLogStat');
  if (!btn) return;
  const ok = (upSource === 'file') ? !!upFileLog : upHasRec;
  btn.disabled = !ok;
  if (!st) return;
  if (!ok) { st.innerHTML = `<span style="color:var(--muted)">${t(upSource === 'file' ? 'msg_needFile' : 'msg_needRec')}</span>`; st.dataset.hint = '1'; }
  else if (st.dataset.hint === '1') { st.innerHTML = ''; delete st.dataset.hint; }
}
async function probeUploadRec() {
  try { const flat = await send('getLogForUpload'); upHasRec = !!(flat && flat.events && flat.events.length); }
  catch (e) { upHasRec = false; }
  refreshUploadReady();
}
function clearUpFile() {
  upFileLog = null; upMismatchAck = null;
  try { chrome.storage.local.remove(['ui_upFileLog', 'ui_upFileName']); } catch (e) {}
  if ($('upFileStat')) $('upFileStat').textContent = t('up_noFile');
}

function editKeyNames(rv, orig) {
  const names = [];
  if (rv && rv.platform && rv.videoId) names.push(`editKey_rv_${rv.platform}_${rv.videoId}`);
  if (orig && orig.platform && orig.videoId) names.push(`editKey_${orig.platform}_${String(orig.videoId).replace(/_p\d+$/, '')}`);
  return names;
}
async function loadEditKey(rv, orig) {
  const names = editKeyNames(rv, orig);
  if (!names.length) return null;
  const st = await chrome.storage.local.get(names);
  if (st[names[0]] && names[0].startsWith('editKey_rv_')) return st[names[0]];
  const legacy = names.map(n => st[n]).find(Boolean);
  if (legacy && names[0].startsWith('editKey_rv_')) { try { await chrome.storage.local.set({ [names[0]]: legacy }); } catch (e) {} }
  return legacy || null;
}
async function saveEditKey(rv, key) {
  const n = editKeyNames(rv, null)[0];
  if (n && key) await chrome.storage.local.set({ [n]: key });
}
function fileStatHtml(name, log) {
  const n = (log && log.events || []).length;
  const src = log && log.source;
  const txt = (src && src.platform && src.videoId)
    ? t('msg_selectedFileSrc', { name: esc(name || 'JSON'), events: n, platform: esc(src.platform), videoId: esc(String(src.videoId)) })
    : t('msg_selectedFile', { name: esc(name || 'JSON'), events: n });
  return `<span class="ok">${txt}</span>`;
}

function setUpSource(s) {
  upSource = s;
  const fileOn = s === 'file';
  $('upSrcFile').style.background = fileOn ? 'var(--acc-tint)' : 'var(--panel-2)';
  $('upSrcFile').style.color = fileOn ? 'var(--acc-text)' : 'var(--muted)';
  $('upSrcFile').style.borderColor = fileOn ? 'var(--acc)' : 'var(--line)';
  $('upSrcRec').style.background = !fileOn ? 'var(--acc-tint)' : 'var(--panel-2)';
  $('upSrcRec').style.color = !fileOn ? 'var(--acc-text)' : 'var(--muted)';
  $('upSrcRec').style.borderColor = !fileOn ? 'var(--acc)' : 'var(--line)';
  $('upFileStat').style.display = fileOn ? 'block' : 'none';
  refreshUploadReady();
}
$('upSrcFile').onclick = () => { setUpSource('file'); $('upJsonFile').click(); };
$('upSrcRec').onclick = () => setUpSource('rec');

const COVER_TIMEOUT_MS = 6000;
const COVER_WAIT_MS = 4000;
const _coverCache = new Map();

function grabCoverUrl(platform, vid) {
  if (!platform || !vid) return Promise.resolve('');
  const k = platform + ':' + vid;
  if (!_coverCache.has(k)) {
    const p = grabCoverUrlOnce(platform, vid);
    _coverCache.set(k, p);
    p.then(u => { if (!u && _coverCache.get(k) === p) _coverCache.delete(k); });
  }
  return _coverCache.get(k);
}
function coverPrefetch() {
  try {
    const rv = parseVideoLink($('upVideoUrl').value.trim());
    if (rv && rv.platform === 'bilibili' && rv.videoId) grabCoverUrl(rv.platform, rv.videoId);
  } catch (e) {}
}

async function grabCoverUrlOnce(platform, vid) {
  if (!platform || !vid) return '';
  try {
    if (platform === 'youtube') {
      return `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;
    }
    if (platform !== 'bilibili') return '';
    const bv = encodeURIComponent(String(vid).replace(/_p\d+$/, ''));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), COVER_TIMEOUT_MS);
    try {
      const r = await fetch(`https://api.bilibili.com/x/web-interface/wbi/view?bvid=${bv}`,
                            { signal: ctrl.signal, credentials: 'omit' });
      console.log('[Reaction Ember] 封面抓取 HTTP', r.status);
      if (r.ok) {
        const j = await r.json();
        console.log('[Reaction Ember] 封面接口 code =', j && j.code, j && j.message || '');
        if (j && j.code === 0 && j.data && j.data.pic) {
          console.log('[Reaction Ember] 封面抓到:', j.data.pic);
          return String(j.data.pic).replace(/^http:/, 'https:');
        }
      }
    } finally { clearTimeout(timer); }
  } catch (e) {
    console.log('[Reaction Ember] 封面抓取失败:', e && e.name, e && e.message);
  }
  return '';
}

$('upJsonFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const text = await f.text();
    const obj = JSON.parse(text);
    const events = Array.isArray(obj) ? obj : (obj.events || (obj.segments && obj.segments[0] && obj.segments[0].events));
    if (!Array.isArray(events) || !events.length) throw new Error(t('msg_noEvents'));
    upFileLog = { v: 1, mode: obj.mode || 'dual', duration: obj.duration || events[events.length-1].t, events };
    if (obj.source) upFileLog.source = obj.source;
    try { chrome.storage.local.set({ ui_upFileLog: upFileLog, ui_upFileName: f.name }); } catch (e) {}
    upMismatchAck = null;
    $('upFileStat').innerHTML = fileStatHtml(f.name, upFileLog);
    refreshUploadReady();
  } catch (err) {
    upFileLog = null;
    $('upFileStat').innerHTML = `<span style="color:var(--warn)">${t('msg_parseFail', { err: esc(err.message) })}</span>`;
  }
  e.target.value = '';
});
$('uploadLogBtn').onclick = async () => {
  if (!$('upAgree') || !$('upAgree').checked) {
    $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('up_agreeRequired')}</span>`;
    return;
  }
  const reactionV = parseVideoLink($('upVideoUrl').value);
  if (!reactionV) { $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_urlInvalid')}</span>`; return; }

  let log;
  if (upSource === 'file') {
    if (!upFileLog) { $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_pickJsonFirst')}</span>`; return; }
    log = upFileLog;
  } else {
    const flat = await send('getLogForUpload');
    if (!flat || !flat.events || !flat.events.length) {
      $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_noLogToUpload')}</span>`; return;
    }
    log = { v: 1, mode: 'dual', duration: flat.duration, events: flat.events };
    if (flat.source) log.source = flat.source;
  }

  const src = log && log.source;
  if (!src || !src.platform || !src.videoId) {
    $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_noSource')}</span>`;
    return;
  }
  const origPlatform = src.platform;
  const origVideoId = String(src.videoId).replace(/_p\d+$/, '');

  if (upSource === 'file') {
    let tabPlat = null;
    try { const st = await send('getState'); tabPlat = st && st.platform; } catch (e) {}
    const tag = `${origPlatform}:${origVideoId}`;
    if (tabPlat && tabPlat !== origPlatform && upMismatchAck !== tag) {
      upMismatchAck = tag;
      $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_fileSrcMismatch', { filePlat: esc(origPlatform), videoId: esc(origVideoId), tabPlat: esc(tabPlat) })}</span>`;
      return;
    }
  }
  const editKey = await loadEditKey(reactionV, { platform: origPlatform, videoId: origVideoId });

  $('uploadLogStat').textContent = t('msg_uploading');
  try {
    const payload = { platform: origPlatform, videoId: origVideoId, log, editKey };
    const nm = $('upName').value.trim();
    if (nm) payload.reactionerName = nm;
    const langInput = $('upLang') ? $('upLang').value.trim() : '';
    if (langInput) {
      const hit = LANGS.find(l => l.zh === langInput || l.en === langInput || l.code === langInput);
      payload.language = hit ? hit.code : langInput;
    }
    payload.reactionerUrl = $('upVideoUrl').value.trim();
    try {
      const rv = parseVideoLink(payload.reactionerUrl);
      if (rv && rv.platform && rv.videoId) {
        const cover = await Promise.race([grabCoverUrl(rv.platform, rv.videoId), new Promise(r => setTimeout(() => r(''), COVER_WAIT_MS))]);
        if (cover) payload.coverUrl = cover;
      }
    } catch (e) {  }
    if (upTags.length) payload.tags = upTags.slice();
    const r = await apiFetch(`/upload`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json();
    if (d.ok) {
      if (d.created && d.editKey) await saveEditKey(reactionV, d.editKey);
      const tagInfo = (d.tagCount != null) ? t('msg_tagUploaded', { n: d.tagCount }) : '';
      const ridInfo = (d.created && d.rid) ? `<br><span style="color:var(--muted);font-size:10.5px">${t('msg_ridLabel')}: <b style="color:var(--acc-text);font-family:ui-monospace,monospace">${esc(d.rid)}</b></span>` : '';
      upTags = []; renderUpTags(); saveUpForm();
      if (upSource === 'file') { clearUpFile(); setUpSource(upHasRec ? 'rec' : 'file'); }
      $('uploadLogStat').innerHTML = `<span class="ok">${d.created ? t('msg_uploadOk') : t('msg_updateOk')} ${tagInfo}</span>${ridInfo}`;
      delete $('uploadLogStat').dataset.hint;
    } else if (d.error === 'need_edit_key') {
      $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_noEditKey')}</span>`;
    } else if (d.error === 'prelaunch_locked') {
      $('uploadLogStat').innerHTML =
        `<span style="color:var(--warn)">${esc(d.message || '站点处于上线前隐身状态,暂不接受上传。')}</span>`;
    } else if (d.error === 'upload_paused') {
      $('uploadLogStat').innerHTML =
        `<div style="background:var(--panel-2);border:1px solid var(--line);border-radius:9px;padding:10px 12px;margin-top:4px">
          <div style="color:var(--ink);font-size:12px;font-weight:600;margin-bottom:5px">${t('msg_uploadPaused_title')}</div>
          <div style="color:var(--muted);font-size:11px;line-height:1.5;margin-bottom:8px">${t('msg_uploadPaused_body')}</div>
          <button id="pausedExportBtn" style="width:100%;margin:0;padding:8px;font-size:12px;background:var(--acc);color:var(--acc-ink);border:none;font-weight:600">${t('msg_uploadPaused_export')}</button>
        </div>`;
      const eb = document.getElementById('pausedExportBtn');
      if (eb) eb.onclick = () => {
        if (typeof activateTab === 'function') activateTab('sectRec');
        $('exportProg') && ($('exportProg').style.display = 'block');
        $('exportBtn') && ($('exportBtn').disabled = true);
        send('exportAudio');
      };
    } else {
      $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_uploadFail', { reason: esc(errText(d)) })}</span>`;
    }
  } catch (e) {
    $('uploadLogStat').innerHTML = `<span style="color:var(--warn)">${t('msg_netErr', { err: esc(e.message) })}</span>`;
  }
};
setUpSource('file');

async function fillFromExisting() {
  const stat = $('upFillStat');
  const say = (html, warn) => { if (stat) stat.innerHTML = warn ? `<span style="color:var(--warn)">${html}</span>` : html; };
  const rv = parseVideoLink($('upVideoUrl').value);
  if (!rv) { say(t('msg_urlInvalid'), true); return; }
  let src = null;
  if (upSource === 'file') {
    if (!upFileLog) { say(t('msg_pickJsonFirst'), true); return; }
    src = upFileLog.source;
  } else {
    const flat = await send('getLogForUpload');
    if (!flat || !flat.events || !flat.events.length) { say(t('msg_noLogToUpload'), true); return; }
    src = flat.source;
  }
  if (!src || !src.platform || !src.videoId) { say(t('msg_noSource'), true); return; }
  const key = await loadEditKey(rv, src);
  if (!key) { say(t('msg_fillNoKey'), true); return; }
  say(t('msg_filling'));
  const btn = $('upFillBtn'); if (btn) btn.disabled = true;
  try {
    const r = await apiFetch(`/mine?rPlatform=${encodeURIComponent(rv.platform)}&rVid=${encodeURIComponent(rv.videoId)}&key=${encodeURIComponent(key)}`);
    const d = await r.json();
    if (!d.ok) {
      say(d.error === 'not_found' ? t('msg_fillNotFound') : d.error === 'bad_key' ? t('msg_fillBadKey') : t('msg_uploadFail', { reason: esc(errText(d)) }), true);
      return;
    }
    if ($('upName')) $('upName').value = d.reactionerName || '';
    if ($('upLang')) {
      const hit = LANGS.find(l => l.code === d.language);
      const en = !!(window.i18n && window.i18n.getLang && window.i18n.getLang() === 'en');
      $('upLang').value = hit ? (en ? hit.en : hit.zh) : (d.language || '');
    }
    const tags = Array.isArray(d.tags) ? d.tags : [];
    upTags = tags.map(x => x && x.name).filter(Boolean).slice(0, 10);
    renderUpTags(); saveUpForm();
    const pending = tags.filter(x => x && x.status && x.status !== 'approved').length;
    say(t('msg_fillOk', { rid: esc(d.rid || ''), n: upTags.length }) + (pending ? ' ' + t('msg_fillPending', { n: pending }) : ''));
  } catch (e) { say(t('msg_netErr', { err: esc(e.message) }), true); }
  finally { if (btn) btn.disabled = false; }
}
if ($('upFillBtn')) $('upFillBtn').onclick = fillFromExisting;

let upTags = [];
const LANGS = [
  { code: 'Chinese', zh: '中文', en: 'Chinese' },
  { code: 'English', zh: '英文', en: 'English' },
  { code: 'Japanese', zh: '日语', en: 'Japanese' },
  { code: 'Korean', zh: '韩语', en: 'Korean' },
  { code: 'Cantonese', zh: '粤语', en: 'Cantonese' },
  { code: 'Spanish', zh: '西班牙语', en: 'Spanish' },
  { code: 'French', zh: '法语', en: 'French' },
  { code: 'German', zh: '德语', en: 'German' },
  { code: 'Thai', zh: '泰语', en: 'Thai' },
  { code: 'Vietnamese', zh: '越南语', en: 'Vietnamese' },
  { code: 'Indonesian', zh: '印尼语', en: 'Indonesian' },
  { code: 'Portuguese', zh: '葡萄牙语', en: 'Portuguese' },
  { code: 'Russian', zh: '俄语', en: 'Russian' },
  { code: 'Arabic', zh: '阿拉伯语', en: 'Arabic' },
  { code: 'Other', zh: '其他', en: 'Other' },
];
function fillLangList() {
  const dl = $('langList');
  if (!dl) return;
  const lang = (window.i18n && window.i18n.getLang) ? window.i18n.getLang() : 'zh';
  dl.innerHTML = LANGS.map(l => `<option value="${l[lang] || l.code}">`).join('');
}
fillLangList();
function saveUpForm() {
  try {
    chrome.storage.local.set({
      rs_upForm: {
        url: $('upVideoUrl') ? $('upVideoUrl').value : '',
        name: $('upName') ? $('upName').value : '',
        lang: $('upLang') ? $('upLang').value : '',
        tags: upTags.slice()
      }
    });
  } catch (e) {}
}
function renderUpTags() {
  const box = $('upTagChips');
  if (!box) return;
  box.innerHTML = upTags.map((tg, i) =>
    `<span style="background:var(--line);border-radius:20px;padding:3px 10px;font-size:11px;display:inline-flex;align-items:center;gap:6px">${esc(tg)}<span data-i="${i}" style="cursor:pointer;color:var(--muted)">×</span></span>`).join('');
  box.querySelectorAll('span[data-i]').forEach((x) => x.onclick = () => { upTags.splice(+x.dataset.i, 1); renderUpTags(); saveUpForm(); });
}
function addUpTag(raw) {
  const parts = (raw || '').split(/[,，;；]/);
  for (let p of parts) {
    let tg = p.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!tg) continue;
    if (upTags.length >= 10) break;
    if (!upTags.includes(tg)) { upTags.push(tg); }
  }
  renderUpTags();
  saveUpForm();
  $('upTagInput').value = '';
  $('upTagSuggest').style.display = 'none';
}
if ($('upVideoUrl')) $('upVideoUrl').addEventListener('input', saveUpForm);
if ($('upVideoUrl')) $('upVideoUrl').addEventListener('change', coverPrefetch);
if ($('upName')) $('upName').addEventListener('input', saveUpForm);
if ($('upLang')) $('upLang').addEventListener('input', saveUpForm);
try {
  chrome.storage.local.get('rs_upForm', (r) => {
    const f = r && r.rs_upForm;
    if (!f) return;
    if (f.url && $('upVideoUrl')) { $('upVideoUrl').value = f.url; coverPrefetch(); }
    if (f.name && $('upName')) $('upName').value = f.name;
    if (f.lang && $('upLang')) $('upLang').value = f.lang;
    if (Array.isArray(f.tags)) { upTags = f.tags.slice(0, 10); renderUpTags(); }
  });
} catch (e) {}

if ($('upTagInput')) {
  $('upTagInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addUpTag($('upTagInput').value); }
  });
  let suggestTimer = null;
  $('upTagInput').addEventListener('input', () => {
    const val = $('upTagInput').value;
    if (/[,，;；]/.test(val)) { addUpTag(val); return; }
    const q = val.trim();
    if (suggestTimer) clearTimeout(suggestTimer);
    if (!q) { $('upTagSuggest').style.display = 'none'; return; }
    suggestTimer = setTimeout(async () => {
      try {
        const r = await apiFetch(`/tags/suggest?q=${encodeURIComponent(q)}`);
        const d = await r.json();
        const box = $('upTagSuggest');
        if (d.ok && d.tags && d.tags.length) {
          box.innerHTML = d.tags.map((tg) =>
            `<div data-t="${esc(tg.name)}" style="padding:6px 8px;font-size:11px;cursor:pointer">${esc(tg.name)}<small style="color:var(--muted);margin-left:6px">${tg.count}</small></div>`).join('');
          box.querySelectorAll('div[data-t]').forEach((x) => {
            x.onmouseenter = () => x.style.background = 'var(--line)';
            x.onmouseleave = () => x.style.background = 'none';
            x.onclick = () => addUpTag(x.dataset.t);
          });
          box.style.display = 'block';
        } else { box.style.display = 'none'; }
      } catch (e) {}
    }, 250);
  });
  document.addEventListener('click', (e) => {
    if (e.target !== $('upTagInput') && $('upTagSuggest')) $('upTagSuggest').style.display = 'none';
  });
}

if ($('searchSiteBtn')) {
  $('searchSiteBtn').title = '打开搜索页 / Open search';
  $('searchSiteBtn').onclick = () => { try { chrome.tabs.create({ url: PLATFORM_URL + '/' }); } catch (e) { window.open(PLATFORM_URL + '/', '_blank'); } };
}
(async function loadConfig(){
  try {
    const r = await apiFetch('/config', { cache: 'no-store' });
    const cfg = await r.json();
    if (!cfg || !cfg.ok || !Array.isArray(cfg.platforms)) return;
    try { chrome.storage.local.set({ rs_config: cfg }); } catch (e) {}
    applyConfigToUI(cfg);
  } catch (e) {
    try { chrome.storage.local.get('rs_config', (r) => { if (r && r.rs_config) applyConfigToUI(r.rs_config); }); } catch (x) {}
  }
})();
function applyConfigToUI(cfg){
  try {
    const lang = (window.i18n && window.i18n.getLang) ? window.i18n.getLang() : 'zh';
    const nameOf = (p) => (lang === 'en' ? p.en : p.zh);
    if (cfg.maintenance && cfg.maintenance.on) {
      const mtxt = (lang === 'en' ? cfg.maintenance.en : cfg.maintenance.zh) || '';
      if (mtxt && typeof showTopNotice === 'function') showTopNotice('🛠 ' + mtxt);
    }
    try {
      const enabledCodes = cfg.platforms.map(p => p.code);
      chrome.storage.local.set({ rs_enabledPlatforms: enabledCodes });
      window.__enabledPlatforms = enabledCodes;
    } catch(e){}
    const all = cfg.platforms.map(nameOf).join(lang === 'en' ? ', ' : ' / ');
    const warnEl = $('warn');
    if (warnEl && warnEl.dataset.isNoVideoPage === '1') {
      warnEl.innerHTML = `<span style="color:var(--warn)">${t('msg_noVideoPage_dyn', { list: all })}</span>`;
    }
    const rOk = cfg.platforms.filter(p => p.reactionOk).map(nameOf).join(lang === 'en' ? ' / ' : ' / ');
    const lbl = document.querySelector('[data-i18n="up_urlLabel"]');
    if (lbl && rOk) lbl.textContent = t('up_urlLabel_dyn', { list: rOk });
  } catch (e) {}
}

if ($('feedbackLink')) {
  let _contactEmail = '';
  apiFetch(`/contact`).then(r => r.json()).then(d => { if (d && d.ok && d.email) _contactEmail = d.email; }).catch(() => {});
  $('feedbackLink').onclick = async (e) => {
    e.preventDefault();
    if (!_contactEmail) { window.open(`${PLATFORM_URL}/download`, '_blank'); return; }
    let diag = '';
    try {
      const mf = chrome.runtime.getManifest();
      let st = null;
      try { st = await send('getState'); } catch (err) {}
      const lines = [
        `--- 诊断信息(请保留,便于定位问题) ---`,
        `插件版本: ${mf.version}`,
        `浏览器: ${navigator.userAgent}`,
        `界面语言: ${(window.i18n && window.i18n.getLang) ? window.i18n.getLang() : '?'}`,
        `API 地址: ${PLATFORM_URL}`,
        `当前平台: ${st && st.platform ? st.platform : '(不在支持的视频页)'}`,
        `视频ID: ${st && st.videoId ? st.videoId : '-'}`,
        `当前模式: ${st && st.mode ? st.mode : '-'}`,
        `最近错误: ${(window.__reLastError || '无')}`,
        `--- 请在上方描述你遇到的问题 ---`,
      ];
      diag = '\n\n' + lines.join('\n');
    } catch (err) { diag = ''; }
    const subj = (typeof t === 'function') ? t('feedbackSubject') : 'Reaction Ember Feedback';
    const body = ((typeof t === 'function') ? t('feedbackBodyHint') : 'Describe the problem here:') + '\n\n\n' + diag;
    window.open(`mailto:${_contactEmail}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`, '_blank');
  };
}

window.addEventListener('error', (ev) => {
  try { window.__reLastError = (ev.message || '') + ' @ ' + (ev.filename || '').split('/').pop() + ':' + (ev.lineno || ''); } catch (e) {}
});
async function reCheckAnnounce(){
  try{
    const r = await apiFetch(`/announce`);
    const d = await r.json();
    if (d && d.ok) {
      const lang = (window.i18n && window.i18n.getLang) ? window.i18n.getLang() : 'zh';
      const txt = (lang === 'en') ? d.announce_en : d.announce_zh;
      if (!txt) return;
      const seenKey = (d.updatedAt || 0) + ':' + lang;
      chrome.storage.local.get('ann_seen', (r2) => {
        const seen = (r2 && r2.ann_seen) || '';
        if (seen === seenKey) return;
        showTopNotice('📢 ' + txt);
        try { chrome.storage.local.set({ ann_seen: seenKey }); } catch(e){}
      });
    }
  }catch(e){}
}
reCheckAnnounce();

function parseVideoLink(u) {
  u = (u || '').trim();
  let m = u.match(/bilibili\.com\/(?:[A-Za-z-]{2,10}\/)?video\/(BV[A-Za-z0-9]+)/);
  if (m) return { platform: 'bilibili', videoId: m[1] };
  m = u.match(/youtube\.com\/watch\?v=([A-Za-z0-9_-]+)/);
  if (m) return { platform: 'youtube', videoId: m[1] };
  m = u.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]+)/);
  if (m) return { platform: 'youtube', videoId: m[1] };
  m = u.match(/youtu\.be\/([A-Za-z0-9_-]+)/);
  if (m) return { platform: 'youtube', videoId: m[1] };
  return null;
}

$('dualOffset').addEventListener('input', () => {
  chrome.storage.local.set({ ui_dualOffset: $('dualOffset').value });
  send('setOffset', { offset: parseFloat($('dualOffset').value) || 0 });
});
$('offset').addEventListener('input', () => {
  send('setOffset', { offset: parseFloat($('offset').value) || 0 });
});

(async () => {
  chrome.storage.local.get(['ui_watchMode', 'ui_dualJson', 'ui_dualOffset', 'ui_fileJson'], (r) => {
    if (r.ui_dualJson) {
      $('dualJson').value = r.ui_dualJson;
      try { renderSummary('dualSummary', JSON.parse(r.ui_dualJson)); } catch (e) {}
    }
    if (r.ui_fileJson && $('json') && !$('json').value) {
      $('json').value = r.ui_fileJson;
      try { renderSummary('fileSummary', JSON.parse(r.ui_fileJson)); } catch (e) {}
    }
    if (r.ui_dualOffset != null) $('dualOffset').value = r.ui_dualOffset;
    setWatchMode(r.ui_watchMode === 'dual' ? 'dual' : 'file');
  });
  refreshSlaveStat();
})();

function errText(d) {
  if (d && d.error) {
    const k = 'err_' + d.error;
    const s = t(k);
    if (s && s !== k) return s;
  }
  if (d && d.hint) return d.hint;
  return t('err_busy');
}
function esc(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}

function showTopNotice(msg, i18nKey, i18nVars) {
  const box = document.getElementById('topNotice');
  if (!box) return;
  const existing = box.querySelectorAll('.notice-item-msg');
  for (const e of existing) { if ((e.dataset.raw || e.textContent) === msg) { try { chrome.storage.local.remove('rs_pendingNotice'); } catch (x) {} return; } }

  const item = document.createElement('div');
  item.style.cssText = 'background:var(--acc-tint);border:1px solid var(--acc);border-radius:8px;padding:8px 26px 8px 10px;margin-bottom:6px;font-size:11px;color:var(--acc-text);line-height:1.5;position:relative';
  const span = document.createElement('span');
  span.className = 'notice-item-msg';
  const escHtml = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  span.innerHTML = escHtml(msg)
    .replace(/\[([^\]]{1,80})\]\((https?:\/\/[^\s)]{1,300})\)/g,
      (m, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:var(--acc-text);text-decoration:underline">${label}</a>`)
    .replace(/\n/g, '<br>');
  span.dataset.raw = msg;
  if (i18nKey) {
    span.dataset.i18nKey = i18nKey;
    if (i18nVars) { try { span.dataset.i18nVars = JSON.stringify(i18nVars); } catch (e) {} }
  }
  const close = document.createElement('span');
  close.textContent = '×';
  close.style.cssText = 'position:absolute;top:4px;right:8px;cursor:pointer;color:var(--muted);font-size:14px';
  close.onclick = () => item.remove();
  item.appendChild(span);
  item.appendChild(close);
  box.appendChild(item);
  try { chrome.storage.local.remove('rs_pendingNotice'); } catch (e) {}
}
(function(){
  try {
    chrome.storage.local.get('rs_pendingNotice', (r) => {
      const n = r && r.rs_pendingNotice;
      if (!n) return;
      if (typeof n === 'string') showTopNotice(n);
      else if (n.key) showTopNotice(t(n.key, n.vars), n.key, n.vars);
    });
  } catch (e) {}
})();

function hasMultiPart(events) {
  if (!Array.isArray(events)) return false;
  const parts = new Set();
  for (const e of events) {
    if (e.action === 'switch') return true;
    if (e.p != null) parts.add(e.p);
  }
  return parts.size > 1 || (parts.size === 1 && !parts.has(1));
}

function computeSummary(log) {
  if (!log) return null;
  const events = Array.isArray(log) ? log : (log.events || (log.segments && log.segments[0] && log.segments[0].events) || []);
  const src = (log.source) || {};
  const platform = src.platform || '';
  const videoId = src.videoId || '';
  const parts = new Set();
  for (const e of events) if (e.p != null) parts.add(e.p);
  const partList = [...parts].sort((a, b) => a - b);
  return { platform, videoId, partList, eventCount: events.length };
}

function renderSummary(elId, log) {
  const el = document.getElementById(elId);
  if (!el) return;
  const s = computeSummary(log);
  if (!s) { el.style.display = 'none'; return; }
  const platName = PLAT_I18N_KEY[s.platform] ? t(PLAT_I18N_KEY[s.platform]) : (s.platform || t('unknown'));
  let html = `<b>${t('sum_title')}</b>${t('sum_hint')}:<br>`;
  html += t('sum_platform', { platform: esc(platName) });
  if (s.videoId) html += t('sum_videoId', { videoId: esc(s.videoId) });
  html += '<br>';
  if (s.partList.length > 1) {
    html += t('sum_parts', { list: s.partList.join('、') });
  } else if (s.partList.length === 1 && s.partList[0] !== 1) {
    html += t('sum_part1', { p: s.partList[0] });
  } else {
    html += t('sum_single');
  }
  el.innerHTML = html;
  el.style.display = 'block';
  el.setAttribute('data-log', JSON.stringify(log));
}

let edTotal = 0, edNewTotal = 0, edDragging = false, edPlaying = false;
let edMarkA = null, edMarkB = null;
let edEvPoints = [], edCurT = 0, edKeep = null, edWaveform = null;

function drawEdViz(){
  const cv = document.getElementById('edViz');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  const total = edTotal || 1;
  const acc = cssVar('--acc') || '#e8743b';
  const accTint = cssVar('--acc-tint') || 'rgba(232,116,59,0.14)';
  const muted = cssVar('--muted') || '#9a8e82';
  const warn = cssVar('--warn') || '#d4564b';
  if (edKeep && edKeep.length) {
    ctx.fillStyle = warn; ctx.globalAlpha = 0.10; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    ctx.fillStyle = accTint;
    for (const seg of edKeep) {
      const x = (seg[0] / total) * W, w = ((seg[1] - seg[0]) / total) * W;
      ctx.fillRect(x, 0, w, H);
    }
  }
  if (edWaveform && edWaveform.length) {
    const n = edWaveform.length;
    const mid = H / 2;
    ctx.fillStyle = muted;
    ctx.globalAlpha = 0.5;
    const bw = W / n;
    for (let i = 0; i < n; i++) {
      const h = Math.max(1, edWaveform[i] * (H * 0.82));
      ctx.fillRect(i * bw, mid - h / 2, Math.max(0.6, bw - 0.4), h);
    }
    ctx.globalAlpha = 1;
  }
  if (edKeep && edKeep.length) {
    ctx.strokeStyle = acc; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7;
    for (const seg of edKeep) {
      [seg[0], seg[1]].forEach(tt => { const x = (tt / total) * W; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); });
    }
    ctx.globalAlpha = 1;
  }
  if (edMarkA != null && edMarkB != null) {
    const a = Math.min(edMarkA, edMarkB), b = Math.max(edMarkA, edMarkB);
    ctx.fillStyle = accTint;
    ctx.fillRect((a / total) * W, 0, ((b - a) / total) * W, H);
  }
  const typeColor = { play: acc, pause: muted, seek: '#5aa889', rate: '#d4954b' };
  for (const ev of edEvPoints) {
    const x = (ev.t / total) * W;
    ctx.strokeStyle = typeColor[ev.type] || muted;
    ctx.globalAlpha = 0.85; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, H * 0.25); ctx.lineTo(x, H * 0.75); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  [edMarkA, edMarkB].forEach((m, i) => {
    if (m == null) return;
    const x = (m / total) * W;
    ctx.strokeStyle = acc; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    ctx.fillStyle = acc;
    ctx.font = 'bold 16px system-ui';
    ctx.fillText(i === 0 ? 'A' : 'B', x + 3, 15);
  });
}
function edNewToOld(newT){
  if (!edKeep || !edKeep.length) return newT;
  let acc = 0;
  for (const seg of edKeep){
    const segLen = seg[1] - seg[0];
    if (newT <= acc + segLen) return seg[0] + (newT - acc);
    acc += segLen;
  }
  return edKeep[edKeep.length - 1][1];
}
function edOldToNew(oldT){
  if (!edKeep || !edKeep.length) return oldT;
  let acc = 0;
  for (const seg of edKeep){
    if (oldT >= seg[0] && oldT <= seg[1]) return acc + (oldT - seg[0]);
    acc += (seg[1] - seg[0]);
  }
  return null;
}
function updateEdVizHead(){
  const head = document.getElementById('edVizHead');
  const wrap = document.getElementById('edVizWrap');
  if (!head || !wrap) return;
  const total = edTotal || 1;
  const oldT = edNewToOld(edCurT);
  head.style.left = ((oldT / total) * 100) + '%';
}

function renderEdMarks(keep, origTotal) {
  const host = $('edMarks');
  if (!host) return;
  host.innerHTML = '';
  if (!keep || !keep.length || !origTotal) return;
  let acc = 0;
  for (let i = 0; i < keep.length - 1; i++) {
    acc += keep[i][1] - keep[i][0];
    const newTot = edNewTotal || 1;
    const left = (acc / newTot) * 100;
    const bar = document.createElement('div');
    bar.style.cssText = `position:absolute;top:0;left:${left}%;width:2px;height:100%;background:var(--acc);opacity:.8`;
    host.appendChild(bar);
  }
}

$('impReaction').onclick = () => $('fileReaction').click();
let awaitingLogFile = false;
$('impSplit').onclick = () => {
  if (awaitingLogFile) $('fileJson').click();
  else $('fileAudio').click();
};
function resetImpSplit() {
  awaitingLogFile = false;
  $('impSplit').textContent = t('edit_impSplit');
  $('impSplit').classList.remove('step2');
}

$('fileReaction').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  $('editStat').textContent = t('msg_parseReaction');
  try {
    const buf = await f.arrayBuffer();
    const dv = new DataView(buf);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'RXN1') throw new Error(t('msg_notReaction'));
    const jsonLen = dv.getUint32(4, true);
    const jsonBytes = new Uint8Array(buf, 8, jsonLen);
    const meta = JSON.parse(new TextDecoder().decode(jsonBytes));
    const audioBytes = new Uint8Array(buf, 8 + jsonLen);
    const audioB64 = u8ToB64(audioBytes);
    if (hasMultiPart(meta.events)) {
      $('editStat').innerHTML = `<span style="color:var(--warn)">${t('msg_partNoEdit')}</span>`;
      e.target.value = ''; return;
    }
    const r = await send('ed_import', { audioB64, events: meta.events || [], total: meta.audioDuration || 0, source: meta.source || null });
    if (!r) {
      $('editStat').innerHTML = `<span style="color:var(--warn)">${t('msg_editNeedVideoPage')}</span>`;
      e.target.value = ''; return;
    }
  } catch (err) {
    $('editStat').innerHTML = `<span style="color:var(--warn)">${t('msg_importFail', { err: esc(err.message) })}</span>`;
  }
  e.target.value = '';
});

let pendingAudioB64 = null;
$('fileAudio').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const buf = await f.arrayBuffer();
  pendingAudioB64 = u8ToB64(new Uint8Array(buf));
  awaitingLogFile = true;
  $('impSplit').textContent = t('edit_impSplitStep2');
  $('impSplit').classList.add('step2');
  $('editStat').innerHTML = `<span style="color:var(--acc-text)">${t('msg_pickedAudioNext')}</span>`;
  e.target.value = '';
});
$('fileJson').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) { pendingAudioB64 = null; resetImpSplit(); return; }
  resetImpSplit();
  try {
    const text = await f.text();
    const obj = JSON.parse(text);
    const events = Array.isArray(obj) ? obj : (obj.events || (obj.segments && obj.segments[0] && obj.segments[0].events));
    if (!Array.isArray(events)) throw new Error(t('msg_noEvents'));
    if (hasMultiPart(events)) {
      $('editStat').innerHTML = `<span style="color:var(--warn)">${t('msg_partNoEdit')}</span>`;
      pendingAudioB64 = null; e.target.value = ''; return;
    }
    const total = obj.duration || (events.length ? events[events.length-1].t : 0);
    const r = await send('ed_import', { audioB64: pendingAudioB64, events, total, source: obj.source || null });
    if (!r) {
      $('editStat').innerHTML = `<span style="color:var(--warn)">${t('msg_editNeedVideoPage')}</span>`;
      pendingAudioB64 = null; e.target.value = ''; return;
    }
  } catch (err) {
    $('editStat').innerHTML = `<span style="color:var(--warn)">${t('msg_logParseFail', { err: esc(err.message) })}</span>`;
  }
  pendingAudioB64 = null;
  e.target.value = '';
});

function u8ToB64(u8) {
  let bin = ''; const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  return btoa(bin);
}

$('edSeek').addEventListener('input', () => {
  edDragging = true;
  const newT = (edSeekVal()) * edNewTotal;
  $('edCur').textContent = fmt(newT);
  send('ed_previewSeek', { newT, play: false });
});
$('edSeek').addEventListener('change', () => {
  edDragging = false;
  const newT = edSeekVal() * edNewTotal;
  send('ed_previewSeek', { newT, play: edPlaying });
});
function edSeekVal() { return ($('edSeek').value / 1000); }

(function(){
  const cv = document.getElementById('edViz');
  if (!cv) return;
  cv.addEventListener('click', (e) => {
    if (!edTotal) return;
    const rect = cv.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const oldT = frac * edTotal;
    let newT = edOldToNew(oldT);
    if (newT == null) newT = edNearestNewFromOld(oldT);
    edCurT = newT;
    $('edCur').textContent = fmt(newT);
    if (edNewTotal > 0) $('edSeek').value = Math.round((newT / edNewTotal) * 1000);
    updateEdVizHead();
    send('ed_previewSeek', { newT, play: edPlaying });
  });
})();
function edNearestNewFromOld(oldT){
  if (!edKeep || !edKeep.length) return 0;
  let acc = 0, best = 0, bestDist = Infinity;
  for (const seg of edKeep){
    for (const [edge, newV] of [[seg[0], acc], [seg[1], acc + (seg[1]-seg[0])]]){
      const d = Math.abs(oldT - edge);
      if (d < bestDist){ bestDist = d; best = newV; }
    }
    acc += (seg[1] - seg[0]);
  }
  return best;
}

$('edPlay').onclick = () => {
  if (edPlaying) { send('ed_previewPause'); $('edPlay').innerHTML = ICON_PLAY; edPlaying = false; }
  else { send('ed_previewPlay'); $('edPlay').innerHTML = ICON_PAUSE; edPlaying = true; }
};

$('edMarkA').onclick = () => send('ed_mark', { which: 'A', newT: edSeekVal() * edNewTotal });
$('edMarkB').onclick = () => send('ed_mark', { which: 'B', newT: edSeekVal() * edNewTotal });
$('edDelete').onclick = () => send('ed_cut', { mode: 'delete' });
$('edKeepOnly').onclick = () => send('ed_cut', { mode: 'keepOnly' });
$('edUndo').onclick = () => send('ed_undo', {});
$('edReset').onclick = () => send('ed_resetCuts', {});

function edDurStat(st) {
  const log = st.logDur || 0, au = st.audioDur || 0;
  if (!st.hasAudio) return `${t('msg_logDur', { n: fmt(log) })} · ${t('msg_noAudio')}`;
  return `${t('msg_logDur', { n: fmt(log) })} · ${t('msg_audioDur', { n: fmt(au) })}`;
}
function edDurWarn(st) {
  const log = st.logDur || 0, au = st.audioDur || 0;
  if (!st.hasAudio || !log || !au) return '';
  const gap = log - au;
  if (Math.abs(gap) <= 10) return '';
  const msg = gap > 0 ? t('msg_audioShorter', { n: Math.round(gap), a: fmt(au) }) : t('msg_audioLonger', { n: Math.round(-gap) });
  return `<div style="color:var(--warn);margin-top:4px;line-height:1.5">⚠ ${msg}</div>`;
}
$('edExportReaction').onclick = () => { $('edExportProg').style.display='block'; send('ed_export', { kind: 'reaction' }); };
$('edExportSplit').onclick = () => { $('edExportProg').style.display='block'; send('ed_export', { kind: 'split' }); };
$('edExportVideo').onclick = () => { $('edExportProg').style.display='block'; send('ed_export', { kind: 'video' }); };

(async () => {
  const st = await send('ed_getState');
  if (st && st.active) {
    edTotal = st.origTotal; edNewTotal = st.newTotal;
    edEvPoints = st.evPoints || [];
    edWaveform = st.waveform || null;
    edKeep = st.keep || null;
    edCurT = 0;
    $('editPanel').style.display = 'block';
    $('editStat').innerHTML = `<span class="ok">${t('msg_editRestoredTag')}</span> · ${edDurStat(st)} · ${t('msg_eventsN', { n: st.events })}` + edDurWarn(st);
    $('edTot').textContent = fmt(st.newTotal);
    $('edKeepInfo').textContent = t('edit_keepStat', { newTotal: fmt(st.newTotal), origTotal: fmt(st.origTotal), cuts: st.cuts });
    $('edMarkStat').textContent = `A:${st.markANew != null ? fmt(st.markANew) : '—'}  B:${st.markBNew != null ? fmt(st.markBNew) : '—'}`;
    edMarkA = st.markA; edMarkB = st.markB;
    renderEdMarks(st.keep, st.origTotal);
    if (st.curNew != null) {
      edCurT = st.curNew;
      $('edCur').textContent = fmt(st.curNew);
      $('edSeek').value = st.newTotal ? Math.round((st.curNew / st.newTotal) * 1000) : 0;
    }
    drawEdViz();
    updateEdVizHead();
    edPlaying = !!st.previewing;
    $('edPlay').innerHTML = edPlaying ? ICON_PAUSE : ICON_PLAY;
  }
})();

document.addEventListener('click', (e) => {
  const q = e.target.closest('.helpQ');
  if (!q) return;
  const body = q.getAttribute('data-help') ? document.getElementById(q.getAttribute('data-help')) : q.parentElement.nextElementSibling;
  if (body && body.classList.contains('helpBody')) {
    const showing = body.classList.toggle('show');
    q.classList.toggle('on', showing);
  }
});
