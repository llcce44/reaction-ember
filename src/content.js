(function () {
  'use strict';

  const A = window.__ReactionSyncAdapter;
  if (!A) return;

  if (window.__ReactionSyncInjected) return;
  window.__ReactionSyncInjected = true;

  const MAX_DRIFT = 0.30;
  const SOFT_DRIFT = 0.15;
  const SEEK_DRIFT = 0.60;
  function noRateTrim(v) { return !!(v && v.__noRateTrim) || A.name === 'wetv'; }
  const STORAGE_KEY = 'rs_session';

  let mode = 'idle';
  let events = [];
  let mediaRecorder = null;
  let audioChunks = [];

  let priorSegments = [];
  let lastSavedAt = 0;
  let priorAudioMissing = false;
  let recTimer = null;
  let priorTotalDur = 0;
  let lastAudioBlob = null;

  let TEST_HOOKS = false, TEST_LABELS = null;
  try {
    chrome.storage.local.get(['re_test_hooks', 're_test_labels'], r => { TEST_HOOKS = !!(r && r.re_test_hooks); TEST_LABELS = (r && r.re_test_labels) || null; });
    chrome.storage.onChanged.addListener((ch, area) => { if (area !== 'local') return; if (ch.re_test_hooks) TEST_HOOKS = !!ch.re_test_hooks.newValue; if (ch.re_test_labels) TEST_LABELS = ch.re_test_labels.newValue || null; });
  } catch (e) {}
  const testLabel = l => (TEST_HOOKS && TEST_LABELS && l && TEST_LABELS[l]) || l;
  let recAnchorPerf = 0;
  let recBaseSec = 0;

  let playOffset = 0;
  let fileBV = '';
  let playStartBV = '';
  let evIdx = 0;
  let rafId = null;
  let playTimer = null;
  let frozenAt = null;
  async function fetchAudioBytes(url) {
    if (url.startsWith('blob:')) {
      const r = await fetch(url);
      return await r.arrayBuffer();
    }
    try {
      const r = await fetch(url);
      if (r.ok) return await r.arrayBuffer();
      throw new Error('HTTP ' + r.status);
    } catch (e) {
      const resp = await chrome.runtime.sendMessage({ cmd: 'fetchAudioB64', url }).catch(()=>{});
      if (resp && resp.ok && resp.b64) return base64ToArrayBuffer(resp.b64);
      throw new Error((resp && resp.error) || ovT('cs_fetchAudioFail', '抓取音频失败'));
    }
  }

  const Audio2 = {
    ctx: null,
    gain: null,
    volume: 1,
    buffer: null,
    source: null,
    startCtxTime: 0,
    startOffset: 0,
    playing: false,
    ready: false,
    duration: 0,

    async load(segments, onProgress) {
      let ctx;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noAudioCtx', '当前浏览器/页面不支持音频解码(AudioContext 不可用)。') }); this.ready = false; return false; }
        if (!this.ctx) { this.ctx = new AC(); try { const p = await loadAudioPrefs(); if (p.outId) await applyOutputSink(this.ctx, p.outId); } catch (e) {} }
        ctx = this.ctx;
        if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
      } catch (e) {
        notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_audioCtxFail', '音频上下文创建失败:') + (e && e.message || e) });
        this.ready = false; return false;
      }
      const buffers = [];
      let total = 0, sr = 0, ch = 1;
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        if (!s.audio || !/^(https?|blob):/.test(s.audio)) { buffers.push(null); continue; }
        try {
          if (!ctx || ctx.state === 'closed') { console.log('[Reaction Ember] 音频上下文已关闭,中止解码'); return false; }
          const arr = await fetchAudioBytes(s.audio);
          const buf = await ctx.decodeAudioData(arr);
          buffers.push(buf);
          total += buf.duration; sr = buf.sampleRate; ch = Math.max(ch, buf.numberOfChannels);
          if (onProgress) onProgress(i + 1, segments.length);
        } catch (e) { console.log('[Reaction Ember] 音频段 ' + i + ' 取不到或解不开(多半是页面刷新后临时音频已失效):' + String(e && e.message || e)); buffers.push(null); }
      }
      if (!sr || total <= 0) {
        this.ready = false;
        notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_decodeFail', '音频解码失败,无法复现。可能是音频文件损坏或格式不支持。') });
        return false;
      }
      if (!ctx || ctx.state === 'closed') return false;
      const out = ctx.createBuffer(ch, Math.ceil(total * sr), sr);
      let offset = 0;
      for (const buf of buffers) {
        if (!buf) continue;
        for (let c = 0; c < ch; c++) {
          const src = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1));
          out.getChannelData(c).set(src, Math.floor(offset * sr));
        }
        offset += buf.duration;
      }
      this.buffer = out;
      this.duration = total;
      this.ctx = ctx;
      this.ready = true;
      return true;
    },

    playFrom(offsetSec) {
      if (!this.ready || !this.ctx) return;
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
      this.stopSource();
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      if (!this.gain) { this.gain = this.ctx.createGain(); this.gain.gain.value = this.volume; this.gain.connect(this.ctx.destination); }
      src.connect(this.gain);
      const off = Math.max(0, Math.min(offsetSec, this.duration));
      src.start(0, off);
      this.source = src;
      this.startCtxTime = this.ctx.currentTime;
      this.startOffset = off;
      this.playing = true;
    },
    setVolume(v) {
      this.volume = Math.max(0, Math.min(3, v));
      if (this.gain) { try { this.gain.gain.value = this.volume; } catch (e) {} }
    },
    armGestureResume() {
      if (this._gestureArmed) return;
      this._gestureArmed = true;
      const self = this;
      const handler = () => {
        try { if (self.ctx && self.ctx.state === 'suspended') self.ctx.resume(); } catch (e) {}
      };
      window.addEventListener('pointerdown', handler, true);
      window.addEventListener('keydown', handler, true);
      window.addEventListener('click', handler, true);
      this._gestureHandler = handler;
    },
    stopSource() {
      if (this.source) { try { this.source.stop(); } catch (e) {} try { this.source.disconnect(); } catch (e) {} this.source = null; }
    },
    pause() {
      if (!this.playing) return;
      this._pausedAt = this.currentTime();
      this.stopSource();
      this.playing = false;
    },
    resume() {
      if (this.playing || !this.ready) return;
      this.playFrom(this._pausedAt || 0);
    },
    seek(sec) {
      this._pausedAt = sec;
      if (this.playing) this.playFrom(sec);
    },
    currentTime() {
      if (!this.ready || !this.ctx) return this._pausedAt || 0;
      if (this.playing) return this.startOffset + (this.ctx.currentTime - this.startCtxTime);
      return this._pausedAt || 0;
    },
    teardown() {
      this.stopSource();
      if (this.ctx) { try { this.ctx.close(); } catch (e) {} }
      this.ctx = null; this.gain = null; this.buffer = null; this.ready = false;
      this.playing = false; this._pausedAt = 0; this.duration = 0;
    }
  };
  let playAnchorPerf = 0;
  let playBaseSec = 0;
  let seekPending = false;
  let exactUntil = 0;
  let _lastDbg = 0;
  let _vPlayWanted = null;
  let reactionVolume = 1;
  try { chrome.storage.local.get('ui_reactionVolume', (r) => { if (r && typeof r.ui_reactionVolume === 'number') { reactionVolume = r.ui_reactionVolume; Audio2.volume = reactionVolume; } }); } catch (e) {}
  let onSeekedHandler = null;
  let onEndedHandler = null;
  const SEEK_TIMEOUT = 1000;
  const BUFFER_MAX_WAIT = 6000;
  const FREEZE_MAX_WAIT = 8000;
  const FRAGILE_SEEK_MAX_WAIT = 5000;
  let frozenSince = 0;
  let bufferStallSince = 0;
  let seekDeadline = 0;
  let playSegments = [];
  let playPaused = false;
  let totalDur = 0;
  let hideCtrlPref = false;
  let playingForPreview = false;
  let savedReplay = null;

  function getVideo() { return A.getVideo(); }

  function recClock() {
    if (mode === 'recording') return recBaseSec + (performance.now() - recAnchorPerf) / 1000;
    return recBaseSec;
  }

  function startRecTimer() {
    stopRecTimer();
    recTimer = setInterval(() => {
      notifyPopup({ type: 'recTime', seconds: +(priorTotalDur + recClock()).toFixed(1) });
      if (A.recordAdAsPause && mode === 'recording') {
        const adNow = adActive();
        if (adNow !== recAdWas) {
          recAdWas = adNow;
          const av = getVideo();
          if (av && !av.__isBridge) {
            pushEvent(adNow ? 'pause' : (av.paused ? 'pause' : 'play'), { src: av.currentTime, rate: av.playbackRate || 1 });
            console.log('[Reaction Ember] 录制中' + (adNow ? '广告开始,记为暂停' : '广告结束,恢复记录') + ' @' + av.currentTime.toFixed(2));
          }
        }
      }
      if (mode === 'recording' || mode === 'paused') {
        const nv = getVideo();
        if (nv && nv !== recVideo && !(recVideo && recVideo.__isBridge && recVideo.__alive) && recCurrentPart() === recCurPart) {
          unbindRec(); recVideo = nv; bindRec(nv);
          if (mode === 'recording') {
            pushEvent('seek', { src: nv.currentTime, rate: nv.playbackRate || 1 });
            if (nv.paused) pushEvent('pause');
          }
          console.log('[Reaction Ember] 录制中播放器对象已更换,已重新绑定');
        }
      }
    }, 250);
  }
  function stopRecTimer() {
    if (recTimer) { clearInterval(recTimer); recTimer = null; }
  }

  function saveSession(extra) {
    const data = Object.assign(
      { mode, events, recBaseSec, platform: A.name, videoId: A.getVideoId() },
      extra || {}
    );
    try { chrome.storage.local.set({ [STORAGE_KEY]: data }); } catch (e) {}
  }
  function clearSession() {
    try { chrome.storage.local.remove(STORAGE_KEY); } catch (e) {}
  }
  function loadSessionRecord() {
    return new Promise((res) => {
      try { chrome.storage.local.get(STORAGE_KEY, (r) => res((r && r[STORAGE_KEY]) || null)); } catch (e) { res(null); }
    });
  }

  function fmtExportTime(ms) {
    const d = new Date(ms || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }
  function safeNamePart(v, max) {
    let s = String(v == null ? '' : v).replace(/[\/\\:*?"<>|]/g, '-').replace(/\s+/g, '-');
    if (!s) s = 'unknown';
    return max && s.length > max ? s.slice(0, max) : s;
  }
  function exportName(kind, ext, source, at) {
    const src = source || { platform: A.name, videoId: (typeof A.getVideoId === 'function' ? A.getVideoId() : '') };
    const platform = safeNamePart(src.platform || A.name || 'unknown', 24);
    const vid = safeNamePart(src.videoId || '', 24);
    return `reaction_${platform}_${vid}_${fmtExportTime(at || lastSavedAt)}_${kind}.${ext}`;
  }

  function pushEvent(action, opts) {
    const v = getVideo();
    const src = opts && opts.src != null ? opts.src : (v ? v.currentTime : 0);
    const rate = opts && opts.rate != null ? opts.rate : (v ? v.playbackRate : 1);
    let t = +recClock().toFixed(3);
    if (events.length && t < events[events.length - 1].t) t = events[events.length - 1].t;
    const ev = { t, action, src: +Math.max(0, src).toFixed(3), rate: +rate.toFixed(3) };
    ev.p = (opts && opts.p) || recCurrentPart();
    events.push(ev);
    saveSession();
    notifyPopup({ type: 'event', count: events.length });
  }

  function recCurrentPart() {
    try { return parseInt(new URLSearchParams(location.search).get('p') || '1', 10); }
    catch (e) { return 1; }
  }

  let recVideo = null;
  let recHandlers = {};
  let recAdWas = false;

  function bindRec(v) {
    recHandlers = {
      play:       () => { if (mode === 'recording') pushEvent('play'); },
      pause:      () => { if (mode === 'recording' && !A.isAd()) pushEvent('pause'); },
      seeked:     () => { if (mode === 'recording') pushEvent('seek'); },
      ratechange: () => { if (mode === 'recording') pushEvent('rate'); }
    };
    for (const [e, fn] of Object.entries(recHandlers)) v.addEventListener(e, fn);
  }
  function unbindRec() {
    if (recVideo) for (const [e, fn] of Object.entries(recHandlers)) recVideo.removeEventListener(e, fn);
    recHandlers = {};
  }

  const AD_KEY = 'audioDevices';
  const SILENCE_RMS = 0.003;
  const CHECK_MS = 3000, CHECK_TICK = 100;
  const MIC_HISTORY_MAX = 48;
  let micLevelHistory = [];
  let micStream = null, micTrack = null, micLabel = '', micDeviceId = '';
  let micAudioCtx = null, micSrc = null, micAnalyser = null, micDest = null, micTimer = null;
  let micLastRms = 0;
  let micRecViaGraph = false;
  let micCheckTimer = null, micCheckP = 0, micSilentShown = false;
  const micPorts = new Set();

  function loadAudioPrefs() {
    return new Promise(res => {
      try {
        chrome.storage.local.get([AD_KEY, 'mic_deviceId'], r => {
          const p = Object.assign({}, (r && r[AD_KEY]) || {});
          if (!p.micId && r && r.mic_deviceId) {
            p.micId = r.mic_deviceId;
            try { chrome.storage.local.remove('mic_deviceId'); chrome.storage.local.set({ [AD_KEY]: p }); } catch (e) {}
          }
          res(p);
        });
      } catch (e) { res({}); }
    });
  }
  async function saveAudioPrefs(patch) {
    const p = Object.assign({}, await loadAudioPrefs(), patch);
    try { chrome.storage.local.set({ [AD_KEY]: p }); } catch (e) {}
    return p;
  }
  async function micPermState() {
    try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch (e) { return 'prompt'; }
  }
  async function listAudioDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const map = d => ({ id: d.deviceId, label: testLabel(d.label || ''), group: d.groupId || '' });
    return {
      inputs: all.filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications').map(map),
      outputs: all.filter(d => d.kind === 'audiooutput' && d.deviceId !== 'communications').map(map),
      hasLabels: all.some(d => d.label),
    };
  }
  function micCurrent() {
    let s = {};
    try { s = micTrack ? (micTrack.getSettings() || {}) : {}; } catch (e) {}
    return { id: s.deviceId || micDeviceId || '', group: s.groupId || '', label: micLabel,
             live: !!(micTrack && micTrack.readyState === 'live'),
             sampleRate: s.sampleRate || (micAudioCtx && micAudioCtx.sampleRate) || 0, channels: s.channelCount || 1,
             switchable: micRecViaGraph || (mode !== 'recording' && mode !== 'paused') };
  }

  function ensureMicGraph() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!micAudioCtx || micAudioCtx.state === 'closed') {
        micAudioCtx = new AC();
        micAnalyser = micAudioCtx.createAnalyser(); micAnalyser.fftSize = 1024;
        micDest = micAudioCtx.createMediaStreamDestination();
        micSrc = null;
      }
      if (micAudioCtx.state === 'suspended') { try { micAudioCtx.resume().catch(() => {}); } catch (e) {} }
      if (!micSrc && micStream) { try { micSrc = micAudioCtx.createMediaStreamSource(micStream); micSrc.connect(micAnalyser); micSrc.connect(micDest); } catch (e) { micSrc = null; } }
      return true;
    } catch (e) { return false; }
  }
  function micGraphRunning() { return !!(micAudioCtx && micAudioCtx.state === 'running' && micAnalyser); }

  function adoptMicStream(stream, wantId) {
    const oldStream = micStream, oldSrc = micSrc;
    micStream = stream; micSrc = null;
    micTrack = stream.getAudioTracks()[0] || null;
    micLabel = testLabel((micTrack && micTrack.label) || '');
    micDeviceId = wantId || '';
    if (micTrack) micTrack.onended = () => onMicEnded(stream);
    ensureMicGraph();
    if (oldSrc) { try { oldSrc.disconnect(); } catch (e) {} }
    if (oldStream && oldStream !== stream) { try { oldStream.getTracks().forEach(t => { t.onended = null; t.stop(); }); } catch (e) {} }
  }
  function openMicStream(id) {
    const audio = (id && id !== 'default') ? { deviceId: { exact: id } } : true;
    return navigator.mediaDevices.getUserMedia({ audio });
  }
  async function openMic(prefId) {
    let stream = null, usedId = prefId || '';
    if (prefId) {
      try { stream = await openMicStream(prefId); }
      catch (e) {
        console.log('[Reaction Ember] 指定麦克风不可用,改用系统默认:' + String(e && e.name || e));
        notifyPopup({ type: 'micFallback' });
        usedId = '';
        saveAudioPrefs({ micId: '', micLabel: '' });
      }
    }
    if (!stream) stream = await openMicStream('');
    adoptMicStream(stream, usedId);
    return stream;
  }
  function releaseMic() {
    stopMicTimer();
    if (micSrc) { try { micSrc.disconnect(); } catch (e) {} micSrc = null; }
    if (micStream) { try { micStream.getTracks().forEach(t => { t.onended = null; t.stop(); }); } catch (e) {} }
    micStream = null; micTrack = null;
    if (micAudioCtx) { try { micAudioCtx.close(); } catch (e) {} }
    micAudioCtx = null; micAnalyser = null; micDest = null;
  }
  function onMicEnded(stream) {
    if (stream !== micStream) return;
    const label = micLabel;
    micTrack = null;
    if (mode === 'recording') pauseRecording();
    notifyPopup({ type: 'micEnded', label });
  }

  function startMicTimer() {
    if (micTimer) return;
    const buf = new Float32Array(1024);
    micTimer = setInterval(() => {
      if (!micAnalyser) return;
      let rms = 0;
      try {
        micAnalyser.getFloatTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        rms = Math.sqrt(sum / buf.length);
      } catch (e) {}
      if (!micTrack || micTrack.readyState !== 'live') rms = 0;
      micLastRms = rms;
      const level = (mode === 'paused') ? 0 : Math.min(1, rms * 2.2);
      if (mode === 'recording' || mode === 'paused') {
        micLevelHistory.push(level);
        if (micLevelHistory.length > MIC_HISTORY_MAX) micLevelHistory.shift();
        notifyPopup({ type: 'micLevel', level, rms });
        if (micSilentShown && rms >= SILENCE_RMS) { micSilentShown = false; notifyPopup({ type: 'micOk' }); }
      } else {
        for (const p of micPorts) { try { p.postMessage({ type: 'micLevel', rms }); } catch (e) {} }
      }
    }, 60);
  }
  function stopMicTimer() { if (micTimer) { clearInterval(micTimer); micTimer = null; } micLastRms = 0; }

  function startSilenceCheck() {
    stopSilenceCheck();
    micSilentShown = false;
    if (!micGraphRunning()) return;
    micCheckP = 0;
    let lastT = performance.now();
    micCheckTimer = setInterval(() => {
      const now = performance.now();
      if (mode !== 'recording') { lastT = now; return; }
      micCheckP = Math.min(1, micCheckP + (now - lastT) / CHECK_MS); lastT = now;
      if (micCheckP >= 0.1 && micLastRms >= SILENCE_RMS) { stopSilenceCheck(); notifyPopup({ type: 'micCheck', heard: true }); return; }
      notifyPopup({ type: 'micCheck', p: micCheckP });
      if (micCheckP >= 1) { stopSilenceCheck(); micSilentShown = true; notifyPopup({ type: 'micSilent', label: micLabel }); }
    }, CHECK_TICK);
  }
  function stopSilenceCheck() { if (micCheckTimer) { clearInterval(micCheckTimer); micCheckTimer = null; } micCheckP = 0; }

  async function startMic() {
    try {
      if (!micTrack || micTrack.readyState !== 'live') await openMic((await loadAudioPrefs()).micId);
      ensureMicGraph();
      if (micAudioCtx && micAudioCtx.state !== 'running') { try { await Promise.race([micAudioCtx.resume(), new Promise(r => setTimeout(r, 300))]); } catch (e) {} }
      micRecViaGraph = micGraphRunning() && !!micDest && !!micSrc;
      mediaRecorder = new MediaRecorder(micRecViaGraph ? micDest.stream : micStream);
      audioChunks = [];
      mediaRecorder.ondataavailable = e => { if (e.data.size) audioChunks.push(e.data); };
      mediaRecorder.start();
      micLevelHistory = [];
      startMicTimer();
      startSilenceCheck();
    } catch (e) { console.log('[Reaction Ember] 麦克风不可用,仅录操作不录声音:' + String(e && e.message || e)); }
  }
  function stopMicForRecording() {
    stopSilenceCheck(); micSilentShown = false;
    micRecViaGraph = false;
    if (!micPorts.size) releaseMic();
  }

  async function switchMic(id) {
    const rec = (mode === 'recording' || mode === 'paused');
    const save = { micId: (id && id !== 'default') ? id : '', micLabel: '' };
    if (rec && !micRecViaGraph) return { ok: false, reason: 'noGraph' };
    if (!rec && !micPorts.size) { await saveAudioPrefs(save); return { ok: true, current: null }; }
    try {
      const stream = await openMicStream(id);
      adoptMicStream(stream, save.micId);
      startMicTimer();
      save.micLabel = micLabel;
      await saveAudioPrefs(save);
      if (mode === 'recording') startSilenceCheck();
      return { ok: true, current: micCurrent() };
    } catch (e) { return { ok: false, reason: String(e && e.name || e) }; }
  }

  async function micMonitorStart() {
    if (mode === 'recording' || mode === 'paused') return;
    try {
      if (!micTrack || micTrack.readyState !== 'live') {
        if ((await micPermState()) !== 'granted') return;
        await openMic((await loadAudioPrefs()).micId);
      }
      ensureMicGraph(); startMicTimer();
    } catch (e) { console.log('[Reaction Ember] 试音打不开麦克风:' + String(e && e.name || e)); }
  }
  function micMonitorStop() {
    if (micPorts.size) return;
    if (mode === 'recording' || mode === 'paused') return;
    releaseMic();
  }
  try {
    chrome.runtime.onConnect.addListener(port => {
      if (port.name !== 're-mic') return;
      micPorts.add(port);
      port.onDisconnect.addListener(() => { micPorts.delete(port); micMonitorStop(); });
      micMonitorStart();
    });
  } catch (e) {}
  try {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      notifyPopup({ type: 'devicesChanged' });
      if (micPorts.size && mode !== 'recording' && mode !== 'paused' && (!micTrack || micTrack.readyState !== 'live')) micMonitorStart();
    });
  } catch (e) {}
  try {
    navigator.permissions.query({ name: 'microphone' }).then(st => {
      st.onchange = () => { notifyPopup({ type: 'micPerm', state: st.state }); if (st.state === 'granted' && micPorts.size) micMonitorStart(); };
    }).catch(() => {});
  } catch (e) {}

  async function applyOutputSink(ctx, id) {
    if (!ctx || typeof ctx.setSinkId !== 'function') return false;
    try { await ctx.setSinkId((id && id !== 'default') ? id : ''); return true; }
    catch (e) { console.log('[Reaction Ember] 切换输出设备失败:' + String(e && e.message || e)); return false; }
  }
  async function playTestTone(id) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return { ok: false, reason: 'noAC' };
    const ctx = new AC();
    if (ctx.state === 'suspended') { try { await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 300))]); } catch (e) {} }
    if (ctx.state !== 'running') { try { ctx.close(); } catch (e) {} return { ok: false, reason: 'suspended' }; }
    if (id && id !== 'default') {
      if (typeof ctx.setSinkId !== 'function') { try { ctx.close(); } catch (e) {} return { ok: false, reason: 'unsupported' }; }
      try { await ctx.setSinkId(id); } catch (e) { try { ctx.close(); } catch (e2) {} return { ok: false, reason: String(e && e.message || e) }; }
    }
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.start(t); o.stop(t + 0.42); o.onended = () => { try { ctx.close(); } catch (e) {} };
    return { ok: true };
  }

  function whenReady(v, cb) {
    if (v.readyState >= 2 && v.currentTime >= 0) cb();
    else v.addEventListener('loadeddata', cb, { once: true });
  }

  function waitForVideo(timeoutMs) {
    return new Promise((resolve) => {
      const v0 = getVideo();
      if (v0) return resolve(v0);
      const deadline = performance.now() + (timeoutMs || 8000);
      const timer = setInterval(() => {
        const v = getVideo();
        if (v) { clearInterval(timer); resolve(v); }
        else if (performance.now() > deadline) { clearInterval(timer); resolve(null); }
      }, 300);
    });
  }

  async function startRecording() {
    if (playingForPreview) stopPlayback();
    notifyPopup({ type: 'loading', on: true, text: ovT('cs_detecting', '正在检测视频…') });
    const v = await waitForVideo(8000);
    notifyPopup({ type: 'loading', on: false });
    if (!v) {
      const anyVideo = document.querySelector('video') || deepFindVideoSafe();
      const hasWasmKernel = !!document.querySelector('fake-iframe-video, [wasmloglevel]');
      if (!anyVideo && hasWasmKernel) {
        notifyPopup({ type: 'exportDone', ok: false,
          msg: ovT('cs_noProgress', '无法读取此播放器的进度信息。请确认视频已开始播放、控制栏可见后重试。若一直不行,腾讯视频的内容也可以改用 WeTV(wetv.vip)录制。') });
      } else {
        notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noVideoRec', '未检测到视频。请确认视频已开始播放后重试。') });
      }
      return;
    }
    await startMic();
    events = [];
    priorSegments = [];
    priorAudioMissing = false;
    priorTotalDur = 0;
    recBaseSec = 0;
    recAnchorPerf = performance.now();
    recVideo = v;
    recAdWas = (A.recordAdAsPause && adActive()) ? true : false;
    mode = 'recording'; startRecTimer();
    bindRec(v);
    startPartWatch();
    whenReady(v, () => pushEvent(v.paused ? 'pause' : 'play'));
    saveSession();
    notifyPopup({ type: 'mode', mode });
  }

  let recCurPart = 1;
  let recPartTimer = null;
  function startPartWatch() {
    recCurPart = recCurrentPart();
    if (recPartTimer) clearInterval(recPartTimer);
    recPartTimer = setInterval(() => {
      if (mode !== 'recording') return;
      const p = recCurrentPart();
      if (p !== recCurPart) {
        recCurPart = p;
        const nv = getVideo();
        if (nv) { recVideo = nv; bindRec(nv); }
        pushEvent('switch', { p, src: nv ? nv.currentTime : 0, rate: nv ? nv.playbackRate : 1 });
      }
    }, 500);
  }
  function stopPartWatch() {
    if (recPartTimer) { clearInterval(recPartTimer); recPartTimer = null; }
  }

  function pauseRecording() {
    if (mode !== 'recording') return;
    pushEvent('pause');
    recBaseSec = recClock();
    mode = 'paused'; stopRecTimer();
    stopPartWatch();
    unbindRec();
    if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.pause();
    saveSession();
    notifyPopup({ type: 'mode', mode });
  }

  async function resumeRecording() {
    if (mode !== 'paused') return;
    const v = getVideo();
    if (!v) { alert(ovT('cs_noVideoEl', '未找到视频元素')); return; }
    if (!micTrack || micTrack.readyState !== 'live') {
      try { await openMic((await loadAudioPrefs()).micId); startMicTimer(); }
      catch (e) { notifyPopup({ type: 'micEnded', label: micLabel }); return; }
      if (mode !== 'paused') return;
    }
    recVideo = v;
    recAnchorPerf = performance.now();
    mode = 'recording'; startRecTimer();
    bindRec(v);
    startPartWatch();
    if (mediaRecorder && mediaRecorder.state === 'paused') mediaRecorder.resume();
    whenReady(v, () => pushEvent(v.paused ? 'pause' : 'play'));
    saveSession();
    notifyPopup({ type: 'mode', mode });
  }

  async function resumeFromImport(payload) {
    const v = getVideo();
    if (!v) { alert(ovT('cs_noVideoEl', '未找到视频元素')); return; }
    const segs = normalizeSegments(payload);
    if (!segs.length) { alert(ovT('cs_noSegToResume', '导入的内容没有可接续的段')); return; }
    if (playingForPreview) stopPlayback();
    try { const c = await checkAudio(payload); priorAudioMissing = c.total > 0 && c.missing > 0; }
    catch (e) { priorAudioMissing = !segs.some(sg => sg && (sg.audio || sg.audioBytes || sg.audioBlobUrl)); }
    await startMic();
    priorSegments = segs.slice();
    priorTotalDur = segs.reduce((sum, s) => sum + (s.audioDuration ||
      (s.events && s.events.length ? s.events[s.events.length - 1].t : 0)), 0);
    events = [];
    recBaseSec = 0;
    recAnchorPerf = performance.now();
    recVideo = v;
    mode = 'recording'; startRecTimer();
    bindRec(v);
    whenReady(v, () => pushEvent(v.paused ? 'pause' : 'play'));
    saveSession();
    notifyPopup({ type: 'mode', mode, segCount: priorSegments.length });
  }

  function normalizeSegments(payload) {
    if (!payload) return [];
    if (Array.isArray(payload.segments)) return payload.segments;
    if (Array.isArray(payload.events)) {
      return [{ audio: payload.audio || null,
                audioDuration: payload.duration || (payload.events.length ? payload.events[payload.events.length - 1].t : 0),
                events: payload.events }];
    }
    return [];
  }

  function stopRecording() {
    if (mode !== 'recording' && mode !== 'paused') return;
    if (mode === 'recording') pushEvent(getVideo() && getVideo().paused ? 'pause' : 'play');
    stopPartWatch();
    stopSilenceCheck();
    const wallDur = recClock();
    mode = 'idle';
    stopRecTimer();
    unbindRec();

    const finalize = (audioUrl, audioDuration) => {
      priorSegments.push({
        audio: audioUrl || null,
        audioDuration: audioDuration || (events.length ? events[events.length - 1].t : 0),
        events: events.slice()
      });

      const payload = {
        source: { platform: A.name, videoId: A.getVideoId(),
          slug: (typeof A.getSlug === 'function' ? (A.getSlug() || '') : ''),
          note: 'videoId is only a hint; any copy at least as long as the largest src can be replayed, use offset to align.' },
        offset: 0,
        segments: priorSegments.map(s => ({
          audio: s.audio || '<fill in the URL after uploading this audio>',
          audioDuration: +(s.audioDuration || 0).toFixed(3),
          events: s.events
        }))
      };
      lastSavedAt = Date.now();
      saveSession({ payload, priorSegments, savedAt: lastSavedAt });
      const segNo = priorSegments.length;
      notifyPopup({ type: 'recorded', payload, audioMissing: priorAudioMissing,
                    downloadUrl: audioUrl || null, segNo,
                    filename: exportName('seg' + segNo, 'webm', payload.source, lastSavedAt) });
      notifyPopup({ type: 'mode', mode });
    };

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.onstop = () => {
        const blob = new Blob(audioChunks, { type: 'audio/webm' });
        lastAudioBlob = blob;
        const url = URL.createObjectURL(blob);
        measureAudioDuration(url, wallDur, (d) => finalize(url, d));
      };
      mediaRecorder.stop();
    } else {
      finalize(null, wallDur);
    }
    stopMicForRecording();
  }

  function downloadSegmentAudio(segNo) {
    const all = (!segNo || segNo < 1);
    const list = all ? priorSegments : [priorSegments[segNo - 1]];
    let delay = 0, downloaded = 0;
    list.forEach((s, i) => {
      if (!s || !s.audio) return;
      const idx = all ? (i + 1) : segNo;
      const url = s.audio;
      setTimeout(() => {
        const a = document.createElement('a');
        a.href = url;
        a.download = exportName('seg' + idx, 'webm', null, lastSavedAt);
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, delay);
      delay += 400;
      downloaded++;
    });
    notifyPopup({ type: 'downloaded', count: downloaded });
  }

  async function ve_build(audioBlob, onProg) {
    const X = window.__reVideoExport;
    if (!X) throw new Error(ovT('ve_needReload', '导出视频的组件没有加载。请刷新本页面后重试。'));
    const st = await new Promise(res => { try { chrome.storage.local.get(['rs_videoCard', 'rs_videoCover'], r => res(r || {})); } catch (e) { res({}); } });
    const lang = (window.i18n && typeof window.i18n.getLang === 'function') ? window.i18n.getLang() : 'zh';
    const canvas = await X.makeFrameCanvas({ card: st.rs_videoCard || 'bi', cover: st.rs_videoCover || null, lang });
    const bytes = new Uint8Array(await audioBlob.arrayBuffer());
    if (X.fastSupported() && isWebmBytes(bytes)) {
      try {
        return await X.buildStillVideo(bytes, canvas, (p) => onProg(20 + Math.round(p * 0.75), ovT('ve_muxing', '封装视频…')));
      } catch (e) {
        console.log('[Reaction Ember] 快速导出视频失败,退回实时合成:' + String(e && e.message || e));
      }
    }
    const rtText = ovT('ve_realtime', '正在实时合成视频:需要和录音一样长的时间,请保持本页面在前台、不要关闭…');
    onProg(0, rtText);
    return await X.buildStillVideoRealtime(audioBlob, canvas, (p) => onProg(p, rtText));
  }

  async function exportVideo() {
    const rec = await loadSessionRecord();
    const stored = rec && rec.payload;
    const savedAt = (rec && rec.savedAt) || lastSavedAt;
    const basePayload = stored || (priorSegments.length ? {
      source: { platform: A.name, videoId: A.getVideoId(), slug: (typeof A.getSlug === 'function' ? (A.getSlug() || '') : '') }, offset: 0,
      segments: priorSegments.map(s => ({ audio: s.audio, audioDuration: s.audioDuration, events: s.events }))
    } : null);
    const segs = basePayload ? normalizeSegments(basePayload) : null;
    if (!segs || !segs.length) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('ve_noAudio', '没有可导出的录音') }); return; }
    const onProg = (pct, text) => notifyPopup({ type: 'exportProgress', pct, text });
    try {
      onProg(0, ovT('ve_fetching', '取回音频…'));
      const parts = [];
      for (let i = 0; i < segs.length; i++) {
        const u = segs[i].audio;
        if (!u || !/^(https?|blob):/.test(u)) continue;
        try { const resp = await fetch(u); parts.push(await resp.blob()); } catch (e) {}
        onProg(Math.round(((i + 1) / segs.length) * 20), ovT('ve_fetching', '取回音频…'));
      }
      if (!parts.length) { onProg(0, ''); notifyPopup({ type: 'exportDone', ok: false, msg: ovT('ve_audioGone', ovT('cs_noUsableAudio', '没有可用音频(临时音频可能已失效)')) }); return; }
      const audioBlob = await joinWebmParts(parts);
      const r = await ve_build(audioBlob, onProg);
      ed_download(r.blob, exportName('video', 'webm', basePayload.source, savedAt));
      onProg(100, ovT('ve_finish', '完成'));
      notifyPopup({ type: 'exportDone', ok: true, msg: ovT('ve_done', '已导出视频(webm)。可直接上传到 YouTube / B站 作为 reaction 视频,不需要转格式。') });
    } catch (e) {
      notifyPopup({ type: 'exportDone', ok: false, msg: ovT('ve_fail', '导出视频失败:') + String(e && e.message || e) });
    }
  }

  function measureAudioDuration(url, fallback, cb) {
    const probe = new Audio();
    probe.preload = 'metadata';
    let done = false;
    const finish = (d) => {
      if (done) return; done = true;
      let best = (isFinite(d) && d > 0) ? d : 0;
      best = Math.max(best, fallback || 0) + 0.15;
      cb(best);
    };
    probe.addEventListener('loadedmetadata', () => {
      if (isFinite(probe.duration) && probe.duration > 0) {
        finish(probe.duration);
      } else {
        const onSeeked = () => {
          probe.removeEventListener('seeked', onSeeked);
          finish(probe.currentTime);
        };
        probe.addEventListener('seeked', onSeeked);
        try { probe.currentTime = 1e7; } catch (e) { finish(NaN); }
      }
    });
    probe.addEventListener('error', () => finish(NaN));
    setTimeout(() => finish(NaN), 2500);
    probe.src = url;
  }

  function resetAll() {
    if (mode === 'recording' || mode === 'paused') {
      unbindRec();
      if (mediaRecorder && mediaRecorder.state !== 'inactive') { try { mediaRecorder.stop(); } catch (e) {} }
    }
    if (mode === 'playing') stopPlayback();
    mode = 'idle';
    events = [];
    priorSegments = [];
    priorTotalDur = 0;
    recBaseSec = 0;
    mediaRecorder = null;
    audioChunks = [];
    stopMicForRecording();
    clearSession();
    notifyPopup({ type: 'reset' });
    notifyPopup({ type: 'mode', mode });
  }

  function masterClock() {
    if (playPaused) return playBaseSec;
    if (frozenAt !== null) return playBaseSec;
    return playBaseSec + (performance.now() - playAnchorPerf) / 1000;
  }

  function expectedSrc(clock) {
    if (!events.length) return 0;
    let prev = events[0];
    let paused = false;
    for (let i = 0; i < events.length; i++) {
      if (events[i].t > clock) break;
      prev = events[i];
      paused = (prev.action === 'pause');
    }
    let pos = prev.src;
    if (!paused) pos += (clock - prev.t) * (prev.rate || 1);
    return Math.max(0, pos + playOffset);
  }

  function partExpectedAt(evs, clock) {
    if (!evs || !evs.length) return 1;
    let p = evs[0].p != null ? evs[0].p : 1;
    for (let i = 0; i < evs.length; i++) {
      if (evs[i].t > clock) break;
      if (evs[i].p != null) p = evs[i].p;
    }
    return p || 1;
  }
  function partsInLog(evs) {
    const set = new Set();
    for (const e of (evs || [])) if (e.p != null) set.add(e.p);
    if (!set.size) set.add(1);
    return set;
  }
  let _partSwitching = false;
  let _lastWantP = null;
  let _partNoticeShown = false;
  let _partMissingNotified = false;
  function partDrive(evs, clock, logBV, total, endOnBVChange) {
    if (!A.parseId || !A.getVideoId || !A.switchToPart) return 'ok';
    const cur = A.parseId(A.getVideoId());
    const myBV = A.parseId(logBV || '').bv;

    if (endOnBVChange && myBV && cur.bv && cur.bv !== myBV) return 'end';
    if (clock > total + 0.3) return 'ok';

    const availParts = (A.partCount ? A.partCount() : 1);
    if (availParts <= 1) {
      if (!_partMissingNotified && partsInLog(evs).size > 1) {
        _partMissingNotified = true;
        notifyPersist({ key: 'notice_singleVideo' });
      }
      return 'ok';
    }

    const wantP = partExpectedAt(evs, clock);

    if (wantP > availParts) {
      if (!_partMissingNotified) {
        _partMissingNotified = true;
        notifyPersist({ key: 'notice_missingPart', vars: { wantP, availParts } });
      }
      return 'ok';
    }

    if (cur.p === wantP) {
      _lastWantP = wantP;
      _partNoticeShown = false;
      return 'ok';
    }

    if (_lastWantP !== null && wantP !== _lastWantP) {
      _lastWantP = wantP;
      if (!_partSwitching) {
        _partSwitching = true;
        const ok = A.switchToPart(wantP);
        setTimeout(() => { _partSwitching = false; }, 800);
        if (ok) return 'switching';
        return 'ok';
      }
      return 'switching';
    }

    _lastWantP = wantP;
    const parts = partsInLog(evs);
    if (!parts.has(cur.p)) {
      if (endOnBVChange) return 'end';
    }
    if (!_partNoticeShown) {
      _partNoticeShown = true;
      notifyPersist({ key: 'notice_pulledBack' });
    }
    if (!_partSwitching) {
      _partSwitching = true;
      const ok = A.switchToPart(wantP);
      setTimeout(() => { _partSwitching = false; }, 800);
      if (ok) return 'switching';
      return 'ok';
    }
    return 'switching';
  }
  function resetPartState() { _partSwitching = false; _lastWantP = null; _partNoticeShown = false; _partMissingNotified = false; }

  function notifyPersist(notice) {
    notifyPopup({ type: 'topNotice', notice });
    try { chrome.storage.local.set({ rs_pendingNotice: notice }); } catch (e) {}
  }

  function expectedRate(clock) {
    if (!events.length) return 1;
    let rate = events[0].rate || 1;
    for (let i = 0; i < events.length; i++) {
      if (events[i].t > clock) break;
      if (events[i].rate != null) rate = events[i].rate;
    }
    return rate || 1;
  }

  function isPausedSeg(clock) {
    let paused = false;
    for (let i = 0; i < events.length; i++) {
      if (events[i].t > clock) break;
      const a = events[i].action;
      if (a === 'pause') paused = true;
      else if (a === 'play' || a === 'seek') paused = false;
    }
    return paused;
  }

  function needsUiSeek(v, target) {
    return v && (v.currentTime - target > 0.5) && A && A.progressBarSelector && !uiSeekBusy;
  }

  async function applyEvent(ev) {
    const v = getVideo();
    if (!v) return;
    const target = Math.max(0, ev.src + playOffset);
    if (ev.rate != null && Math.abs(v.playbackRate - ev.rate) > 0.01) v.playbackRate = ev.rate;
    const needJump = Math.abs(v.currentTime - target) > 0.3;
    const ui = needsUiSeek(v, target);
    if (!ui) {
      switch (ev.action) {
        case 'play':
          if (needJump) { armSeek(); try { v.currentTime = target; } catch (e) {} }
          v.play();
          break;
        case 'pause':
          try { v.currentTime = target; } catch (e) {}
          v.pause();
          break;
        case 'seek':  armSeek(); try { v.currentTime = target; } catch (e) {} break;
      }
      return;
    }
    switch (ev.action) {
      case 'play':
        if (needJump) { armSeek(); await seekTo(v, target); }
        v.play();
        break;
      case 'pause':
        await seekTo(v, target); v.pause();
        break;
      case 'seek':
        armSeek(); await seekTo(v, target);
        break;
      case 'rate':
        break;
    }
  }

  function armSeek() {
    seekPending = true;
    seekDeadline = performance.now() + SEEK_TIMEOUT;
  }

  async function startPlayback(payload) {
    try { window.__reDebugReplay = localStorage.getItem('re_debug_replay') === '1'; } catch (e) {}
    console.log('[RE复现] 开始。诊断日志:' + (window.__reDebugReplay ? '已开启' : '未开启') +
                '  (开启方法:localStorage.setItem("re_debug_replay","1") 后重新开始复现)');
    const segs = normalizeSegments(payload);
    if (!segs.length || !segs.some(s => s.events && s.events.length)) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noEvents', '没有可复现的事件') }); return; }
    if (playingForPreview) stopPlayback();
    if (dualOn) {
      chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'pause' }).catch(() => {});
      stopDualPlayback();
    }
    notifyPopup({ type: 'loading', on: true, text: ovT('cs_detecting', '正在检测视频…') });
    const v = await waitForVideo(8000);
    notifyPopup({ type: 'loading', on: false });
    if (!v) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noVideoLoad', '未检测到视频。请确认视频页已打开并开始播放,再点载入。') }); return; }

    playOffset = payload.offset || 0;
    const _parseId = (typeof A.parseId === 'function') ? A.parseId : null;
    fileBV = _parseId
      ? (payload.source && payload.source.videoId ? _parseId(payload.source.videoId).bv : _parseId(A.getVideoId()).bv)
      : '';
    playStartBV = (_parseId && A.getVideoId) ? _parseId(A.getVideoId()).bv : '';
    try { chrome.storage.local.remove('rs_fileEnded'); } catch (e) {}
    resetPartState();
    _vPlayWanted = null;
    Audio2.armGestureResume();

    events = [];
    playSegments = [];
    let accT = 0;
    for (const s of segs) {
      const dur = s.audioDuration || (s.events.length ? s.events[s.events.length - 1].t : 0);
      playSegments.push({ audio: s.audio, audioDuration: dur, offsetT: accT });
      for (const e of s.events) {
        if (!e || typeof e.t !== 'number' || !isFinite(e.t)) continue;
        const act = ['play', 'pause', 'seek', 'rate'].includes(e.action) ? e.action : 'seek';
        let rate = (typeof e.rate === 'number' && isFinite(e.rate)) ? e.rate : 1;
        rate = Math.max(0.1, Math.min(4, rate));
        let src = (typeof e.src === 'number' && isFinite(e.src)) ? e.src : 0;
        src = Math.max(0, Math.min(86400, src));
        const ne = { t: +(Math.max(0, e.t) + accT).toFixed(3), action: act, src, rate };
        if (e.p != null && typeof e.p === 'number' && e.p >= 1 && e.p <= 1000) ne.p = e.p;
        events.push(ne);
      }
      accT += dur;
    }
    events.sort((a, b) => a.t - b.t);
    totalDur = Math.max(accT, events.length ? events[events.length - 1].t : 0);
    playPaused = false;

    const maxSrc = Math.max(...events.map(e => e.src)) + playOffset;
    if (v.duration && maxSrc > v.duration + 1) {
      notifyPersist({ key: 'notice_tooLong', vars: { maxSrc: maxSrc.toFixed(0), dur: v.duration.toFixed(0) } });
    }

    if (typeof payload.hideControls === 'boolean') hideCtrlPref = payload.hideControls;
    hideControls(hideCtrlPref);
    chrome.runtime.sendMessage({ cmd: 'replay_claim' }).catch(() => {});
    mode = 'playing';
    evIdx = 0;
    frozenAt = null;
    playBaseSec = 0;
    playAnchorPerf = performance.now();
    seekPending = false;

    v.loop = false;
    onSeekedHandler = () => { seekPending = false; };
    v.addEventListener('seeked', onSeekedHandler);
    onEndedHandler = () => { if (mode === 'playing') stopPlayback(); };
    v.addEventListener('ended', onEndedHandler);

    const firstSrc = Math.max(0, events[0].src + playOffset);
    v.playbackRate = events[0].rate || 1;

    notifyPopup({ type: 'loading', on: true, text: ovT('cs_decoding', '正在解码音频…') });
    notifyPopup({ type: 'mode', mode });
    notifyPopup({ type: 'tick', clock: 0, total: +totalDur.toFixed(2), paused: false, target: 0, actual: 0, drift: 0 });

    v.pause();
    await seekTo(v, firstSrc);

    Audio2.teardown();
    Audio2.load(playSegments, (done, all) => {
      notifyPopup({ type: 'loading', on: true, text: ovT('cs_decoding', '正在解码音频…') + ` ${done}/${all}` });
    }).then(() => {
      notifyPopup({ type: 'loading', on: true, text: ovT('cs_loading', '正在加载 reaction…') });
      Audio2.setVolume(reactionVolume);
      beginWhenReady();
    }).catch((err) => {
      console.log('[Reaction Ember] 音频加载失败,仍启动画面复现:' + String(err && err.message || err));
      notifyPopup({ type: 'loading', on: false });
      beginWhenReady();
    });

    let settleTimer = null;
    let started = false;
    const begin = () => {
      if (started || mode !== 'playing') return;
      started = true;
      clearTimeout(settleTimer);
      v.removeEventListener('seeked', preHandler);
      v.removeEventListener('canplay', preHandler);
      notifyPopup({ type: 'loading', on: false });
      playBaseSec = 0;
      playAnchorPerf = performance.now();
      seekPending = false;
      frozenAt = null;
      evIdx = 0;
      if (events[0].action === 'pause') safePause(v);
      else safePlay(v);
      if (Audio2.ready) Audio2.playFrom(0);
      startPlayDriver();
    };
    const tryStart = () => {
      if (started) return;
      const atStart = Math.abs(v.currentTime - firstSrc) < 1.0;
      if (v.readyState >= 3 && atStart) {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(begin, 350);
      }
    };
    const preHandler = () => tryStart();
    function beginWhenReady() {
      v.addEventListener('seeked', preHandler);
      v.addEventListener('canplay', preHandler);
      tryStart();
      setTimeout(() => { if (!started) begin(); }, 3000);
    }
  }

  const UI_SEEK_MARGIN = 15;
  const UI_SEEK_SETTLE = 320;

  function dispatchDrag(bar, x, y) {
    const opt = () => ({ bubbles: true, cancelable: true, composed: true, view: window,
                         clientX: x, clientY: y, button: 0, buttons: 1,
                         pointerType: 'mouse', isPrimary: true });
    const P = (t, el) => { try { el.dispatchEvent(new PointerEvent(t, opt())); } catch (e) {} };
    const M = (t, el) => { try { el.dispatchEvent(new MouseEvent(t, opt())); } catch (e) {} };
    P('pointerdown', bar); M('mousedown', bar);
    P('pointermove', document); M('mousemove', document);
    P('pointerup', document);  M('mouseup', document);
  }

  async function uiSeekBack(v, target) {
    const sel = A && A.progressBarSelector;
    if (!sel || !v || !isFinite(v.duration) || v.duration <= 0) return false;
    let bar = null;
    try { bar = document.querySelector(sel); } catch (e) { return false; }
    if (!bar) return false;
    const r = bar.getBoundingClientRect();
    if (!r.width) return false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const coarse = Math.max(0, target - UI_SEEK_MARGIN * (attempt + 1));
      const x = r.left + r.width * (coarse / v.duration);
      dispatchDrag(bar, x, r.top + r.height / 2);
      await new Promise(res => setTimeout(res, UI_SEEK_SETTLE));
      if (v.currentTime <= target + 0.05) return true;
    }
    return false;
  }

  let uiSeekBusy = false;

  async function seekTo(v, target) {
    if (!v) return;
    const backwards = v.currentTime - target > 0.5;
    if (backwards && A && A.progressBarSelector && !uiSeekBusy) {
      uiSeekBusy = true;
      try { await uiSeekBack(v, target); }
      catch (e) {}
      finally { uiSeekBusy = false; }
    }
    try { v.currentTime = target; } catch (e) {}
  }

  function readVint(buf, pos, keepMarker) {
    const first = buf[pos];
    if (first === undefined) return null;
    let len = 1;
    for (let mask = 0x80; mask && !(first & mask); mask >>= 1) len++;
    if (len > 8) return null;
    let val = keepMarker ? first : (first & (0xff >> len));
    for (let i = 1; i < len; i++) val = val * 256 + buf[pos + i];
    return { val, len };
  }

  function readElement(buf, pos) {
    const id = readVint(buf, pos, true);
    if (!id) return null;
    const size = readVint(buf, pos + id.len, false);
    if (!size) return null;
    const headLen = id.len + size.len;
    const unknown = size.val === Math.pow(2, 7 * size.len) - 1;
    return {
      id: id.val, headLen,
      size: unknown ? -1 : size.val,
      dataStart: pos + headLen,
      end: unknown ? -1 : pos + headLen + size.val,
    };
  }

  function writeVintId(id) {
    const bytes = [];
    let v = id;
    while (v > 0) { bytes.unshift(v & 0xff); v = Math.floor(v / 256); }
    return Uint8Array.from(bytes);
  }

  function writeSize(n) {
    const b = new Uint8Array(8);
    b[0] = 0x01;
    let v = n;
    for (let i = 7; i >= 1; i--) { b[i] = v & 0xff; v = Math.floor(v / 256); }
    return b;
  }

  function writeUint(n, width) {
    const b = new Uint8Array(width);
    let v = n;
    for (let i = width - 1; i >= 0; i--) { b[i] = v & 0xff; v = Math.floor(v / 256); }
    return b;
  }

  function elem(id, payload) {
    const i = writeVintId(id), s = writeSize(payload.length);
    const out = new Uint8Array(i.length + s.length + payload.length);
    out.set(i, 0); out.set(s, i.length); out.set(payload, i.length + s.length);
    return out;
  }

  function concat(chunks) {
    let n = 0; for (const c of chunks) n += c.length;
    const out = new Uint8Array(n);
    let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }

  const ID = {
    EBML: 0x1a45dfa3, Segment: 0x18538067, Info: 0x1549a966, Tracks: 0x1654ae6b,
    Cluster: 0x1f43b675, Timecode: 0xe7, TimecodeScale: 0x2ad7b1, Duration: 0x4489,
    SimpleBlock: 0xa3, BlockGroup: 0xa0, MuxingApp: 0x4d80, WritingApp: 0x5741,
  };

  function* children(buf, start, end) {
    let pos = start;
    while (pos < end) {
      const el = readElement(buf, pos);
      if (!el) return;
      const realEnd = el.end < 0 ? end : Math.min(el.end, end);
      yield { ...el, end: realEnd };
      if (el.size < 0) return;
      pos = el.end;
    }
  }

  function parseSegment(buf) {
    const out = { tracks: null, clusters: [], lastEnd: 0 };
    const top = readElement(buf, 0);
    if (!top || top.id !== ID.EBML) throw new Error(ovT('cs_notWebm', '不是 WebM:开头不是 EBML 头'));
    let segStart = top.end;
    const seg = readElement(buf, segStart);
    if (!seg || seg.id !== ID.Segment) throw new Error(ovT('cs_noSegment', '找不到 Segment'));
    const segEnd = seg.end < 0 ? buf.length : seg.end;

    let pos = seg.dataStart;
    while (pos < segEnd) {
      const el = readElement(buf, pos);
      if (!el) break;
      const end = el.end < 0 ? segEnd : el.end;
      if (el.id === ID.Tracks && !out.tracks) {
        out.tracks = buf.subarray(pos, end);
      } else if (el.id === ID.Cluster) {
        let tc = 0, blocks = [];
        for (const c of children(buf, el.dataStart, end)) {
          if (c.id === ID.Timecode) {
            tc = 0;
            for (let i = c.dataStart; i < c.end; i++) tc = tc * 256 + buf[i];
          } else {
            blocks.push(buf.subarray(c.dataStart - c.headLen, c.end));
            if (c.id === ID.SimpleBlock) {
              const p = c.dataStart;
              const tn = readVint(buf, p, false);
              const rel = (buf[p + tn.len] << 8) | buf[p + tn.len + 1];
              const srel = rel > 32767 ? rel - 65536 : rel;
              out.lastEnd = Math.max(out.lastEnd, tc + srel);
            }
          }
        }
        out.clusters.push({ tc, blocks });
      }
      if (el.size < 0) break;
      pos = end;
    }
    if (!out.tracks) throw new Error(ovT('cs_noTracks', '找不到 Tracks'));
    return out;
  }

  function remuxWebm(parts, frameMs = 20) {
    const segs = parts.map(p => parseSegment(p));
    const clusters = [];
    let offset = 0;
    for (const s of segs) {
      for (const c of s.clusters) {
        const tcBytes = elem(ID.Timecode, writeUint(c.tc + offset, 8));
        clusters.push(elem(ID.Cluster, concat([tcBytes, ...c.blocks])));
      }
      offset += s.lastEnd + frameMs;
    }
    const totalMs = offset;

    const info = elem(ID.Info, concat([
      elem(ID.TimecodeScale, writeUint(1000000, 4)),
      elem(ID.Duration, new Uint8Array(new Float64Array([totalMs]).buffer).reverse()),
      elem(ID.MuxingApp, new TextEncoder().encode('reaction-ember')),
      elem(ID.WritingApp, new TextEncoder().encode('reaction-ember remux')),
    ]));

    const ebmlHead = parts[0].subarray(0, readElement(parts[0], 0).end);
    const body = concat([info, segs[0].tracks, ...clusters]);
    return { bytes: concat([ebmlHead, elem(ID.Segment, body)]), durationMs: totalMs };
  }


  async function warnIfAudioShort(parts, segs) {
    try {
      const logTotal = segs.reduce((m, sg) => {
        const ev = sg.events || [];
        return Math.max(m, ev.length ? ev[ev.length - 1].t : 0);
      }, 0);
      if (!logTotal) return;
      let audioSec = 0;
      for (const b of parts) {
        const el = document.createElement('audio');
        el.preload = 'metadata';
        el.src = URL.createObjectURL(b);
        await new Promise(res => {
          const done = () => { res(); };
          el.addEventListener('loadedmetadata', done, { once: true });
          el.addEventListener('error', done, { once: true });
          setTimeout(done, 3000);
        });
        if (isFinite(el.duration)) audioSec += el.duration;
        URL.revokeObjectURL(el.src);
      }
      if (!audioSec) return;
      const gap = logTotal - audioSec;
      if (gap > 10) {
        notifyPopup({ type: 'exportWarn',
          msg: ovT('cs_audioShortWarn', '注意:音频约 {audio} 秒,但操作日志覆盖 {log} 秒,缺少约 {gap} 秒。常见原因:仅用 .json 续录,未包含此前的录音。若直接发布,复现将从缺口处开始错位 —— 请补齐缺失的音频后,通过「剪辑」标签页的「导入 音频+日志」重新打包。', { audio: audioSec.toFixed(0), log: logTotal.toFixed(0), gap: gap.toFixed(0) }) });
      }
    } catch (e) {  }
  }

  function cutWebmLossless(bytes, keep) {
    const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const seg = parseSegment(buf);
    const blocks = [];
    for (const c of seg.clusters) {
      for (const raw of c.blocks) {
        const el = readElement(raw, 0);
        if (!el || el.id !== ID.SimpleBlock) continue;
        const p = el.dataStart;
        const tn = readVint(raw, p, false);
        const rel = (raw[p + tn.len] << 8) | raw[p + tn.len + 1];
        const srel = rel > 32767 ? rel - 65536 : rel;
        blocks.push({ t: c.tc + srel, tnBytes: raw.subarray(p, p + tn.len), rest: raw.subarray(p + tn.len + 2, el.end) });
      }
    }
    blocks.sort((x, y) => x.t - y.t);
    const out = []; let acc = 0;
    for (const [a, b] of keep) {
      const aMs = a * 1000, bMs = b * 1000;
      for (const bl of blocks) if (bl.t >= aMs && bl.t < bMs) out.push({ t: Math.round(bl.t - aMs + acc), bl });
      acc += (bMs - aMs);
    }
    if (!out.length) throw new Error(ovT('cs_noAudioFrames', '保留的区间里没有音频帧'));
    const clusters = []; let cur = null;
    for (const o of out) {
      if (!cur || o.t - cur.tc > 30000) { cur = { tc: o.t, blocks: [] }; clusters.push(cur); }
      cur.blocks.push(elem(ID.SimpleBlock, concat([o.bl.tnBytes, writeUint(o.t - cur.tc, 2), o.bl.rest])));
    }
    const clusterBytes = clusters.map(c => elem(ID.Cluster, concat([elem(ID.Timecode, writeUint(c.tc, 8)), ...c.blocks])));
    const totalMs = Math.round(acc);
    const info = elem(ID.Info, concat([
      elem(ID.TimecodeScale, writeUint(1000000, 4)),
      elem(ID.Duration, new Uint8Array(new Float64Array([totalMs]).buffer).reverse()),
      elem(ID.MuxingApp, new TextEncoder().encode('reaction-ember')),
      elem(ID.WritingApp, new TextEncoder().encode('reaction-ember cut')),
    ]));
    const ebmlHead = buf.subarray(0, readElement(buf, 0).end);
    return { bytes: concat([ebmlHead, elem(ID.Segment, concat([info, seg.tracks, ...clusterBytes]))]), durationMs: totalMs, frames: out.length };
  }
  function isWebmBytes(u8) { return !!u8 && u8.length > 4 && u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3; }

  async function joinWebmParts(parts) {
    if (!parts.length) return new Blob([], { type: 'audio/webm' });
    if (parts.length === 1) return parts[0];
    try {
      const bufs = [];
      for (const b of parts) bufs.push(new Uint8Array(await b.arrayBuffer()));
      const { bytes } = remuxWebm(bufs);
      return new Blob([bytes], { type: 'audio/webm' });
    } catch (e) {
      console.log('[Reaction Ember] WebM 重新封装失败,退回直接拼接:' + String(e && e.message || e));
      return new Blob(parts, { type: 'audio/webm' });
    }
  }

  function safePlay(v) {
    if (_vPlayWanted === true && !v.paused) return;
    _vPlayWanted = true;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  }
  function safePause(v) {
    if (_vPlayWanted === false && v.paused) return;
    _vPlayWanted = false;
    try { v.pause(); } catch (e) {}
  }

  function startPlayDriver() {
    stopPlayDriver();
    const rafTick = () => { if (mode !== 'playing') { rafId = null; return; } playLoop(); rafId = requestAnimationFrame(rafTick); };
    rafId = requestAnimationFrame(rafTick);
    playTimer = setInterval(() => { if (mode === 'playing' && document.hidden) playLoop(); }, 200);
  }
  function stopPlayDriver() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
  }

  function playLoop() {
    if (mode !== 'playing') return;

    if (playStartBV && A.parseId && A.getVideoId) {
      const curBV = A.parseId(A.getVideoId()).bv;
      if (curBV && curBV !== playStartBV) { stopPlayback(); return; }
    }

    const v = getVideo();
    if (!v) { return; }


    if (playPaused) {
      if (!v.paused) safePause(v);
      if (Audio2.playing) Audio2.pause();
      notifyPopup({ type: 'tick', clock: +masterClock().toFixed(2), total: +totalDur.toFixed(2),
                    paused: true, target: 0, actual: +v.currentTime.toFixed(2), drift: 0 });
      return;
    }

    if (seekPending && performance.now() > seekDeadline) seekPending = false;

    const clockNow = masterClock();

    if (Audio2.ready && Audio2.ctx) {
      const st = Audio2.ctx.state;
      if (st === 'suspended') {
        try { Audio2.ctx.resume(); } catch (e) {}
        if (!Audio2._wasSuspended) Audio2._wasSuspended = true;
      } else if (st === 'running' && Audio2._wasSuspended) {
        Audio2._wasSuspended = false;
        if (!playPaused && !isPausedSeg(clockNow)) { try { Audio2.playFrom(clockNow); } catch (e) {} }
      }
    }

    const pd = playingForPreview ? 'ok' : partDrive(events, clockNow, fileBV, totalDur, false);
    if (pd === 'end') { stopPlayback(); return; }
    if (pd === 'switching') { return; }

    const inPausedSeg = isPausedSeg(clockNow);

    let bufferStall = !inPausedSeg && v.readyState < 3;
    if (bufferStall) {
      if (bufferStallSince === 0) bufferStallSince = performance.now();
      else if (performance.now() - bufferStallSince > BUFFER_MAX_WAIT) bufferStall = false;
    } else {
      bufferStallSince = 0;
    }
    let stalled = A.isAd() || bufferStall || seekPending;
    if (stalled) {
      if (frozenSince === 0) frozenSince = performance.now();
      else if (performance.now() - frozenSince > FREEZE_MAX_WAIT) { stalled = false; }
    } else {
      frozenSince = 0;
    }
    if (stalled) {
      if (frozenAt === null) {
        frozenAt = masterClock();
        playBaseSec = frozenAt;
        if (Audio2.playing) Audio2.pause();
        safePause(v);
      }
      return;
    } else if (frozenAt !== null) {
      frozenSince = 0;
      frozenAt = null;
      playAnchorPerf = performance.now();
      if (!inPausedSeg) safePlay(v);
      if (Audio2.ready && !Audio2.playing) Audio2.playFrom(playBaseSec);
    }

    if (uiSeekBusy) return;

    const clock = masterClock();
    while (evIdx < events.length && events[evIdx].t <= clock) {
      applyEvent(events[evIdx]); evIdx++;
      if (uiSeekBusy) break;
    }

    const target = expectedSrc(clock);
    const drift = v.currentTime - target;
    const pausedSeg = isPausedSeg(clock);

    if (pausedSeg) {
      if (!v.paused) safePause(v);
      if (!seekPending && Math.abs(drift) > 1.5) v.currentTime = target;
    } else {
      const baseRate = expectedRate(clock);
      if (seekPending) {
      } else if (Math.abs(drift) > SEEK_DRIFT) {
        v.currentTime = target;
        if (Math.abs(v.playbackRate - baseRate) > 0.001) v.playbackRate = baseRate;
      } else if (Math.abs(drift) > SOFT_DRIFT && !noRateTrim(v)) {
        const adj = drift > 0 ? 0.95 : 1.05;
        const want = +(baseRate * adj).toFixed(3);
        if (Math.abs(v.playbackRate - want) > 0.001) v.playbackRate = want;
      } else if (Math.abs(drift) > SOFT_DRIFT * 3 && noRateTrim(v)) {
        v.currentTime = target;
      } else {
        if (Math.abs(v.playbackRate - baseRate) > 0.001) v.playbackRate = baseRate;
      }
    }

    notifyPopup({ type: 'tick', clock: +clock.toFixed(2), total: +totalDur.toFixed(2),
                  paused: playPaused, target: +target.toFixed(2),
                  actual: +v.currentTime.toFixed(2), drift: +drift.toFixed(3) });

    const lastT = events[events.length - 1].t;
    if (evIdx >= events.length && clock >= lastT) { endPlayback(); return; }
  }

  function endPlayback() {
    if (playPaused) return;
    pausePlayback();
    playBaseSec = totalDur;
    const v = getVideo();
    notifyPopup({ type: 'tick', clock: +totalDur.toFixed(2), total: +totalDur.toFixed(2), paused: true,
                  target: v ? +v.currentTime.toFixed(2) : 0, actual: v ? +v.currentTime.toFixed(2) : 0, drift: 0, ended: true });
  }

  function pausePlayback() {
    if (dualOn) { chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'pause' }).catch(()=>{}); return; }
    if (mode !== 'playing' || playPaused) return;
    playBaseSec = masterClock();
    playPaused = true;
    const v = getVideo();
    if (v) safePause(v);
    Audio2.pause();
  }

  function resumePlayback() {
    if (dualOn) { chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'play' }).catch(()=>{}); return; }
    if (mode !== 'playing' || !playPaused) return;
    if (totalDur > 0 && playBaseSec >= totalDur - 0.05) seekToClock(0);
    playPaused = false;
    playAnchorPerf = performance.now();
    frozenAt = null;
    frozenSince = 0;
    const v = getVideo();
    const inPaused = isPausedSeg(playBaseSec);
    try { if (Audio2.ctx && Audio2.ctx.state === 'suspended') Audio2.ctx.resume(); } catch (e) {}
    if (v && !inPaused) safePlay(v);
    if (Audio2.ready) Audio2.playFrom(playBaseSec);
  }

  function seekToClock(t) {
    if (dualOn) {
      chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'seek', arg: Math.max(0, t) }).catch(()=>{});
      return;
    }
    if (mode !== 'playing') return;
    t = Math.max(0, Math.min(t, totalDur));
    const v = getVideo();
    if (!v) return;

    playBaseSec = t;
    playAnchorPerf = performance.now();
    frozenAt = null;
    evIdx = 0;
    let rate = 1;
    while (evIdx < events.length && events[evIdx].t <= t) {
      if (events[evIdx].rate != null) rate = events[evIdx].rate;
      evIdx++;
    }
    const target = expectedSrc(t);
    const inPaused = isPausedSeg(t);
    armSeek();
    v.playbackRate = rate;
    v.currentTime = target;
    if (playPaused) {
      v.pause();
      Audio2.seek(t);
    } else {
      if (inPaused) v.pause(); else v.play();
      if (Audio2.ready) Audio2.playFrom(t);
    }
    notifyPopup({ type: 'tick', clock: +t.toFixed(2), total: +totalDur.toFixed(2),
                  paused: playPaused, target: +target.toFixed(2),
                  actual: +v.currentTime.toFixed(2), drift: 0 });
  }

  function stopPlayback() {
    if (dualOn) { stopDualPlayback(); return; }
    mode = 'idle';
    chrome.runtime.sendMessage({ cmd: 'replay_release' }).catch(() => {});
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    const v = getVideo();
    if (v) {
      v.pause(); v.playbackRate = 1;
      if (onSeekedHandler) v.removeEventListener('seeked', onSeekedHandler);
      if (onEndedHandler) v.removeEventListener('ended', onEndedHandler);
    }
    onSeekedHandler = null; onEndedHandler = null;
    Audio2.teardown();
    playSegments = [];
    frozenAt = null;
    seekPending = false;
    playPaused = false;
    playStartBV = '';
    evIdx = 0;
    notifyPopup({ type: 'loading', on: false });
    if (playingForPreview) {
      ED.previewPos = Math.max(0, Math.min(masterClock(), totalDur));
      playingForPreview = false;
      if (savedReplay) { ({ events, totalDur, playOffset, fileBV } = savedReplay); savedReplay = null; }
      notifyPopup({ type: 'ed_playState', playing: false });
      notifyPopup({ type: 'mode', mode });
      return;
    }
    hideControls(false);
    notifyPopup({ type: 'mode', mode });
  }

  let styleEl = null;
  function hideControls(on) {
    if (on) {
      if (styleEl) return;
      styleEl = document.createElement('style');
      styleEl.textContent = A.controlSelectors.map(s => `${s}{opacity:0!important;pointer-events:none!important;}`).join('\n');
      document.head.appendChild(styleEl);
    } else if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  async function exportAudio() {
    const rec = await loadSessionRecord();
    const stored = rec && rec.payload;
    const savedAt = (rec && rec.savedAt) || lastSavedAt;
    const basePayload = stored || (priorSegments.length ? {
      source: { platform: A.name, videoId: A.getVideoId(), slug: (typeof A.getSlug === 'function' ? (A.getSlug() || '') : '') }, offset: 0,
      segments: priorSegments.map(s => ({ audio: s.audio, audioDuration: s.audioDuration, events: s.events }))
    } : null);
    const segs = basePayload ? normalizeSegments(basePayload) : null;
    if (!segs || !segs.length) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_nothingToExport', '没有可导出的内容') }); return; }

    notifyPopup({ type: 'exportProgress', pct: 0, text: ovT('cs_packStart', '开始打包…') });

    const parts = [];
    for (let i = 0; i < segs.length; i++) {
      const u = segs[i].audio;
      if (!u || !/^(https?|blob):/.test(u)) continue;
      try {
        const resp = await fetch(u);
        parts.push(await resp.blob());
        notifyPopup({ type: 'exportProgress', pct: Math.round(((i + 1) / segs.length) * 70),
          text: ovT('cs_fetchSeg', '取回音频段') + ` ${i + 1}/${segs.length}` });
      } catch (e) { console.log('[Reaction Ember] 音频段 ' + i + ' 取不到(临时音频已失效?):' + String(e && e.message || e)); }
    }
    if (!parts.length) {
      notifyPopup({ type: 'exportProgress', pct: 0, text: '' });
      notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noUsableAudio', '没有可用音频(临时音频可能已失效)') });
      return;
    }
    const audioBlob = await joinWebmParts(parts);
    await warnIfAudioShort(parts, segs);
    const audioBuf = await audioBlob.arrayBuffer();

    notifyPopup({ type: 'exportProgress', pct: 85, text: ovT('cs_packing', '正在打包…') });

    let accT = 0; const allEvents = [];
    for (const s of segs) {
      const dur = s.audioDuration || (s.events.length ? s.events[s.events.length - 1].t : 0);
      for (const e of s.events) { const ne = { t: +(e.t + accT).toFixed(3), action: e.action, src: e.src, rate: e.rate }; if (e.p != null) ne.p = e.p; allEvents.push(ne); }
      accT += dur;
    }
    allEvents.sort((a, b) => a.t - b.t);
    const meta = {
      v: 1,
      source: basePayload.source || { platform: A.name, videoId: A.getVideoId() },
      offset: basePayload.offset || 0,
      audio: 'embedded',
      audioDuration: accT,
      events: allEvents
    };

    const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
    const header = new ArrayBuffer(8);
    const dv = new DataView(header);
    dv.setUint8(0, 0x52); dv.setUint8(1, 0x58); dv.setUint8(2, 0x4E); dv.setUint8(3, 0x31);
    dv.setUint32(4, metaBytes.byteLength, true);
    const fileBlob = new Blob([header, metaBytes, audioBuf], { type: 'application/octet-stream' });

    const url = URL.createObjectURL(fileBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportName('full', 'reaction', basePayload.source, savedAt);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
    notifyPopup({ type: 'exportProgress', pct: 100, text: ovT('cs_done', '完成') });
    notifyPopup({ type: 'exportDone', ok: true,
      msg: priorAudioMissing
        ? ovT('cs_reactionDonePartial', '已导出 .reaction 文件。注意:本次续录未包含此前的录音,成品音频仅含本次录制的部分。若保留有此前导出的音频文件,可自行拼接后使用「导入 音频+日志」重新打包。')
        : ovT('cs_reactionDone', '已导出 .reaction 文件(含音频+日志)。上传后把直链给 watcher。') });
  }

  async function checkAudio(payload) {
    const segs = normalizeSegments(payload);
    let total = 0, ok = 0;
    for (const sg of segs) {
      total++;
      if (sg && (sg.audioBytes || sg.audioBlob)) { ok++; continue; }
      const u = sg && (sg.audio || sg.audioBlobUrl);
      if (typeof u !== 'string') continue;
      if (/^https?:/.test(u)) { ok++; continue; }
      if (!u.startsWith('blob:')) continue;
      try { const r = await fetch(u); const b = await r.blob(); if (b.size > 0) ok++; } catch (e) {  }
    }
    return { total, ok, missing: total - ok };
  }

  async function getFlatEvents() {
    const rec = await loadSessionRecord();
    const stored = rec && rec.payload;
    const savedAt = (rec && rec.savedAt) || lastSavedAt;
    const basePayload = stored || (priorSegments.length ? {
      source: { platform: A.name, videoId: A.getVideoId(), slug: (typeof A.getSlug === 'function' ? (A.getSlug() || '') : '') }, offset: 0,
      segments: priorSegments.map(s => ({ audio: s.audio, audioDuration: s.audioDuration, events: s.events }))
    } : null);
    let segs = basePayload ? normalizeSegments(basePayload) : null;
    if ((!segs || !segs.length) && events.length) {
      segs = [{ audioDuration: events[events.length - 1].t, events: events.slice() }];
    }
    if (!segs || !segs.length) return { events: [], source: cleanSource(), savedAt };
    let accT = 0; const allEvents = [];
    for (let si = 0; si < segs.length; si++) {
      const s = segs[si];
      const dur = s.audioDuration || (s.events.length ? s.events[s.events.length - 1].t : 0);
      for (let k = 0; k < s.events.length; k++) {
        const e = s.events[k];
        const ne = { t: +(e.t + accT).toFixed(3), action: e.action, src: e.src, rate: e.rate };
        if (e.p != null) ne.p = e.p;
        if ((si > 0 && k === 0) || e.seam) ne.seam = 1;
        allEvents.push(ne);
      }
      accT += dur;
    }
    allEvents.sort((a, b) => a.t - b.t);
    return {
      events: allEvents,
      duration: +accT.toFixed(3),
      source: (basePayload && basePayload.source) || cleanSource(),
      savedAt
    };
  }

  function cleanSource() {
    const id = A.getVideoId();
    const vid = (A.parseId ? A.parseId(id).bv : id);
    const slug = (typeof A.getSlug === 'function') ? (A.getSlug() || '') : '';
    return slug ? { platform: A.name, videoId: vid, slug } : { platform: A.name, videoId: vid };
  }

  async function exportAudioOnly() {
    const rec = await loadSessionRecord();
    const stored = rec && rec.payload;
    const savedAt = (rec && rec.savedAt) || lastSavedAt;
    const basePayload = stored || (priorSegments.length ? {
      source: { platform: A.name, videoId: A.getVideoId(), slug: (typeof A.getSlug === 'function' ? (A.getSlug() || '') : '') }, offset: 0,
      segments: priorSegments.map(s => ({ audio: s.audio, audioDuration: s.audioDuration, events: s.events }))
    } : null);
    const segs = basePayload ? normalizeSegments(basePayload) : null;
    if (!segs || !segs.length) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noAudioToExport', '没有可导出的音频') }); return; }
    notifyPopup({ type: 'exportProgress', pct: 0, text: ovT('cs_fetchAudio', '取回音频…') });
    const parts = [];
    for (let i = 0; i < segs.length; i++) {
      const u = segs[i].audio;
      if (!u || !/^(https?|blob):/.test(u)) continue;
      try { const resp = await fetch(u); parts.push(await resp.blob());
        notifyPopup({ type: 'exportProgress', pct: Math.round(((i + 1) / segs.length) * 80), text: ovT('cs_audioSeg', '音频段') + ` ${i + 1}/${segs.length}` });
      } catch (e) {}
    }
    if (!parts.length) { notifyPopup({ type: 'exportProgress', pct: 0, text: '' }); notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noUsableAudio', '没有可用音频(临时音频可能已失效)') }); return; }
    const audioBlob = await joinWebmParts(parts);
    const url = URL.createObjectURL(audioBlob);
    const a = document.createElement('a');
    a.href = url; a.download = exportName('audio', 'webm', basePayload.source, savedAt);
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
    notifyPopup({ type: 'exportProgress', pct: 100, text: ovT('cs_done', '完成') });
    notifyPopup({ type: 'exportDone', ok: true, msg: ovT('cs_audioDone', '已导出纯音频(webm)。可发到 B站/YouTube 作 reaction 视频的声音。') });
  }

  async function exportLog() {
    const flat = await getFlatEvents();
    if (!flat.events.length) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noLogToExport', '没有可导出的操作日志') }); return; }
    const out = {
      v: 1,
      mode: 'dual',
      source: flat.source,
      duration: flat.duration,
      events: flat.events
    };
    const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportName('log', 'json', flat.source, flat.savedAt);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
    notifyPopup({ type: 'exportDone', ok: true, msg: ovT('cs_logDone', '已导出日志 JSON。双标签模式下,把它给观看者粘贴。') });
  }

  function ed_expectedSrc(evs, clock) {
    if (!evs.length) return 0;
    let prev = evs[0], paused = false;
    for (let i = 0; i < evs.length; i++) { if (evs[i].t > clock) break; prev = evs[i]; paused = (prev.action === 'pause'); }
    let pos = prev.src;
    if (!paused) pos += (clock - prev.t) * (prev.rate || 1);
    return Math.max(0, pos);
  }
  function ed_expectedRate(evs, clock) {
    if (!evs.length) return 1;
    let rate = evs[0].rate || 1;
    for (let i = 0; i < evs.length; i++) { if (evs[i].t > clock) break; if (evs[i].rate != null) rate = evs[i].rate; }
    return rate || 1;
  }
  function ed_isPausedSeg(evs, clock) {
    let paused = false;
    for (let i = 0; i < evs.length; i++) { if (evs[i].t > clock) break; const a = evs[i].action; if (a === 'pause') paused = true; else if (a === 'play' || a === 'seek') paused = false; }
    return paused;
  }
  function ed_makeMapper(keep) {
    const prefix = []; let acc = 0;
    for (const [a, b] of keep) { prefix.push(acc); acc += (b - a); }
    return (t) => { for (let i = 0; i < keep.length; i++) { const [a, b] = keep[i]; if (t >= a && t <= b) return prefix[i] + (t - a); } return null; };
  }
  function ed_recompute(evs, keep) {
    const map = ed_makeMapper(keep); const out = []; const EPS = 1e-6;
    for (const [a, b] of keep) {
      const paused = ed_isPausedSeg(evs, a);
      out.push({ t: +map(a).toFixed(3), action: paused ? 'pause' : 'play', src: +ed_expectedSrc(evs, a).toFixed(3), rate: +ed_expectedRate(evs, a).toFixed(3) });
      for (const e of evs) if (e.t > a + EPS && e.t <= b + EPS) out.push({ t: +map(e.t).toFixed(3), action: e.action, src: e.src, rate: e.rate });
    }
    out.sort((p, q) => p.t - q.t);
    return out;
  }
  function ed_applyDelete(keep, d0, d1) {
    const res = [];
    for (const [a, b] of keep) {
      if (d1 <= a || d0 >= b) { res.push([a, b]); continue; }
      if (d0 > a) res.push([a, Math.min(d0, b)]);
      if (d1 < b) res.push([Math.max(d1, a), b]);
    }
    return res.filter(([a, b]) => b - a > 0.01);
  }
  function ed_applyKeepOnly(keep, k0, k1) {
    const res = [];
    for (const [a, b] of keep) { const na = Math.max(a, k0), nb = Math.min(b, k1); if (nb - na > 0.01) res.push([na, nb]); }
    return res;
  }
  function ed_keepDur(keep) { let s = 0; for (const [a, b] of keep) s += (b - a); return s; }

  const ED = {
    audioBytes: null,
    events: [],
    total: 0,
    source: null,
    keep: [],
    history: [],
    markA: null, markB: null,
    previewPos: 0,
    pcmCache: null,
    previewStarting: false
  };

  function ed_dur(meta) {
    if (ED.events.length) return Math.max(ED.events[ED.events.length - 1].t, meta && meta.audioDuration || 0);
    return meta && meta.audioDuration || 0;
  }

  async function ed_import(audioB64, events, total, source) {
    try {
      if (ed_previewRunning()) stopPlayback();
      ED.pcmCache = null; ED.previewPos = 0;
      ED.audioBytes = audioB64 ? base64ToU8(audioB64) : null;
      ED.events = (events || []).slice().sort((a, b) => a.t - b.t);
      ED.total = total || (ED.events.length ? ED.events[ED.events.length - 1].t : 0);
      ED.source = source || null;
      ED.keep = [[0, ED.total]];
      ED.history = [];
      ED.markA = ED.markB = null;
      const evPoints = ED.events.map(e => ({ t: e.t, type: e.type || 'ev' }));
      let waveform = null;
      let realAudioDur = null;
      if (ED.audioBytes) {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            const actx = new AC();
            const decoded = await actx.decodeAudioData(ED.audioBytes.slice(0).buffer);
            realAudioDur = decoded.duration;
            const ch = decoded.getChannelData(0);
            const N = 240;
            const block = Math.floor(ch.length / N) || 1;
            waveform = new Array(N);
            for (let i = 0; i < N; i++) {
              let peak = 0;
              const start = i * block;
              for (let j = 0; j < block; j++) { const v = Math.abs(ch[start + j] || 0); if (v > peak) peak = v; }
              waveform[i] = peak;
            }
            const mx = Math.max.apply(null, waveform) || 1;
            waveform = waveform.map(v => v / mx);
            ED.waveform = waveform;
            try { actx.close(); } catch (e) {}
          }
        } catch (e) {  }
      }
      ED.logDur = +(total || (ED.events.length ? ED.events[ED.events.length - 1].t : 0)).toFixed(2);
      ED.audioDur = realAudioDur ? +realAudioDur.toFixed(2) : 0;
      if (realAudioDur && realAudioDur > ED.total + 0.5) {
        ED.total = realAudioDur;
        ED.keep = [[0, ED.total]];
      }
      notifyPopup({ type: 'ed_loaded', total: ED.total, hasAudio: !!ED.audioBytes, events: ED.events.length, evPoints, waveform,
                    logDur: ED.logDur, audioDur: ED.audioDur });
    } catch (e) {
      notifyPopup({ type: 'ed_error', msg: ovT('cs_importFail', '导入失败:') + (e && e.message || e) });
    }
  }

  function base64ToU8(b64) {
    const bin = atob(b64); const len = bin.length; const u8 = new Uint8Array(len);
    for (let i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function ed_newToOld(newT, keep) {
    keep = keep || ED.keep;
    let acc = 0;
    for (const [a, b] of keep) {
      const segLen = b - a;
      if (newT <= acc + segLen) return a + (newT - acc);
      acc += segLen;
    }
    return keep.length ? keep[keep.length - 1][1] : 0;
  }
  function ed_oldToNew(oldT) {
    let acc = 0;
    for (const [a, b] of ED.keep) { if (oldT >= a && oldT <= b) return acc + (oldT - a); acc += (b - a); }
    return null;
  }
  function ed_nearestNew(oldT) {
    let acc = 0, best = 0, bestDist = Infinity;
    for (const [a, b] of ED.keep) {
      for (const [edge, newV] of [[a, acc], [b, acc + (b - a)]]) {
        const d = Math.abs(oldT - edge);
        if (d < bestDist) { bestDist = d; best = newV; }
      }
      acc += (b - a);
    }
    return best;
  }

  function ed_previewRunning() { return mode === 'playing' && playingForPreview; }
  function ed_previewClock() {
    if (ed_previewRunning()) return Math.max(0, Math.min(masterClock(), totalDur));
    return ED.previewPos || 0;
  }

  async function ed_previewBuffer() {
    const key = JSON.stringify(ED.keep);
    if (ED.pcmCache && ED.pcmCache.key === key) return ED.pcmCache.buf;
    const { ctx, outBuf } = await ed_buildPCM(() => {});
    try { ctx.close(); } catch (e) {}
    ED.pcmCache = { key, buf: outBuf };
    return outBuf;
  }

  async function ed_startPreview(startT) {
    if (ED.previewStarting || ed_previewRunning()) return;
    if (mode === 'recording' || mode === 'paused') { notifyPopup({ type: 'ed_error', msg: ovT('cs_noPreviewWhileRec', '录制中不能预览') }); return; }
    if (dualOn || mode === 'playing') { notifyPopup({ type: 'ed_error', msg: ovT('edit_stopReplayFirst', '复现进行中。请先到「复现」标签点「■ 停止复现」,再预览。') }); return; }
    const v = getVideo();
    if (!v) { notifyPopup({ type: 'ed_error', msg: ovT('cs_noVideoPreview', '未检测到视频。请在原片页打开剪辑工具再预览') }); return; }
    const evs = ed_buildEvents();
    if (!evs.length) { notifyPopup({ type: 'ed_error', msg: ovT('cs_noPreviewEvents', '没有可预览的事件') }); return; }
    ED.previewStarting = true;
    try {
      let buf = null, actx = null;
      if (ED.audioBytes) {
        notifyPopup({ type: 'ed_busy', text: ovT('cs_prepPreview', '正在准备预览音频…') });
        try { buf = await ed_previewBuffer(); }
        catch (e) { notifyPopup({ type: 'ed_error', msg: ovT('cs_previewAudioFail', '预览音频准备失败:') + (e && e.message || e) }); return; }
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          actx = new AC();
          try { const p = await loadAudioPrefs(); if (p.outId) await applyOutputSink(actx, p.outId); } catch (e) {}
        } catch (e) { actx = null; }
      }
      if (mode !== 'idle' || dualOn || !ED.events.length) { if (actx) { try { actx.close(); } catch (e) {} } return; }
      const newTotal = ed_keepDur(ED.keep);
      if (evs[evs.length - 1].t < newTotal - 0.01) {
        evs.push({ t: +newTotal.toFixed(3), action: 'rate', src: +ed_expectedSrc(evs, newTotal).toFixed(3), rate: +ed_expectedRate(evs, newTotal).toFixed(3) });
      }
      savedReplay = { events, totalDur, playOffset, fileBV };
      playingForPreview = true;
      events = evs;
      totalDur = Math.max(newTotal, evs[evs.length - 1].t);
      playOffset = 0; fileBV = ''; playStartBV = '';
      playSegments = [];
      playPaused = false; frozenAt = null; frozenSince = 0; bufferStallSince = 0; seekPending = false; evIdx = 0;
      _vPlayWanted = null;
      resetPartState();
      try { chrome.storage.local.remove('rs_fileEnded'); } catch (e) {}
      chrome.runtime.sendMessage({ cmd: 'replay_claim' }).catch(() => {});
      mode = 'playing';
      v.loop = false;
      onSeekedHandler = () => { seekPending = false; };
      v.addEventListener('seeked', onSeekedHandler);
      onEndedHandler = () => { if (mode === 'playing') stopPlayback(); };
      v.addEventListener('ended', onEndedHandler);
      Audio2.teardown();
      if (buf && actx) {
        Audio2.ctx = actx; Audio2.buffer = buf; Audio2.duration = buf.duration; Audio2.ready = true;
        Audio2.setVolume(reactionVolume);
        Audio2.armGestureResume();
      }
      playBaseSec = 0;
      playAnchorPerf = performance.now();
      startPlayDriver();
      seekToClock(startT);
      ED.previewPos = startT;
      notifyPopup({ type: 'ed_playState', playing: true });
      notifyPopup({ type: 'ed_preview', inVideo: true, oldT: +ed_newToOld(startT).toFixed(2), src: +expectedSrc(startT).toFixed(2) });
    } finally {
      ED.previewStarting = false;
    }
  }

  function ed_previewSeek(newT, play) {
    const newTotal = ed_keepDur(ED.keep);
    newT = Math.max(0, Math.min(+newT || 0, newTotal));
    ED.previewPos = newT;
    const oldT = ed_newToOld(newT);
    if (ed_previewRunning()) {
      seekToClock(newT);
      if (play && playPaused) { resumePlayback(); notifyPopup({ type: 'ed_playState', playing: true }); }
      notifyPopup({ type: 'ed_preview', inVideo: true, oldT: +oldT.toFixed(2), src: +expectedSrc(newT).toFixed(2) });
      return;
    }
    if (play) { ed_startPreview(newT); return; }
    const v = getVideo();
    if (mode === 'idle' && !dualOn && v && ED.events.length) {
      const target = ed_expectedSrc(ED.events, oldT);
      try { v.pause(); v.currentTime = target; } catch (e) {}
      notifyPopup({ type: 'ed_preview', inVideo: true, oldT: +oldT.toFixed(2), src: +target.toFixed(2) });
    } else {
      notifyPopup({ type: 'ed_preview', inVideo: false, oldT: +oldT.toFixed(2) });
    }
    notifyPopup({ type: 'ed_tick', cur: +newT.toFixed(2), total: +newTotal.toFixed(2), playing: false });
  }

  function ed_previewPlay() {
    if (ed_previewRunning()) {
      if (playPaused) { resumePlayback(); notifyPopup({ type: 'ed_playState', playing: true }); }
      return;
    }
    let at = ED.previewPos || 0;
    if (at >= ed_keepDur(ED.keep) - 0.05) at = 0;
    ed_startPreview(at);
  }

  function ed_previewPause() {
    if (ed_previewRunning()) { ED.previewPos = ed_previewClock(); pausePlayback(); }
    notifyPopup({ type: 'ed_playState', playing: false });
  }

  function ed_onKeepChanged(prevKeep) {
    const oldT = ed_newToOld(ed_previewClock(), prevKeep);
    let nt = ed_oldToNew(oldT);
    if (nt == null) nt = ed_nearestNew(oldT);
    if (ed_previewRunning()) stopPlayback();
    ED.previewPos = nt;
    notifyPopup({ type: 'ed_tick', cur: +nt.toFixed(2), total: +ed_keepDur(ED.keep).toFixed(2), playing: false });
  }

  function ed_mark(which, newT) {
    const oldT = ed_newToOld(newT);
    if (which === 'A') ED.markA = oldT; else ED.markB = oldT;
    notifyPopup({ type: 'ed_marks', a: ED.markA, b: ED.markB,
                  aNew: ED.markA != null ? ed_oldToNew(ED.markA) : null,
                  bNew: ED.markB != null ? ed_oldToNew(ED.markB) : null });
  }
  function ed_cut(mode) {
    if (ED.markA == null || ED.markB == null) { notifyPopup({ type: 'ed_error', msg: ovT('cs_markABFirst', '请先标记 A 和 B 两点') }); return; }
    const lo = Math.min(ED.markA, ED.markB), hi = Math.max(ED.markA, ED.markB);
    const prevKeep = ED.keep;
    ED.history.push(ED.keep.map(s => s.slice()));
    if (mode === 'delete') ED.keep = ed_applyDelete(ED.keep, lo, hi);
    else ED.keep = ed_applyKeepOnly(ED.keep, lo, hi);
    ED.markA = ED.markB = null;
    ed_notifyKeep();
    ed_onKeepChanged(prevKeep);
  }
  function ed_undo() {
    if (!ED.history.length) return;
    const prevKeep = ED.keep;
    ED.keep = ED.history.pop();
    ed_notifyKeep();
    ed_onKeepChanged(prevKeep);
  }
  function ed_resetCuts() {
    const prevKeep = ED.keep;
    ED.history = []; ED.keep = [[0, ED.total]]; ED.markA = ED.markB = null;
    ed_notifyKeep();
    ed_onKeepChanged(prevKeep);
  }
  function ed_reset() {
    if (ed_previewRunning()) stopPlayback();
    ED.pcmCache = null; ED.previewPos = 0;
    ED.audioBytes = null; ED.events = []; ED.total = 0; ED.keep = [[0, 0]];
    ED.history = []; ED.markA = ED.markB = null; ED.waveform = null; ED.source = null;
  }
  function ed_notifyKeep() {
    notifyPopup({ type: 'ed_keep', keep: ED.keep, newTotal: +ed_keepDur(ED.keep).toFixed(2),
                  origTotal: +ED.total.toFixed(2), cuts: ED.history.length });
  }

  async function ed_buildPCM(onProg) {
    onProg(8, ovT('cs_decodingShort', '解码音频…'));
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const decoded = await ctx.decodeAudioData(ED.audioBytes.slice(0).buffer);
    const sr = decoded.sampleRate, ch = decoded.numberOfChannels;
    const ranges = ED.keep.map(([a, b]) => {
      const s0 = Math.max(0, Math.min(decoded.length, Math.floor(a * sr)));
      const s1 = Math.max(s0, Math.min(decoded.length, Math.floor(b * sr)));
      return [s0, s1];
    });
    const totalSamples = ranges.reduce((n, [s0, s1]) => n + (s1 - s0), 0);
    if (totalSamples <= 0) { ctx.close(); throw new Error(ovT('cs_noAudioKept', '保留的区间里没有音频(可能全剪掉了,或区间落在音频之外)')); }
    const outBuf = ctx.createBuffer(ch, totalSamples, sr);
    onProg(30, ovT('cs_joining', '拼接片段…'));
    for (let c = 0; c < ch; c++) {
      const src = decoded.getChannelData(c);
      const dst = outBuf.getChannelData(c);
      let off = 0;
      for (const [s0, s1] of ranges) { dst.set(src.subarray(s0, s1), off); off += s1 - s0; }
    }
    return { ctx, outBuf, sr, ch, totalSamples };
  }

  function ed_encodeWAV(outBuf, sr, ch, totalSamples) {
    const bytesPerSample = 2;
    const dataLen = totalSamples * ch * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataLen);
    const dv = new DataView(buffer);
    const ws = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + dataLen, true); ws(8, 'WAVE');
    ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, ch, true); dv.setUint32(24, sr, true);
    dv.setUint32(28, sr * ch * bytesPerSample, true);
    dv.setUint16(32, ch * bytesPerSample, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, dataLen, true);
    let off = 44;
    const chans = [];
    for (let c = 0; c < ch; c++) chans.push(outBuf.getChannelData(c));
    for (let i = 0; i < totalSamples; i++) {
      for (let c = 0; c < ch; c++) {
        let v = Math.max(-1, Math.min(1, chans[c][i]));
        dv.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7FFF, true);
        off += 2;
      }
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  async function ed_buildAudioBlob(onProg) {
    if (!ED.audioBytes) return null;
    if (isWebmBytes(ED.audioBytes)) {
      try {
        onProg(20, ovT('cs_frameCut', '按帧剪辑(不重新编码)…'));
        const r = cutWebmLossless(ED.audioBytes, ED.keep);
        onProg(92, ovT('cs_packingShort', '打包…'));
        return { blob: new Blob([r.bytes], { type: 'audio/webm' }), ext: 'webm' };
      } catch (e) {
        console.log('[Reaction Ember] 按帧剪辑失败,退回解码写 WAV:' + String(e && e.message || e));
      }
    }
    const { ctx, outBuf, sr, ch, totalSamples } = await ed_buildPCM(onProg);
    onProg(60, ovT('cs_writingWav', '写入 WAV…'));
    const blob = ed_encodeWAV(outBuf, sr, ch, totalSamples);
    ctx.close();
    onProg(92, ovT('cs_packingShort', '打包…'));
    return { blob, ext: 'wav' };
  }

  function ed_buildEvents() {
    return ed_recompute(ED.events, ED.keep);
  }

  function ed_getState() {
    if (!ED.events.length && !ED.audioBytes) return { active: false };
    const newTotal = ed_keepDur(ED.keep);
    const curNew = ed_previewClock();
    return {
      active: true,
      origTotal: +ED.total.toFixed(2),
      newTotal: +newTotal.toFixed(2),
      keep: ED.keep,
      events: ED.events.length,
      evPoints: ED.events.map(e => ({ t: e.t, type: e.type || 'ev' })),
      waveform: ED.waveform || null,
      hasAudio: !!ED.audioBytes,
      logDur: ED.logDur || 0, audioDur: ED.audioDur || 0,
      cuts: ED.history.length,
      markA: ED.markA, markB: ED.markB,
      markANew: ED.markA != null ? ed_oldToNew(ED.markA) : null,
      markBNew: ED.markB != null ? ed_oldToNew(ED.markB) : null,
      previewing: ed_previewRunning() && !playPaused,
      curNew: +curNew.toFixed(2)
    };
  }

  async function ed_export(kind) {
    if (!ED.keep.length) { notifyPopup({ type: 'ed_exportDone', ok: false, msg: ovT('cs_nothingToExport', '没有可导出的内容') }); return; }
    const onProg = (pct, text) => notifyPopup({ type: 'ed_exportProgress', pct, text });
    try {
      const newEvents = ed_buildEvents();
      const newTotal = ed_keepDur(ED.keep);
      let audioBlob = null, ext = 'webm';
      if (ED.audioBytes) { onProg(0, ovT('cs_preparing', '准备…')); const r = await ed_buildAudioBlob(onProg); audioBlob = r.blob; ext = r.ext; }

      const edSource = ED.source || { platform: A.name, videoId: A.getVideoId() };
      const rec = await loadSessionRecord();
      const recSrc = rec && rec.payload && rec.payload.source;
      const edAt = (recSrc && rec.savedAt && recSrc.platform === edSource.platform && String(recSrc.videoId) === String(edSource.videoId))
        ? rec.savedAt : Date.now();

      if (kind === 'video') {
        if (!audioBlob) throw new Error(ovT('ve_noAudio', '没有可导出的录音'));
        const r = await ve_build(audioBlob, onProg);
        ed_download(r.blob, exportName('edited-video', 'webm', edSource, edAt));
        const logObj = { v: 1, mode: 'dual', duration: +newTotal.toFixed(3), source: edSource, events: newEvents };
        ed_download(new Blob([JSON.stringify(logObj)], { type: 'application/json' }), exportName('edited-log', 'json', edSource, edAt));
        onProg(100, ovT('ve_finish', '完成'));
        notifyPopup({ type: 'ed_exportDone', ok: true, msg: ovT('ve_doneEdit', '已导出 视频(webm,可直接上传)+ 日志(json)。') });
      } else if (kind === 'split') {
        if (audioBlob) ed_download(audioBlob, exportName('edited-audio', ext, edSource, edAt));
        const logObj = { v: 1, mode: 'dual', duration: +newTotal.toFixed(3), source: edSource, events: newEvents };
        ed_download(new Blob([JSON.stringify(logObj)], { type: 'application/json' }), exportName('edited-log', 'json', edSource, edAt));
        onProg(100, ovT('cs_done', '完成'));
        notifyPopup({ type: 'ed_exportDone', ok: true, msg: ovT('cs_edDoneAudio', '已导出 音频({ext})+ 日志(json)。', { ext }) });
      } else {
        const audioBuf = audioBlob ? await audioBlob.arrayBuffer() : new ArrayBuffer(0);
        const meta = { v: 1, source: edSource, offset: 0,
                       audio: 'embedded', audioFormat: ext, audioDuration: newTotal, events: newEvents };
        const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
        const header = new ArrayBuffer(8); const dv = new DataView(header);
        dv.setUint8(0, 0x52); dv.setUint8(1, 0x58); dv.setUint8(2, 0x4E); dv.setUint8(3, 0x31);
        dv.setUint32(4, metaBytes.byteLength, true);
        ed_download(new Blob([header, metaBytes, audioBuf], { type: 'application/octet-stream' }), exportName('edited', 'reaction', edSource, edAt));
        onProg(100, ovT('cs_done', '完成'));
        notifyPopup({ type: 'ed_exportDone', ok: true, msg: ovT('cs_edDoneReaction', '已导出剪辑后的 .reaction 文件。') });
      }
    } catch (e) {
      notifyPopup({ type: 'ed_exportDone', ok: false, msg: ovT('cs_exportFail', '导出失败:') + (e && e.message || e) });
    }
  }
  function ed_download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
  }

  function normalizeFileUrl(url) {
    if (!url) return url;
    url = url.trim();
    let m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
    m = url.match(/^https?:\/\/gitee\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) return `https://gitee.com/${m[1]}/${m[2]}/raw/${m[3]}`;
    m = url.match(/^https?:\/\/drive\.google\.com\/file\/d\/([^/]+)/);
    if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
    m = url.match(/^https?:\/\/drive\.google\.com\/open\?id=([^&]+)/);
    if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
    return url;
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  const JSON_SNIFF_BYTES = 64;
  function looksLikeJsonLog(buf, contentType) {
    try {
      if (/application\/json|text\/json/i.test(contentType || '')) return true;
      const n = Math.min(JSON_SNIFF_BYTES, buf.byteLength);
      const head = new Uint8Array(buf, 0, n);
      let i = 0;
      if (head[0] === 0xEF && head[1] === 0xBB && head[2] === 0xBF) i = 3;
      while (i < n && head[i] <= 0x20) i++;
      return head[i] === 0x7B || head[i] === 0x5B;
    } catch (e) { return false; }
  }

  async function loadReactionFile(url, offsetOverride) {
    url = normalizeFileUrl((url || '').trim());
    if (!url) { fail(ovT('cs_dlPasteFirst', '请先粘贴 .reaction 文件的链接')); return; }
    if (!/^https?:\/\//.test(url)) { fail(ovT('cs_dlBadUrl', '链接格式无效,需以 http:// 或 https:// 开头')); return; }

    try { chrome.storage.local.set({ rs_lastUrl: url }); } catch (e) {}
    notifyPopup({ type: 'loading', on: true, text: ovT('cs_downloading', '正在下载 .reaction 文件…') });
    notifyPopup({ type: 'dlProgress', pct: 0 });

    function fail(msg) {
      notifyPopup({ type: 'loading', on: false });
      notifyPopup({ type: 'exportDone', ok: false, msg });
    }

    let bytes, contentType = '';
    try {
      const r = await fetch(url);
      if (!r.ok) {
        if (r.status === 404) { fail(ovT('cs_dl404', '文件不存在(404)。请检查链接是否正确、文件是否已删除。')); return; }
        if (r.status === 403) { fail(ovT('cs_dl403', '无权访问(403)。该仓库或文件可能为私有,请设为公开。')); return; }
        fail(ovT('cs_dlHttp', '下载失败(HTTP {status})。请检查链接。', { status: r.status })); return;
      }
      contentType = r.headers.get('content-type') || '';
      bytes = await r.arrayBuffer();
      notifyPopup({ type: 'dlProgress', pct: 100 });
    } catch (eDirect) {
      try {
        const resp = await chrome.runtime.sendMessage({ cmd: 'fetchAudioB64', url }).catch(()=>{});
        if (!resp) { fail(ovT('cs_dlNoBg', '扩展后台无响应,请重新加载扩展后重试。')); return; }
        if (!resp.ok || !resp.b64) { fail(ovT('cs_dlFailPrefix', '下载失败:') + (resp.error || ovT('cs_netErr', '网络错误')) + ovT('cs_dlFailSuffix', '。请检查链接和网络连接。')); return; }
        bytes = base64ToArrayBuffer(resp.b64);
      } catch (e) {
        fail(ovT('cs_dlFailNet', '下载失败,可能是网络问题或链接无法访问。')); return;
      }
    }

    if (!bytes || bytes.byteLength < 8) { fail(ovT('cs_dlEmpty', '下载到的文件为空或不完整,请重试。')); return; }

    const dv = new DataView(bytes);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'RXN1') {
      if (/text\/html/.test(contentType) || magic === '<!DO' || magic === '<htm' || magic[0] === '<') {
        fail(ovT('cs_dlHtml', '这是网页链接,不是文件直链。请使用文件的 Raw 直链(GitHub 页面点击 Raw 按钮获取),或确认链接直接指向 .reaction 文件。'));
      } else if (looksLikeJsonLog(bytes, contentType)) {
        fail(ovT('cs_dlJson', '这是 .json 日志文件,仅包含操作时间轴、不含解说音频,直链模式无法播放声音。如需复现,请使用 .reaction 直链;若只有日志,可将其内容粘贴到「复现」标签页的「高级:手动粘贴 JSON」框中。'));
      } else {
        fail(ovT('cs_dlNotReaction', '不是有效的 .reaction 文件(可能链接指向了别的文件,或文件已损坏)。'));
      }
      return;
    }

    let meta;
    try {
      const metaLen = dv.getUint32(4, true);
      if (metaLen <= 0 || metaLen > bytes.byteLength - 8) throw new Error('长度异常');
      const metaBytes = new Uint8Array(bytes, 8, metaLen);
      meta = JSON.parse(new TextDecoder().decode(metaBytes));
      if (!meta.events || !meta.events.length) throw new Error('无事件');
      var audioBytes = bytes.slice(8 + metaLen);
    } catch (e) {
      fail(ovT('cs_dlCorrupt', '文件已损坏或格式不完整,无法解析。请让对方重新导出。')); return;
    }
    if (!audioBytes || audioBytes.byteLength < 100) {
      fail(ovT('cs_dlNoAudio', '文件里的音频缺失或损坏,请让对方重新导出。')); return;
    }

    if (meta.source && meta.source.platform && meta.source.platform !== A.name) {
      console.log(`[Reaction Ember] reaction 录制于 ${meta.source.platform},当前在 ${A.name},继续复现(如有片头差异可用 offset 对齐)。`);
    }

    const audioMime = meta.audioFormat === 'wav' ? 'audio/wav' : 'audio/webm';
    const audioUrl = URL.createObjectURL(new Blob([audioBytes], { type: audioMime }));
    const payload = {
      source: meta.source,
      offset: (typeof offsetOverride === 'number' ? offsetOverride : (meta.offset || 0)),
      segments: [{ audio: audioUrl, audioDuration: meta.audioDuration, events: meta.events }]
    };
    notifyPopup({ type: 'loading', on: false });
    notifyPopup({ type: 'fileSummary', log: { source: meta.source, events: meta.events } });
    await startPlayback(payload);
  }

  function deepFindVideoSafe() {
    try {
      const f = window.__ReactionSyncDeepQueryVideo;
      if (typeof f === 'function') return f();
    } catch (e) {}
    return document.querySelector('video');
  }

  function isReplayPaused() {
    if (mode !== 'playing') return true;
    return dualOn ? dualMasterPaused() : playPaused;
  }

  function ovT(key, zhFallback, vars) {
    let s = zhFallback;
    try { if (window.i18n && typeof window.i18n.t === 'function') s = window.i18n.t(key); } catch (e) {}
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }
  let renderOverlayText = () => {};

  try {
    chrome.storage.local.get('rs_lang', (r) => {
      if (r && r.rs_lang && window.i18n && window.i18n.setLangOnly) {
        window.i18n.setLangOnly(r.rs_lang);
        renderOverlayText();
      }
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local' || !ch.rs_lang) return;
      if (window.i18n && window.i18n.setLangOnly) window.i18n.setLangOnly(ch.rs_lang.newValue);
      renderOverlayText();
    });
  } catch (e) {}
  let overlayEl = null;
  function mountOverlay() {
    if (overlayEl) { overlayEl.style.display = 'block'; return; }
    const host = document.createElement('div');
    host.id = '__rs_overlay';
    host.style.cssText = [
      'position:fixed', 'left:50%', 'bottom:24px', 'transform:translateX(-50%)',
      'z-index:2147483647', 'width:560px', 'display:block',
      'border-radius:12px', 'box-shadow:0 8px 30px rgba(0,0,0,.5)',
    ].join(';');
    const shadow = host.attachShadow({ mode: 'open' });
    const el = document.createElement('div');
    el.style.cssText = [
      'background:rgba(20,17,15,.96)', 'border:1px solid #332c27', 'border-radius:12px',
      'padding:12px 14px', 'display:flex', 'flex-direction:column', 'gap:8px',
      'font-family:-apple-system,system-ui,sans-serif', 'color:#f4ede4',
      'backdrop-filter:blur(8px)', 'box-sizing:border-box', 'position:relative'
    ].join(';');
    el.innerHTML =
      '<div id="__rs_ov_head" style="display:flex;align-items:center;gap:8px;cursor:move;font-size:12px;color:#9a8e82">' +
        '<span style="color:#e8743b;font-weight:600">◉ Reaction Ember</span>' +
        '<span id="__rs_ov_status" style="margin-left:auto"></span>' +
        '<span id="__rs_ov_fade" title="' + ovT('ov_fadeTitle', '调整透明度') + '" style="cursor:pointer;padding:0 4px;font-size:13px;user-select:none">◐</span>' +
        '<span id="__rs_ov_close" style="cursor:pointer;padding:0 4px;font-size:14px">✕</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:10px">' +
        '<button id="__rs_ov_play" style="background:#4a9d8e;border:none;color:#0c1a17;width:38px;height:38px;border-radius:50%;font-size:15px;cursor:pointer;flex:none">▶</button>' +
        '<span id="__rs_ov_cur" style="font-size:12px;font-variant-numeric:tabular-nums;min-width:42px">0:00</span>' +
        '<input id="__rs_ov_seek" type="range" min="0" max="1000" value="0" style="flex:1;cursor:pointer;accent-color:#e8743b">' +
        '<span id="__rs_ov_tot" style="font-size:12px;font-variant-numeric:tabular-nums;min-width:42px">0:00</span>' +
      '</div>' +
      '<div id="__rs_ov_grip" title="' + ovT('ov_gripTitle', '拖动调整宽度') + '" style="position:absolute;right:2px;bottom:2px;' +
        'width:14px;height:14px;cursor:ew-resize;opacity:.45">' +
        '<svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">' +
        '<path d="M13 5 5 13M13 9 9 13"/></svg>' +
      '</div>';

    const st = document.createElement('style');
    st.textContent = `
      :host{ all:initial }
      *{ box-sizing:border-box; font-family:-apple-system,system-ui,sans-serif }
      input[type=range]{
        -webkit-appearance:none; appearance:none;
        background:transparent; height:16px; margin:0; padding:0; border:0; outline:none;
      }
      input[type=range]::-webkit-slider-runnable-track{
        height:4px; border-radius:2px; background:#4a423b;
      }
      input[type=range]::-webkit-slider-thumb{
        -webkit-appearance:none; appearance:none;
        width:14px; height:14px; border-radius:50%; background:#e8743b;
        border:none; margin-top:-5px;
      }
      input[type=range]::-moz-range-track{ height:4px; border-radius:2px; background:#4a423b }
      input[type=range]::-moz-range-thumb{ width:14px; height:14px; border-radius:50%; background:#e8743b; border:none }
      button{ font-family:inherit }
    `;
    shadow.appendChild(st);
    shadow.appendChild(el);
    document.body.appendChild(host);
    overlayEl = host;

    const playBtn = el.querySelector('#__rs_ov_play');
    const seek = el.querySelector('#__rs_ov_seek');
    const curT = el.querySelector('#__rs_ov_cur');
    const totT = el.querySelector('#__rs_ov_tot');
    const status = el.querySelector('#__rs_ov_status');

    let dragging = false;
    let localPaused = true;

    const fmt = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); };

    playBtn.onclick = () => {
      try { if (Audio2.ctx && Audio2.ctx.state === 'suspended') Audio2.ctx.resume(); } catch (e) {}
      if (mode !== 'playing') {
        chrome.storage.local.get('rs_session', (r) => {
          const p = (r.rs_session && r.rs_session.payload);
          if (p) startPlayback(p);
        });
        return;
      }
      const wantPause = !isReplayPaused();
      if (wantPause) pausePlayback(); else resumePlayback();
      ovSyncBtn();
      if (dualOn) setTimeout(ovSyncBtn, 350);
    };
    function ovSyncBtn() {
      const paused = isReplayPaused();
      playBtn.textContent = paused ? '▶' : '❚❚';
      playBtn.title = paused ? ovT('ov_play', '播放') : ovT('ov_pause', '暂停');
      status.textContent = (mode !== 'playing') ? ''
        : (playPaused ? ovT('ov_pausedState', '已暂停') : ovT('ov_playing', '复现中'));
    }
    host.__rsSyncBtn = ovSyncBtn;

    renderOverlayText = () => {
      try {
        el.querySelector('#__rs_ov_fade').title = ovT('ov_fadeTitle', '调整透明度');
        el.querySelector('#__rs_ov_grip').title = ovT('ov_gripTitle', '拖动调整宽度');
        ovSyncBtn();
      } catch (e) {}
    };
    renderOverlayText();
    el.querySelector('#__rs_ov_close').onclick = () => { host.style.display = 'none'; };

    const FADES = [1, 0.7, 0.45];
    let fadeIdx = 0;
    const applyFade = () => { host.style.opacity = String(FADES[fadeIdx]); };
    host.addEventListener('mouseenter', () => { host.style.opacity = '1'; });
    host.addEventListener('mouseleave', applyFade);
    el.querySelector('#__rs_ov_fade').onclick = () => {
      fadeIdx = (fadeIdx + 1) % FADES.length;
      applyFade();
      try { chrome.storage.local.set({ rs_ovFade: fadeIdx }); } catch (e) {}
    };

    const MIN_W = 280;
    const grip = el.querySelector('#__rs_ov_grip');
    let rz = false, rx = 0, rw = 0;
    grip.addEventListener('mousedown', (e) => {
      rz = true; rx = e.clientX; rw = host.getBoundingClientRect().width;
      e.preventDefault(); e.stopPropagation();
    });
    window.addEventListener('mousemove', (e) => {
      if (!rz) return;
      const maxW = Math.max(MIN_W, innerWidth - 16);
      const w = Math.min(Math.max(MIN_W, rw + (e.clientX - rx)), maxW);
      host.style.width = w + 'px';
    });
    window.addEventListener('mouseup', () => {
      if (!rz) return;
      rz = false;
      try { chrome.storage.local.set({ rs_ovWidth: host.style.width }); } catch (e) {}
    });

    try {
      chrome.storage.local.get(['rs_ovWidth', 'rs_ovFade', 'rs_ovPos'], (r) => {
        if (r && r.rs_ovWidth) host.style.width = r.rs_ovWidth;
        if (r && r.rs_ovPos && r.rs_ovPos.left) {
          host.style.transform = 'none';
          host.style.left = r.rs_ovPos.left;
          host.style.top = r.rs_ovPos.top;
          host.style.bottom = 'auto';
        }
        if (r && typeof r.rs_ovFade === 'number') { fadeIdx = r.rs_ovFade; applyFade(); }
      });
    } catch (e) {}

    seek.addEventListener('input', () => {
      dragging = true;
      const t = (seek.value / 1000) * (totalDur || 0);
      curT.textContent = fmt(t);
      if (mode === 'playing') {
        if (!isReplayPaused()) pausePlayback();
        seekToClock(t);
        ovSyncBtn();
      }
    });
    seek.addEventListener('change', () => {
      const t = (seek.value / 1000) * (totalDur || 0);
      dragging = false;
      if (mode === 'playing') {
        seekToClock(t);
        resumePlayback();
        ovSyncBtn();
      }
    });

    const head = el.querySelector('#__rs_ov_head');
    let mx = 0, my = 0, ox = 0, oy = 0, moving = false;
    head.addEventListener('mousedown', (e) => {
      const tid = e.target && e.target.id;
      if (tid === '__rs_ov_close' || tid === '__rs_ov_fade') return;
      moving = true; mx = e.clientX; my = e.clientY;
      const r = host.getBoundingClientRect(); ox = r.left; oy = r.top;
      host.style.transform = 'none';
      host.style.left = ox + 'px';
      host.style.top = oy + 'px';
      host.style.bottom = 'auto';
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (!moving) return;
      const r = host.getBoundingClientRect();
      const nx = Math.min(Math.max(0, ox + e.clientX - mx), Math.max(0, innerWidth - r.width));
      const ny = Math.min(Math.max(0, oy + e.clientY - my), Math.max(0, innerHeight - r.height));
      host.style.left = nx + 'px';
      host.style.top = ny + 'px';
    });
    window.addEventListener('mouseup', () => {
      if (!moving) return;
      moving = false;
      try { chrome.storage.local.set({ rs_ovPos: { left: host.style.left, top: host.style.top } }); } catch (e) {}
    });

    overlayTick = (clock, total, paused) => {
      totalDur = total || totalDur;
      totT.textContent = fmt(total);
      if (!dragging) {
        curT.textContent = fmt(clock);
        seek.value = total ? Math.round((clock / total) * 1000) : 0;
      }
      localPaused = paused;
      ovSyncBtn();
      const audioMuted = Audio2.ready && Audio2.ctx && Audio2.ctx.state === 'suspended';
      if (mode === 'playing' && audioMuted) {
        status.innerHTML = '<span style="color:#e8743b;cursor:pointer"></span>';
        status.firstChild.textContent = ovT('ov_audioBlocked', '🔇 点▶启用解说声');
      } else if (mode !== 'playing') {
        status.textContent = ovT('ov_idle', '待机');
      }
    };
  }
  let overlayTick = null;

  function notifyPopup(msg) {
    if (playingForPreview) {
      if (msg.type === 'mode') return;
      if (msg.type === 'tick') msg = { type: 'ed_tick', cur: msg.clock, total: msg.total, playing: !msg.paused, end: !!msg.ended };
    }
    try { const p = chrome.runtime.sendMessage(msg); if (p && p.catch) p.catch(() => {}); } catch (e) {}
    if (msg.type === 'tick' && overlayTick) {
      try { overlayTick(msg.clock, msg.total, msg.paused); } catch (e) {}
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'dlProgress') { notifyPopup({ type: 'dlProgress', pct: msg.pct }); return; }
    if (msg.type === 'sync_tick') { onSlaveReport(msg.report); return; }
    switch (msg.cmd) {
      case 'startRecording':   startRecording(); break;
      case 'resumeFromImport': resumeFromImport(msg.payload); break;
      case 'pauseRecording':   pauseRecording(); break;
      case 'resumeRecording':  resumeRecording(); break;
      case 'stopRecording':    stopRecording(); break;
      case 'exportVideo':      exportVideo(); break;
      case 'startPlayback':    startPlayback(msg.payload); break;
      case 'loadReactionFile': loadReactionFile(msg.url, msg.offset); break;
      case 'pausePlayback':    pausePlayback(); break;
      case 'setPlayPaused':    msg.paused ? pausePlayback() : resumePlayback(); break;
      case 'resumePlayback':   resumePlayback(); break;
      case 'seekPlayback':     seekToClock(msg.t); break;
      case 'setVolume':
        reactionVolume = (typeof msg.volume === 'number') ? msg.volume : reactionVolume;
        if (dualOn) chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'volume', arg: Math.min(1, reactionVolume) }).catch(()=>{});
        else Audio2.setVolume(reactionVolume);
        try { chrome.storage.local.set({ ui_reactionVolume: reactionVolume }); } catch (e) {}
        break;
      case 'setOffset':
        if (dualOn) dualOffset = +msg.offset || 0;
        else playOffset = +msg.offset || 0;
        break;
      case 'stopPlayback':     stopPlayback(); break;
      case 'openOverlay':      mountOverlay(); break;
      case 'exportAudio':      exportAudio(); break;
      case 'exportAudioOnly':  exportAudioOnly(); break;
      case 'exportLog':        exportLog(); break;
      case 'getLogForUpload':  getFlatEvents().then(f => sendResponse({ events: f.events, duration: f.duration, source: f.source })); return true;
      case 'checkAudio':       checkAudio(msg.payload).then(r => sendResponse(r)); return true;
      case 'adState': {
        let ad = null; try { ad = (typeof A.isAd === 'function') ? adActive() : null; } catch (e) {}
        const v = (typeof A.getVideo === 'function' && A.getVideo()) || document.querySelector('video');
        sendResponse({ ad, hasVideo: !!v, currentTime: v ? +v.currentTime.toFixed(2) : null, duration: v && isFinite(v.duration) ? +v.duration.toFixed(1) : null, paused: v ? v.paused : null, rate: v ? v.playbackRate : null });
        return true;
      }
      case 'listDevices': {
        (async () => {
          try {
            const perm = await micPermState();
            const d = await listAudioDevices();
            const prefs = await loadAudioPrefs();
            sendResponse({ ok: true, perm, inputs: d.inputs, outputs: d.outputs, hasLabels: d.hasLabels, prefs, mode,
                           current: micCurrent(), micSilent: micSilentShown, micCheckP: micCheckTimer ? micCheckP : null,
                           diag: { ctx: micAudioCtx ? micAudioCtx.state : null, ports: micPorts.size, timer: !!micTimer, rms: micLastRms,
                                   muted: !!(micTrack && micTrack.muted), enabled: !!(micTrack && micTrack.enabled), analyser: !!micAnalyser, src: !!micSrc } });
          } catch (e) { sendResponse({ ok: false, msg: String(e && e.message || e) }); }
        })();
        return true;
      }
      case 'requestMicPerm': {
        (async () => {
          try {
            const st = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (micPorts.size && mode !== 'recording' && mode !== 'paused') { adoptMicStream(st, ''); startMicTimer(); }
            else st.getTracks().forEach(t => t.stop());
            sendResponse({ ok: true, perm: await micPermState() });
          } catch (e) { sendResponse({ ok: false, perm: await micPermState(), reason: String(e && e.name || e) }); }
        })();
        return true;
      }
      case 'setMic':    { switchMic(msg.id || '').then(sendResponse); return true; }
      case 'setOutput': {
        (async () => {
          await saveAudioPrefs({ outId: msg.id || '' });
          const applied = Audio2.ctx ? await applyOutputSink(Audio2.ctx, msg.id || '') : null;
          sendResponse({ ok: true, applied });
        })();
        return true;
      }
      case 'testTone':  { playTestTone(msg.id || '').then(sendResponse); return true; }
      case 'test_video': {
        if (!TEST_HOOKS) { sendResponse({ __err: 'test hooks off' }); return true; }
        const v = (typeof A.getVideo === 'function' && A.getVideo()) || null;
        if (!v) { sendResponse({ ok: false, hasVideo: false }); return true; }
        try {
          switch (msg.op) {
            case 'play':   { const p = v.play(); if (p && p.catch) p.catch(() => {}); break; }
            case 'pause':  v.pause(); break;
            case 'seek':   v.currentTime = Math.max(0, +msg.arg || 0); break;
            case 'seekBy': v.currentTime = Math.max(0, v.currentTime + (+msg.arg || 0)); break;
            case 'rate':   v.playbackRate = +msg.arg || 1; break;
            case 'volume': try { v.volume = +msg.arg; } catch (e) {} break;
            case 'mute':   try { v.muted = !!msg.arg; } catch (e) {} break;
            default: break;
          }
        } catch (e) {}
        sendResponse({ ok: true, hasVideo: true, ct: +v.currentTime.toFixed(2), paused: !!v.paused, rate: v.playbackRate, ready: v.readyState, bridge: !!v.__isBridge });
        return true;
      }
      case 'ed_import':        ed_import(msg.audioB64, msg.events, msg.total, msg.source); sendResponse({ ok: true }); return true;
      case 'ed_previewSeek':   ed_previewSeek(msg.newT, msg.play); break;
      case 'ed_previewPlay':   ed_previewPlay(); break;
      case 'ed_previewPause':  ed_previewPause(); break;
      case 'ed_mark':          ed_mark(msg.which, msg.newT); break;
      case 'ed_cut':           ed_cut(msg.mode); break;
      case 'ed_undo':          ed_undo(); break;
      case 'ed_resetCuts':     ed_resetCuts(); break;
      case 'ed_reset':         ed_reset(); break;
      case 'ed_export':        ed_export(msg.kind); break;
      case 'ed_getState':      sendResponse(ed_getState()); return true;
      case 'downloadAudio':    downloadSegmentAudio(msg.segNo); break;
      case 'sync_beSlave':     setSlaveMode(msg.on); sendResponse({ ok: true, snap: slaveSnap() }); return true;
      case 'sync_exec':        sendResponse(slaveExec(msg.action, msg.arg)); return true;
      case 'sync_startDual':   startDualPlayback(msg.events, msg.offset); break;
      case 'sync_snap':        sendResponse(slaveSnap()); return true;
      case 'toggleControls':
        hideCtrlPref = !!msg.hide;
        hideControls(hideCtrlPref);
        break;
      case 'reset':            resetAll(); break;
      case 'getState':
        chrome.storage.local.get(STORAGE_KEY, async (r) => {
          const s = r[STORAGE_KEY] || {};
          let audioMissing = false;
          if (mode === 'idle' && s.payload) {
            try { const c = await checkAudio(s.payload); audioMissing = c.total > 0 && c.missing > 0; } catch (e) {}
          }
          if (mode === 'idle' && Array.isArray(s.priorSegments) && !priorSegments.length) {
            priorSegments = s.priorSegments;
          }
          if (!lastSavedAt && s.savedAt) lastSavedAt = s.savedAt;
          const _v = (typeof A.getVideo === 'function' && A.getVideo()) ||
                     document.querySelector('video') || deepFindVideoSafe();
          const _wasm = !!document.querySelector('fake-iframe-video, [wasmloglevel]');
          const pv = playingForPreview;
          sendResponse({ mode: pv ? 'idle' : mode, platform: A.name, videoId: A.getVideoId(),
                         events: (pv && savedReplay ? savedReplay.events : events).length, payload: s.payload || null, payloadAt: s.savedAt || 0, audioMissing,
                         hideControls: hideCtrlPref,
                         hasVideo: !!_v,
                         wasmKernel: !_v && _wasm,
                         totalDur: +((pv ? (savedReplay ? savedReplay.totalDur : 0) : totalDur) || 0).toFixed(2),
                         playPaused: pv ? false : playPaused,
                         clock: (mode === 'playing' && !pv) ? +masterClock().toFixed(2) : 0,
                         recSeconds: (mode === 'recording' || mode === 'paused') ? +(priorTotalDur + recClock()).toFixed(1) : 0,
                         micHistory: (mode === 'recording' || mode === 'paused') ? micLevelHistory.slice() : null });
        });
        return true;
    }
  });

  let slaveOn = false;
  let slaveTimer = null;

  function slaveSnap() {
    const v = getVideo();
    return {
      found: !!v,
      currentTime: v ? +v.currentTime.toFixed(3) : null,
      duration: v && isFinite(v.duration) ? +v.duration.toFixed(2) : null,
      paused: v ? v.paused : null,
      rate: v ? v.playbackRate : null,
      muted: v ? v.muted : null,
      href: location.href,
      platform: (A && A.name) ? A.name : '',
      videoId: (A && A.getVideoId) ? A.getVideoId() : ''
    };
  }

  let slaveDriven = false, slaveGuardVideo = null;
  let slaveVid = '', slaveForeignPaused = '';
  function slaveCurVid() { try { return (A && A.getVideoId) ? (A.getVideoId() || '') : ''; } catch (e) { return ''; } }
  function slaveUntouched() { try { return navigator.userActivation ? !navigator.userActivation.hasBeenActive : document.hidden; } catch (e) { return false; } }
  function slaveGuardOnPlay() { if (slaveOn && !slaveDriven && slaveUntouched()) { try { this.pause(); } catch (e) {} } }
  function bindSlaveGuard(v) {
    if (slaveGuardVideo === v) return;
    if (slaveGuardVideo) slaveGuardVideo.removeEventListener('play', slaveGuardOnPlay);
    slaveGuardVideo = v; v.addEventListener('play', slaveGuardOnPlay);
    if (!slaveDriven && slaveUntouched() && !v.paused) { try { v.pause(); } catch (e) {} }
  }
  function setSlaveMode(on) {
    slaveOn = !!on;
    if (slaveTimer) { clearInterval(slaveTimer); slaveTimer = null; }
    if (!slaveOn) { slaveDriven = false; if (slaveGuardVideo) { slaveGuardVideo.removeEventListener('play', slaveGuardOnPlay); slaveGuardVideo = null; } }
    slaveVid = slaveOn ? slaveCurVid() : ''; slaveForeignPaused = '';
    if (slaveOn) {
      slaveTimer = setInterval(() => {
        const v = getVideo();
        if (!v) return;
        bindSlaveGuard(v);
        const vid = slaveCurVid();
        if (!slaveVid && vid) slaveVid = vid;
        if (vid && slaveVid && vid !== slaveVid) {
          const byUser = (() => { try { return !!(navigator.userActivation && navigator.userActivation.isActive); } catch (e) { return false; } })();
          if (byUser) slaveForeignPaused = vid;
          else if (slaveForeignPaused !== vid && !v.paused) { try { v.pause(); } catch (e) {} slaveForeignPaused = vid; }
        } else slaveForeignPaused = '';
        chrome.runtime.sendMessage({
          cmd: 'sync_report',
          report: {
            vid,
            ct: +v.currentTime.toFixed(3),
            paused: v.paused,
            rate: v.playbackRate,
            perf: performance.now(),
            wall: Date.now(),
            duration: isFinite(v.duration) ? +v.duration.toFixed(2) : null,
            ended: !!v.ended,
            snap: { href: location.href, paused: v.paused, currentTime: +v.currentTime.toFixed(3) }
          }
        });
      }, 100);
    }
  }

  function slaveExec(action, arg) {
    slaveDriven = true;
    const v = getVideo();
    if (!v) return { ok: false, reason: 'no_video' };
    try {
      if (action === 'pause') v.pause();
      else if (action === 'play') { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      else if (action === 'seek') {
        v.currentTime = Math.max(0, arg);
        const p = v.play(); if (p && p.catch) p.catch(() => {});
      }
      else if (action === 'rate') v.playbackRate = arg;
      else if (action === 'volume') { v.volume = Math.max(0, Math.min(1, arg)); v.muted = false; }
      return { ok: true, snap: slaveSnap() };
    } catch (e) { return { ok: false, reason: String(e && e.name || e) }; }
  }

  let dualOn = false;
  let dualHoldB = false, dualHoldReleasedAt = 0;
  let dualBridgeStuckSince = 0, dualBridgeKickAt = 0;
  let dualBridgeSeekAt = 0, dualBridgeTrimAt = 0;
  let dualAdHold = false;
  let dualShortNoticed = false, dualEndNoticed = false;
  const AD_RELEASE_MS = 3500;
  let _adLastTrue = 0;
  function adActive() {
    let a = false;
    try { a = (typeof A.isAd === 'function') && !!A.isAd(); } catch (e) {}
    const now = performance.now();
    if (a) _adLastTrue = now;
    return a || (_adLastTrue > 0 && now - _adLastTrue < AD_RELEASE_MS);
  }
  let _adHoldStuckSince = 0, _adHoldSuspended = false;
  function adHoldByAdapter() {
    if (typeof A.isAdForHold !== 'function') return false;
    try { return !!A.isAdForHold(); } catch (e) { return false; }
  }
  function adHoldCanPauseVideo(v) {
    if (adHoldByAdapter()) return false;
    if (!adActive()) { _adHoldStuckSince = 0; _adHoldSuspended = false; return true; }
    if (A.adInMainVideo) return false;
    if (_adHoldSuspended) return false;
    if (v && v.paused && !v.__isBridge) {
      let otherPlaying = false;
      try { otherPlaying = [...document.querySelectorAll('video')].some(x => x !== v && !x.paused && x.currentTime > 0); } catch (e) {}
      if (otherPlaying) _adHoldStuckSince = 0;
      else if (!_adHoldStuckSince) _adHoldStuckSince = performance.now();
      else if (performance.now() - _adHoldStuckSince > 8000) { _adHoldSuspended = true; try { console.log('[Reaction Ember] 广告期原片被按住 8 秒且没有别的视频在播,疑似广告就在这个 <video> 里,停止按住原片'); } catch (e) {} return false; }
    } else _adHoldStuckSince = 0;
    return true;
  }
  let dualEvents = [];
  let dualOffset = 0;
  let dualVid = null;
  let dualPartSwitching = false;
  let dualRafId = null;
  let fragileSeekSince = 0;
  let lastReport = null;
  let lastReportLocalPerf = 0;

  let dualBVid = '', dualBSwitchNoticed = false;
  function onSlaveReport(r) {
    if (!r) return;
    if (dualOn && r.vid) {
      if (!dualBVid) {
        dualBVid = r.vid;
        try { chrome.storage.local.get('dual_session', (x) => { const d = x && x.dual_session; if (d && d.active && dualOn) chrome.storage.local.set({ dual_session: Object.assign({}, d, { bVid: dualBVid }) }); }); } catch (e) {}
      } else if (r.vid !== dualBVid) {
        if (lastReport && !lastReport.ended) {
          const nearEnd = lastReport.duration && dualMasterClock() >= lastReport.duration - 1.5;
          if (!dualBSwitchNoticed && !nearEnd) {
            dualBSwitchNoticed = true;
            notifyPersist({ key: 'dual_bSwitched' });
            try { showPageBanner(ovT('dual_bSwitched', 'reaction 标签页换成了别的视频,复现已停在这里。回到 reaction 视频即可继续。')); } catch (e) {}
          }
          if (!lastReport.paused) {
            lastReport = Object.assign({}, lastReport, { ct: Math.min(dualMasterClock(), lastReport.duration || Infinity), paused: true });
            lastReportLocalPerf = performance.now();
          }
        }
        return;
      }
      if (lastReport && lastReport.ended && lastReport.vid === r.vid && !r.ended && r.paused) return;
      dualBSwitchNoticed = false;
    }
    lastReport = r;
    lastReportLocalPerf = performance.now();
  }

  function dualMasterClock() {
    if (!lastReport) return 0;
    if (lastReport.paused) return lastReport.ct;
    const elapsed = (performance.now() - lastReportLocalPerf) / 1000;
    return lastReport.ct + elapsed * (lastReport.rate || 1);
  }

  function dualMasterPaused() { return lastReport ? !!lastReport.paused : true; }

  let _dualCursor = 0;
  function dualFindIdx(bClock) {
    if (_dualCursor >= dualEvents.length || dualEvents[_dualCursor].t > bClock) _dualCursor = 0;
    while (_dualCursor + 1 < dualEvents.length && dualEvents[_dualCursor + 1].t <= bClock) _dualCursor++;
    return _dualCursor;
  }
  function dualExpectedSrc(bClock) {
    if (!dualEvents.length) return 0;
    const i = dualFindIdx(bClock);
    const prev = dualEvents[i];
    const paused = (prev.action === 'pause');
    let pos = prev.src;
    if (!paused) pos += (bClock - prev.t) * (prev.rate || 1);
    return Math.max(0, pos + dualOffset);
  }

  function dualExpectedPart(bClock) {
    if (!dualEvents.length) return 1;
    const i = dualFindIdx(bClock);
    if (dualEvents[i].p != null) return dualEvents[i].p;
    for (let j = i; j >= 0; j--) if (dualEvents[j].p != null) return dualEvents[j].p;
    return 1;
  }

  function dualExpectedRate(bClock) {
    if (!dualEvents.length) return 1;
    return dualEvents[dualFindIdx(bClock)].rate || 1;
  }

  function dualIsPausedSeg(bClock) {
    if (!dualEvents.length) return false;
    return dualEvents[dualFindIdx(bClock)].action === 'pause';
  }

  async function startDualPlayback(events, offset) {
    holdPausedStop(); hidePageBanner();
    dualEvents = Array.isArray(events) ? events.slice().sort((a, b) => a.t - b.t) : [];
    dualOffset = +offset || 0;
    if (!dualEvents.length) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noEventsJson', '没有可复现的事件(JSON 为空)') }); return; }
    if (playingForPreview || (mode === 'playing' && !dualOn)) stopPlayback();
    if (dualOn) stopDualPlayback();
    dualShortNoticed = false; dualEndNoticed = false;
    dualBVid = ''; dualBSwitchNoticed = false;
    resetPartState();

    notifyPopup({ type: 'loading', on: true, text: ovT('cs_detectOrig', '正在检测原片视频…') });
    const v = await waitForVideo(8000);
    notifyPopup({ type: 'loading', on: false });
    if (!v) { notifyPopup({ type: 'exportDone', ok: false, msg: ovT('cs_noOrigVideo', '未检测到原片视频。请确认原片已打开并开始播放。') }); return; }

    chrome.runtime.sendMessage({ cmd: 'sync_beMaster' }).catch(()=>{});

    chrome.runtime.sendMessage({ cmd: 'replay_claim' }).catch(() => {});
    dualOn = true;
    mode = 'playing';
    dualVid = A.getVideoId();
    chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'volume', arg: Math.min(1, reactionVolume) }).catch(()=>{});
    const total = dualEvents[dualEvents.length - 1].t;
    chrome.storage.local.set({ dual_session: { events: dualEvents, offset: dualOffset, active: true, vid: dualVid } });
    notifyPopup({ type: 'mode', mode });
    notifyPopup({ type: 'tick', clock: 0, total: +total.toFixed(2), paused: false, target: 0, actual: 0, drift: 0, dual: true });
    if (!dualRafId) dualLoop();
  }

  function tryRestoreDualSession() {
    chrome.storage.local.get('dual_session', (r) => {
      const s = r && r.dual_session;
      if (s && s.active && Array.isArray(s.events) && s.events.length && !dualOn) {
        const curVid = A.getVideoId();
        if (s.vid && curVid && s.vid !== curVid) {
          chrome.runtime.sendMessage({ cmd: 'sync_clearSlave' }).catch(()=>{});
          chrome.storage.local.remove(['dual_session', 'sync_masterTabId']);
          return;
        }
        dualEvents = s.events.slice().sort((a, b) => a.t - b.t);
        dualOffset = +s.offset || 0;
        dualVid = s.vid || curVid;
        dualBVid = s.bVid || ''; dualBSwitchNoticed = false;
        chrome.runtime.sendMessage({ cmd: 'sync_beMaster' }).catch(()=>{});
        chrome.runtime.sendMessage({ cmd: 'replay_claim' }).catch(() => {});
        dualOn = true;
        mode = 'playing';
        const total = dualEvents[dualEvents.length - 1].t;
        notifyPopup({ type: 'mode', mode });
        notifyPopup({ type: 'tick', clock: 0, total: +total.toFixed(2), paused: true, target: 0, actual: 0, drift: 0, dual: true });
        if (!dualRafId) dualLoop();
      }
    });
  }

  const DUAL_SOFT = 0.20, DUAL_HARD = 0.60;
  let dualSeekArmed = false;
  let dualLastNotify = 0;

  function dualNotify(obj) {
    const now = performance.now();
    if (now - dualLastNotify < 200) return;
    dualLastNotify = now;
    notifyPopup(obj);
  }

  function dualLoop() {
    if (!dualOn) { dualRafId = null; return; }

    if (A.parseId && A.getVideoId && dualVid) {
      const curBV = A.parseId(A.getVideoId()).bv;
      const myBV = A.parseId(dualVid).bv;
      if (myBV && curBV && curBV !== myBV) {
        stopDualPlayback();
        chrome.runtime.sendMessage({ cmd: 'sync_clearSlave' }).catch(()=>{});
        return;
      }
    }

    const v0 = getVideo();
    const bClock0 = dualMasterClock();
    const total = dualEvents.length ? dualEvents[dualEvents.length - 1].t : 0;
    const bDur = (lastReport && lastReport.duration) || 0;
    const totalShown = Math.max(total, bDur);
    if (!dualShortNoticed && bDur > 0 && total - bDur > 5) {
      dualShortNoticed = true;
      notifyPersist({ key: 'dual_bShort', vars: { sec: Math.round(total - bDur) } });
    }

    const pd = partDrive(dualEvents, bClock0, dualVid, total, true);
    if (pd === 'end') {
      stopDualPlayback();
      chrome.runtime.sendMessage({ cmd: 'sync_clearSlave' }).catch(()=>{});
      return;
    }
    if (pd === 'switching') { dualRafId = requestAnimationFrame(dualLoop); return; }

    const v = getVideo();
    if (!v) { dualRafId = requestAnimationFrame(dualLoop); return; }

    if (uiSeekBusy) { dualRafId = requestAnimationFrame(dualLoop); return; }

    const bClock = dualMasterClock();
    const bPaused = dualMasterPaused();

    if ((A.fragileSeek || v.__isBridge) && v.seeking) {
      if (fragileSeekSince === 0) fragileSeekSince = performance.now();
      if (performance.now() - fragileSeekSince < FRAGILE_SEEK_MAX_WAIT) {
        dualNotify({ type: 'tick', clock: +bClock.toFixed(2), total: +totalShown.toFixed(2),
                      paused: v.paused, target: +dualExpectedSrc(bClock).toFixed(2),
                      actual: +v.currentTime.toFixed(2), drift: 0, dual: true });
        dualRafId = requestAnimationFrame(dualLoop);
        return;
      }
    } else {
      fragileSeekSince = 0;
    }

    const bEnded = !!(lastReport && lastReport.ended) || bClock >= totalShown - 0.3;
    if (bEnded) {
      if (!dualEndNoticed) {
        dualEndNoticed = true;
        const left = total - bClock;
        if (left > 5 && !dualBSwitchNoticed) {
          const n = Math.round(left);
          notifyPersist({ key: 'dual_bEndedShort', vars: { sec: n } });
          try { showPageBanner(ovT('dual_bEndedShort', 'reaction 视频已播完,复现结束。日志里还有 {sec} 秒操作没有复现(reaction 视频比日志短)。').replace(/\{sec\}/g, n)); } catch (e) {}
        }
      }
      const endSrc = dualExpectedSrc(bClock);
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - endSrc) > 0.6) seekTo(v, endSrc);
      dualNotify({ type: 'tick', clock: +Math.min(bClock, totalShown).toFixed(2), total: +totalShown.toFixed(2), paused: true,
                    target: +endSrc.toFixed(2), actual: +v.currentTime.toFixed(2), drift: 0, dual: true, ended: true });
      dualRafId = requestAnimationFrame(dualLoop);
      return;
    }

    {
      const adNow = adActive();
      if (adNow) {
        if (!v.paused && adHoldCanPauseVideo(v)) { try { v.pause(); } catch (e) {} }
        if (!dualAdHold) {
          dualAdHold = true;
          if (!bPaused) chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'pause' }).catch(()=>{});
        }
        dualNotify({ type: 'tick', clock: +bClock.toFixed(2), total: +totalShown.toFixed(2), paused: false,
                      target: +dualExpectedSrc(bClock).toFixed(2), actual: +v.currentTime.toFixed(2), drift: 0, dual: true, ad: true });
        dualRafId = requestAnimationFrame(dualLoop);
        return;
      } else if (dualAdHold) {
        dualAdHold = false; dualHoldReleasedAt = performance.now();
        chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'play' }).catch(()=>{});
      }
    }

    if (v.__isBridge) {
      const pausedSegNow = dualIsPausedSeg(bClock);
      if (dualHoldB) {
        if (!v.__stalled || pausedSegNow) {
          dualHoldB = false; dualHoldReleasedAt = performance.now(); dualBridgeStuckSince = 0;
          chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'play' }).catch(()=>{});
        } else {
          if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
          const nowK = performance.now();
          if (!dualBridgeStuckSince) dualBridgeStuckSince = nowK;
          else if (nowK - dualBridgeStuckSince > 3000 && nowK - dualBridgeKickAt > 6000) {
            dualBridgeKickAt = nowK;
            try {
              const kickTo = dualExpectedSrc(bClock);
              v.currentTime = Math.abs(v.currentTime - kickTo) > 1 ? kickTo : v.currentTime + 0.05;
              console.log('[Reaction Ember] 腾讯原片卡住 3 秒没动,seek 踢一下 →', +v.currentTime.toFixed(2));
            } catch (e) {}
          }
          dualNotify({ type: 'tick', clock: +bClock.toFixed(2), total: +totalShown.toFixed(2), paused: false,
                        target: +dualExpectedSrc(bClock).toFixed(2), actual: +v.currentTime.toFixed(2), drift: 0, dual: true, buffering: true });
          dualRafId = requestAnimationFrame(dualLoop);
          return;
        }
      } else if (v.__stalled && !bPaused && !pausedSegNow) {
        dualHoldB = true;
        chrome.runtime.sendMessage({ cmd: 'sync_control', action: 'pause' }).catch(()=>{});
        dualRafId = requestAnimationFrame(dualLoop);
        return;
      }
    }

    if (bPaused && performance.now() - dualHoldReleasedAt > 600) {
      if (!v.paused) v.pause();
      dualNotify({ type: 'tick', clock: +bClock.toFixed(2), total: +totalShown.toFixed(2), paused: true,
                    target: +dualExpectedSrc(bClock).toFixed(2), actual: +v.currentTime.toFixed(2), drift: 0, dual: true });
      dualRafId = requestAnimationFrame(dualLoop);
      return;
    }

    const target = dualExpectedSrc(bClock);
    const rate = dualExpectedRate(bClock);
    const pausedSeg = dualIsPausedSeg(bClock);

    if (pausedSeg) {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - target) > (v.__isBridge ? 2.5 : DUAL_HARD)) { seekTo(v, target); if (v.__isBridge) dualBridgeSeekAt = performance.now(); }
    } else if (v.__isBridge) {
      const drift = v.currentTime - target;
      const nowB = performance.now();
      const lim = 2.5 * Math.max(1, rate);
      if (Math.abs(drift) > 10) {
        seekTo(v, target); dualBridgeSeekAt = nowB;
      } else if (Math.abs(drift) > lim && nowB - dualBridgeSeekAt > 3000 && nowB - dualBridgeTrimAt > 5000) {
        seekTo(v, target); dualBridgeSeekAt = nowB; dualBridgeTrimAt = nowB;
      }
      if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = rate;
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    } else {
      const drift = v.currentTime - target;
      if (Math.abs(drift) > DUAL_HARD) {
        seekTo(v, target);
        if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = rate;
      } else if (noRateTrim(v) && Math.abs(drift) > DUAL_SOFT * 2) {
        seekTo(v, target);
      } else if (Math.abs(drift) > DUAL_SOFT && !A.fragileSeek && !noRateTrim(v)) {
        const want = rate * (drift > 0 ? 0.95 : 1.05);
        if (Math.abs(v.playbackRate - want) > 0.01) v.playbackRate = want;
      } else {
        if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = rate;
      }
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    }

    dualNotify({ type: 'tick', clock: +bClock.toFixed(2), total: +totalShown.toFixed(2), paused: false,
                  target: +target.toFixed(2), actual: +v.currentTime.toFixed(2),
                  drift: +(v.currentTime - target).toFixed(2), dual: true });
    dualRafId = requestAnimationFrame(dualLoop);
  }

  function stopDualPlayback() {
    dualOn = false;
    dualHoldB = false; dualAdHold = false; dualShortNoticed = false; dualEndNoticed = false;
    dualBridgeStuckSince = 0; dualBridgeKickAt = 0; dualBridgeSeekAt = 0; dualBridgeTrimAt = 0;
    dualVid = null; dualBVid = ''; dualBSwitchNoticed = false;
    chrome.runtime.sendMessage({ cmd: 'replay_release' }).catch(() => {});
    if (dualRafId) { cancelAnimationFrame(dualRafId); dualRafId = null; }
    chrome.storage.local.remove('dual_session');
    mode = 'idle';
    notifyPopup({ type: 'mode', mode });
    notifyPopup({ type: 'dual_stopped' });
  }

  chrome.storage.local.get('sync_slaveTabId', () => {
    chrome.runtime.sendMessage({ cmd: 'sync_amISlave' }, (r) => {
      if (chrome.runtime.lastError) return;
      if (r && r.yes) { setSlaveMode(true); return; }
      chrome.runtime.sendMessage({ cmd: 'sync_amIMaster' }, (r2) => {
        if (chrome.runtime.lastError) return;
        if (r2 && r2.yes) tryRestoreDualSession();
      });
    });
  });

  let _guardLastBV = '';
  setInterval(() => {
    if (!A.parseId || !A.getVideoId) return;
    const curBV = A.parseId(A.getVideoId()).bv;
    if (!curBV) return;
    if (mode === 'playing' && !dualOn && playStartBV) {
      if (curBV !== playStartBV) {
        stopPlayback();
        try { chrome.storage.local.set({ rs_fileEnded: true }); } catch (e) {}
        notifyPopup({ type: 'fileEnded', reason: 'switched' });
        return;
      }
    }
    if (dualOn && dualVid) {
      const myBV = A.parseId(dualVid).bv;
      if (myBV && curBV !== myBV) {
        stopDualPlayback();
        chrome.runtime.sendMessage({ cmd: 'sync_clearSlave' }).catch(()=>{});
        return;
      }
    }
    _guardLastBV = curBV;
  }, 500);

  console.log('[Reaction Ember] ready on', A.name);

  function checkAutoSync() {
    try {
      let raw = null;
      const m = location.hash.match(/[#&]rsync=([^&]+)/);
      let saved = null;
      try { saved = sessionStorage.getItem('__re_rsync'); if (saved) sessionStorage.removeItem('__re_rsync'); } catch (e) {}
      raw = m ? m[1] : saved;
      if (!raw) return;
      let cfg;
      try { cfg = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(raw))))); } catch (e) { return; }
      if (!cfg || !cfg.reactionUrl) return;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
      notifyPersist({ key: 'auto_preparing' });
      holdPausedStart(60000);
      chrome.runtime.sendMessage({ cmd: 'auto_setup', reactionUrl: cfg.reactionUrl }, (resp) => {
        if (!resp || !resp.ok) { notifyPersist({ key: 'auto_failOpen' }); return; }
        autoPrepareDual();
      });
    } catch (e) {}
  }
  function autoPrepareDual() {
    try { chrome.storage.local.set({ rs_autoReady: { videoId: A.getVideoId(), platform: A.name, ts: Date.now() } }); } catch (e) {}
    notifyPersist({ key: 'auto_ready' });
    showPageBanner(ovT('auto_ready', '配对完成。请切到 reaction 视频标签点一次播放,再回到本扩展的「复现 → 双标签模式」确认「从标签:已设置」,最后在原片标签点「开始双标签复现」。'));
  }

  let holdVideo = null, holdUntil = 0;
  let holdWePaused = null;
  function holdOnPlay() { const v = this; if (performance.now() < holdUntil && mode !== 'playing' && adHoldCanPauseVideo(v)) { try { v.pause(); holdWePaused = v; } catch (e) {} } }
  function holdPausedStart(ms) {
    holdUntil = performance.now() + ms;
    const bind = () => {
      const v = getVideo(); if (!v) return;
      if (holdVideo && holdVideo !== v) holdVideo.removeEventListener('play', holdOnPlay);
      holdVideo = v; v.removeEventListener('play', holdOnPlay); v.addEventListener('play', holdOnPlay);
      if (!v.paused && adHoldCanPauseVideo(v)) { try { v.pause(); holdWePaused = v; } catch (e) {} }
    };
    bind();
    const timer = setInterval(() => {
      const adByAdapter = adHoldByAdapter();
      if (adByAdapter) holdUntil = Math.max(holdUntil, performance.now() + 5000);
      if (adByAdapter && holdWePaused && !holdWePaused.__isBridge && holdWePaused.paused) {
        try { const p = holdWePaused.play(); if (p && p.catch) p.catch(() => {}); console.log('[Reaction Ember] 开页按住按到了贴片,放回去让它播完'); } catch (e) {}
        holdWePaused = null;
      }
      const adNow = adActive() || adByAdapter;
      if ((performance.now() >= holdUntil && !adNow) || mode === 'playing') { clearInterval(timer); holdPausedStop(); return; }
      bind();
    }, 500);
  }
  function holdPausedStop() { holdUntil = 0; holdWePaused = null; if (holdVideo) { holdVideo.removeEventListener('play', holdOnPlay); holdVideo = null; } }

  let bannerEl = null;
  function showPageBanner(text) {
    hidePageBanner();
    const host = document.createElement('div'); host.id = '__rs_banner';
    host.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483646;max-width:640px;width:calc(100% - 32px);box-sizing:border-box;';
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = '<style>.b{font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#1f1b18;color:#f4ede4;border:1px solid #e8743b;border-radius:12px;padding:12px 38px 12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.45);position:relative}.b b{color:#e8743b}.x{position:absolute;top:8px;right:10px;cursor:pointer;color:#9a8e82;font-size:18px;line-height:1}.x:hover{color:#f4ede4}'
      + '.steps{margin-top:4px}.s{display:flex;gap:6px;margin-top:2px}.s span:first-child{color:#e8743b;flex:none}</style>'
      + '<div class="b"><b>Reaction Ember</b> · <span class="t"></span><span class="x" title="close">×</span></div>';
    const steps = text.split(/(?=[①②③④⑤])/);
    sh.querySelector('.t').textContent = steps.length > 1 ? steps[0].trim() : text;
    if (steps.length > 1) {
      const box = document.createElement('div'); box.className = 'steps';
      for (const st of steps.slice(1)) { const row = document.createElement('div'); row.className = 's'; const n = document.createElement('span'); n.textContent = st[0]; const t = document.createElement('span'); t.textContent = st.slice(1).trim(); row.append(n, t); box.appendChild(row); }
      sh.querySelector('.b').insertBefore(box, sh.querySelector('.x'));
    }
    sh.querySelector('.x').onclick = hidePageBanner;
    (document.body || document.documentElement).appendChild(host); bannerEl = host;
  }
  function hidePageBanner() { if (bannerEl) { try { bannerEl.remove(); } catch (e) {} bannerEl = null; } }
  setTimeout(checkAutoSync, 1200);
})();
