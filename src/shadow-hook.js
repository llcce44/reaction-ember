(function () {
  'use strict';

  try {
    if (window.top === window) {
      const m = location.hash.match(/[#&]rsync=([^&]+)/);
      if (m) sessionStorage.setItem('__re_rsync', m[1]);
    }
  } catch (e) {}

  if (window.__reShadowHookInstalled) return;
  window.__reShadowHookInstalled = true;

  const roots = [];
  window.__reShadowRoots = roots;

  try {
    const orig = Element.prototype.attachShadow;
    if (typeof orig === 'function') {
      Element.prototype.attachShadow = function (init) {
        const root = orig.call(this, init);
        try {
          roots.push({ host: this, root: root, mode: (init && init.mode) || '?' });
        } catch (e) {  }
        return root;
      };
      Element.prototype.attachShadow.__reOriginal = orig;
    }
  } catch (e) {
  }

  function scan(root, depth, out) {
    if (depth > 6) return;
    let list;
    try { list = root.querySelectorAll('video, iframe, *'); } catch (e) { return; }
    for (const el of list) {
      const tag = el.tagName;
      if (tag === 'VIDEO') out.push(el);
      else if (tag === 'IFRAME') {
        let doc = null;
        try { doc = el.contentDocument; } catch (e) { doc = null; }
        if (doc) scan(doc, depth + 1, out);
      }
      if (el.shadowRoot) scan(el.shadowRoot, depth + 1, out);
    }
  }

  function isRealMedia(v) {
    try {
      if (isFinite(v.duration) && v.duration > 0) return true;
      if (v.videoWidth > 0 && v.videoHeight > 0) return true;
      if (v.readyState >= 2) return true;
      return false;
    } catch (e) { return false; }
  }

  function findVideo() {
    const found = [];
    scan(document, 0, found);
    for (const r of roots) { try { scan(r.root, 1, found); } catch (e) {} }
    const real = found.filter(isRealMedia);
    let best = null, bestDur = -1;
    for (const v of real) {
      const d = isFinite(v.duration) ? v.duration : -1;
      if (d > bestDur) { bestDur = d; best = v; }
    }
    findVideo._shells = found.length - real.length;
    return best;
  }

  function iframeInfo() {
    const out = [];
    const walk = (root, depth) => {
      if (depth > 6) return;
      let list;
      try { list = root.querySelectorAll('iframe'); } catch (e) { return; }
      for (const f of list) {
        let ok = false, err = '', vids = -1, src = '';
        try { src = f.src || f.getAttribute('src') || '(无 src)'; } catch (e) {}
        try {
          const d = f.contentDocument;
          ok = !!d;
          if (d) vids = d.querySelectorAll('video').length;
        } catch (e) { err = String(e.message || e).slice(0, 60); }
        out.push({ src: String(src).slice(0, 70), 能访问: ok, 里面video数: vids, 错误: err || undefined });
        if (ok) { try { walk(f.contentDocument, depth + 1); } catch (e) {} }
      }
    };
    walk(document, 0);
    for (const r of roots) { try { walk(r.root, 1); } catch (e) {} }
    return out;
  }
  window.__reFindVideo = findVideo;

  function inspectRoots() {
    const out = [];
    for (const r of roots) {
      let kids = [], canvases = [];
      try {
        kids = [...r.root.children].map(e => e.tagName.toLowerCase() +
               (e.className ? '.' + String(e.className).split(' ')[0] : '')).slice(0, 8);
        canvases = [...r.root.querySelectorAll('canvas')].map(c =>
          c.width + 'x' + c.height + '(css ' + Math.round(c.getBoundingClientRect().width) + ')');
      } catch (e) {}
      out.push({ 宿主: (r.host.tagName || '') + (r.host.className ? '.' + String(r.host.className).split(' ')[0] : ''),
                 模式: r.mode, 子元素: kids, 内含canvas: canvases });
    }
    return out;
  }

  function allCanvases() {
    const seen = [];
    const scan = (root, where) => {
      let list = [];
      try { list = root.querySelectorAll('canvas'); } catch (e) { return; }
      for (const c of list) {
        const b = c.getBoundingClientRect();
        seen.push({ 位置: where, 画布: c.width + 'x' + c.height,
                    屏幕上: Math.round(b.width) + 'x' + Math.round(b.height),
                    可见: c.offsetParent !== null });
      }
    };
    scan(document, '主文档');
    roots.forEach((r, i) => scan(r.root, 'shadowRoot#' + i));
    return seen;
  }

  function report(tag) {
    const where = (window.top === window ? '顶层' : 'iframe');
    let closed = 0, open = 0;
    for (const r of roots) (r.mode === 'closed' ? closed++ : open++);
    const v = findVideo();
    const info = {
      所在frame: where + ' · ' + String(location.href).slice(0, 70),
      捕获到的shadowRoot: roots.length,
      其中闭合的: closed,
      开放的: open,
      找到video: !!v,
      video时长: v && isFinite(v.duration) ? +v.duration.toFixed(2) : null,
      video当前位置: v && isFinite(v.currentTime) ? +v.currentTime.toFixed(3) : null,
      能读到画面尺寸: v ? (v.videoWidth + 'x' + v.videoHeight) : null,
      空壳video数: findVideo._shells || 0,
      shadowRoot内容: inspectRoots(),
      全部canvas: allCanvases(),
      主文档video数: (function () { try { return document.querySelectorAll('video').length; } catch (e) { return -1; } })(),
      iframe情况: iframeInfo(),
    };
    window.__reShadowReport = info;
    console.log('[RE shadow 探测 · ' + where + ' · ' + tag + ']', JSON.stringify(info, null, 2));
    if (v) {
      console.log('[RE shadow 探测] 找到真 video。下一步验证它能不能被控制：');
      console.log('   __reFindVideo().currentTime          // 读当前位置');
      console.log('   __reFindVideo().currentTime = 600    // 跳到 10:00，看画面动没动');
      console.log('   __reFindVideo().playbackRate = 2     // 改倍速，看是否生效');
    } else {
      console.log('[RE shadow 探测 · ' + where + '] 没找到 video。' +
                  (window.top === window
                    ? '顶层页面找不到是正常的 —— 真正的 video 在播放器 iframe 里，看那一份日志。'
                    : '这是播放器 iframe 内部。这里都找不到 video 的话，说明画面不是用 <video> 渲染的。'));
    }
  }


  const IS_TOP = (window.top === window);
  function findTopFakeVideo() {
    try {
      const el = document.querySelector('fake-iframe-video');
      if (el && typeof el.currentTime === 'number' && isFinite(el.currentTime)) return el;
    } catch (e) {}
    return null;
  }
  function findFakeVideo() {
    if (IS_TOP) return findTopFakeVideo();
    for (const r of roots) {
      try { if (r.host && r.host.tagName === 'FAKE-VIDEO') return r.host; } catch (e) {}
    }
    try {
      for (const el of document.querySelectorAll('*')) {
        if (el.tagName && el.tagName.indexOf('-') > 0 &&
            typeof el.currentTime === 'number' && isFinite(el.duration)) return el;
      }
    } catch (e) {}
    return null;
  }

  const TAG = '__reFakeVideoBridge';
  let fv = null, pushTimer = null;

  function pushState() {
    if (!fv) { fv = findFakeVideo(); if (!fv) return; }
    let st;
    try {
      st = { t: fv.currentTime, d: fv.duration, p: !!fv.paused,
             r: fv.playbackRate, at: performance.now() };
    } catch (e) { return; }
    if (!isFinite(st.t)) return;
    if (IS_TOP) {
      try { window.postMessage({ [TAG]: 1, kind: 'state', state: st, top: 1 }, location.origin); } catch (e) {}
      return;
    }
    try { parent.postMessage({ [TAG]: 1, kind: 'state', state: st }, '*'); } catch (e) {}
    try { if (top !== parent) top.postMessage({ [TAG]: 1, kind: 'state', state: st }, '*'); } catch (e) {}
  }

  let topTries = 0;
  function startBridge() {
    if (pushTimer) return;
    if (IS_TOP) {
      if (!findTopFakeVideo()) { topTries++; setTimeout(startBridge, 1000); return; }
    }
    pushTimer = setInterval(pushState, 100);
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d[TAG] !== 1 || d.kind !== 'cmd') return;
      if (IS_TOP && (e.source !== window || e.origin !== location.origin)) return;
      if (!fv) { fv = findFakeVideo(); if (!fv) return; }
      try {
        switch (d.cmd) {
          case 'seek':  fv.currentTime = d.arg; break;
          case 'play':  fv.play && fv.play(); break;
          case 'pause': fv.pause && fv.pause(); break;
          case 'rate':  fv.playbackRate = d.arg; break;
        }
      } catch (err) {  }
      pushState();
    });
    try {
      if (localStorage.getItem('re_debug_shadow') === '1')
        console.log('[RE 桥] 已在播放器 iframe 内启动,向顶层推送状态');
    } catch (e) {}
  }
  setTimeout(startBridge, 1500);
  setTimeout(startBridge, 5000);

  window.__reShadowReport2 = () => report('手动');
  let autoReport = false;
  try { autoReport = localStorage.getItem('re_debug_shadow') === '1'; } catch (e) {}
  if (autoReport) {
    setTimeout(() => report('3秒'), 3000);
    setTimeout(() => report('8秒'), 8000);
  }
})();
