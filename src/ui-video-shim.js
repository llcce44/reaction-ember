(function () {
  'use strict';

  function parseClock(txt) {
    if (!txt) return NaN;
    const parts = String(txt).trim().split(':').map(x => parseInt(x, 10));
    if (parts.some(isNaN)) return NaN;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return NaN;
  }

  const BTAG = '__reFakeVideoBridge';

  function createBridgeShim() {
    let st = null, stAt = 0;
    let target = null;
    let seekTarget = null, seekAt = 0;
    let holdP = null, holdPAt = 0;
    let holdR = null, holdRAt = 0;
    const SEEK_WAIT = 6000, HOLD = 1500;
    let rawT = null, rawP = null, lastAdvanceAt = 0;
    const STALL_MS = 400;
    const stalled = () => rawT !== null && !rawP && (performance.now() - lastAdvanceAt) > STALL_MS;
    const events = new EventTarget();
    let lastPaused = null, lastT = null, lastAt = 0, lastR = null;
    let endedFired = false, readyFired = false;

    let topMode = false;
    addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d[BTAG] !== 1 || d.kind !== 'state') return;
      if (d.top === 1) {
        if (e.source !== window || e.origin !== location.origin) return;
        topMode = true; target = window;
      } else {
        if (topMode) return;
        let host = '';
        try { host = new URL(e.origin).hostname; } catch (err) { return; }
        if (!/(^|\.)gtimg\.cn$/.test(host)) return;
        if (e.source) target = e.source;
      }
      st = d.state; stAt = performance.now();
      const now = performance.now();
      if (rawT === null || Math.abs(st.t - rawT) > 0.001) lastAdvanceAt = now;
      rawT = st.t; rawP = !!st.p;
      if (seekTarget !== null) {
        if (Math.abs(st.t - seekTarget) < 1.5 || now - seekAt > SEEK_WAIT) seekTarget = null;
        else st.t = seekTarget;
      }
      if (holdP !== null) {
        if (st.p === holdP || now - holdPAt > HOLD) holdP = null; else st.p = holdP;
      }
      if (holdR !== null) {
        if (Math.abs((st.r || 1) - holdR) < 0.01 || now - holdRAt > HOLD) holdR = null; else st.r = holdR;
      }
      if (lastPaused === null) lastPaused = st.p;
      else if (st.p !== lastPaused) {
        lastPaused = st.p;
        events.dispatchEvent(new Event(st.p ? 'pause' : 'play'));
      }
      if (lastR !== null && st.r && Math.abs(st.r - lastR) > 0.01) {
        events.dispatchEvent(new Event('ratechange'));
      }
      lastR = st.r || 1;

      if (lastT !== null) {
        const dt = (stAt - lastAt) / 1000 * (st.r || 1);
        const dev = (st.t - lastT) - (st.p ? 0 : dt);
        if (dev < -1.0 || dev > 3.5) events.dispatchEvent(new Event('seeked'));
      }
      lastT = st.t; lastAt = stAt;

      if (!endedFired && isFinite(st.d) && st.d > 0 &&
          st.p && st.t >= st.d - 0.6) {
        endedFired = true;
        events.dispatchEvent(new Event('ended'));
      } else if (st.t < st.d - 2) {
        endedFired = false;
      }

      if (!readyFired && isFinite(st.d) && st.d > 0) {
        readyFired = true;
        events.dispatchEvent(new Event('loadeddata'));
        events.dispatchEvent(new Event('canplay'));
      }
    });

    const send = (cmd, arg) => {
      if (!target) return;
      try { target.postMessage({ [BTAG]: 1, kind: 'cmd', cmd, arg }, topMode ? location.origin : '*'); } catch (e) {}
    };

    const cur = () => {
      if (!st) return 0;
      if (st.p) return st.t;
      if (stalled()) return st.t;
      const el = (performance.now() - stAt) / 1000 * (st.r || 1);
      return st.t + Math.min(Math.max(0, el), 0.5);
    };

    return {
      __isBridge: true,
      __noRateTrim: true,
      get __alive() { return !!st && (performance.now() - stAt) < 2000; },
      get currentTime() { return cur(); },
      set currentTime(v) {
        v = Math.max(0, v);
        if (seekTarget !== null && Math.abs(v - seekTarget) < 1.0 && performance.now() - seekAt < SEEK_WAIT) return;
        send('seek', v); seekTarget = v; seekAt = performance.now();
        if (st) { st.t = v; stAt = performance.now(); }
      },
      get seeking() { return seekTarget !== null; },
      get __stalled() { return stalled(); },
      get duration() { return st && isFinite(st.d) ? st.d : 0; },
      get paused() { return st ? !!st.p : true; },
      get readyState() { return st ? 4 : 0; },
      get playbackRate() { return st && st.r ? st.r : 1; },
      set playbackRate(r) {
        if (holdR !== null && Math.abs(holdR - r) < 0.01 && performance.now() - holdRAt < HOLD) return;
        send('rate', r); holdR = r; holdRAt = performance.now(); if (st) st.r = r;
      },
      get volume() { return 1; }, set volume(_) {},
      get muted() { return false; }, set muted(_) {},
      get loop() { return false; }, set loop(_) {},
      play() {
        if (holdP === false && performance.now() - holdPAt < HOLD) return;
        send('play'); holdP = false; holdPAt = performance.now(); if (st) st.p = false;
      },
      pause() {
        if (holdP === true && performance.now() - holdPAt < HOLD) return;
        send('pause'); holdP = true; holdPAt = performance.now(); if (st) st.p = true;
      },
      addEventListener: (t, f, o) => events.addEventListener(t, f, o),
      removeEventListener: (t, f, o) => events.removeEventListener(t, f, o),
      dispatchEvent: (e) => events.dispatchEvent(e),
      offsetParent: document.body,
    };
  }

  let _bridgeShim = null;
  window.__ReactionSyncBridgeShim = function () {
    if (!_bridgeShim) _bridgeShim = createBridgeShim();
    return _bridgeShim;
  };
  try {
    if (window.top === window) window.__ReactionSyncBridgeShim();
  } catch (e) {}

})();
