(function () {
  'use strict';

  function deepFindVideos(root, out, depth) {
    out = out || []; depth = depth || 0;
    if (depth > 8) return out;
    let nodes;
    try { nodes = root.querySelectorAll('*'); } catch (e) { return out; }
    for (const el of nodes) {
      if (el.tagName === 'VIDEO') out.push(el);
      if (el.shadowRoot) deepFindVideos(el.shadowRoot, out, depth + 1);
    }
    return out;
  }

  function deepQueryVideo() {
    const vids = deepFindVideos(document);
    if (!vids.length) return null;
    if (vids.length === 1) return vids[0];
    const scored = vids.slice().sort((a, b) => {
      const da = isFinite(a.duration) ? a.duration : -1;
      const db = isFinite(b.duration) ? b.duration : -1;
      return db - da;
    });
    return scored[0];
  }

  const YouTubeAdapter = {
    name: 'youtube',
    adInMainVideo: true,



    getVideo() {
      return document.querySelector('.html5-main-video') ||
             document.querySelector('video');
    },

    getVideoId() {
      const u = new URL(location.href);
      const v = u.searchParams.get('v');
      if (v) return v;
      const m = u.pathname.match(/\/shorts\/([A-Za-z0-9_-]+)/);
      if (m) return m[1];
      return '';
    },

    isAd() {
      const player = document.querySelector('.html5-video-player');
      return !!(player && player.classList.contains('ad-showing'));
    },

    controlSelectors: [
      '.ytp-chrome-bottom',
      '.ytp-chrome-top',
      '.ytp-gradient-bottom',
      '.ytp-gradient-top',
      '.ytp-large-play-button',
      '.ytp-cued-thumbnail-overlay',
      '.ytp-pause-overlay',
      '.ytp-ce-element',
      '.iv-branding'
    ]
  };

  const BilibiliAdapter = {
    name: 'bilibili',



    getVideo() {
      return document.querySelector('.bpx-player-video-wrap video') ||
             document.querySelector('video');
    },

    getVideoId() {
      const m = location.pathname.match(/\/video\/([^/?#]+)/);
      const bv = m ? m[1] : '';
      if (!bv) return '';
      const p = new URLSearchParams(location.search).get('p') || '1';
      return `${bv}_p${p}`;
    },

    parseId(id) {
      const m = (id || '').match(/^(.+?)_p(\d+)$/);
      if (m) return { bv: m[1], p: parseInt(m[2], 10) };
      return { bv: id || '', p: 1 };
    },

    switchToPart(p) {
      const items = document.querySelectorAll('.video-pod__list .video-pod__item');
      if (items && items.length >= p && p >= 1) {
        const target = items[p - 1];
        if (target && !target.classList.contains('active')) {
          target.click();
        }
        return true;
      }
      return false;
    },

    hasParts() {
      return document.querySelectorAll('.video-pod__list .video-pod__item').length > 1;
    },

    partCount() {
      return document.querySelectorAll('.video-pod__list .video-pod__item').length;
    },

    isAd() {
      return false;
    },

    controlSelectors: [
      '.bpx-player-control-wrap',
      '.bpx-player-control-bottom',
      '.bpx-player-control-top',
      '.bpx-player-ending-related',
      '.bpx-player-cmd-dm-wrap'
    ]
  };

  const TencentAdapter = {
    name: 'qq',



    getVideo() {
      const vids = document.querySelectorAll('.txp_videos_container video');
      for (const v of vids) {
        const st = getComputedStyle(v);
        if (st.visibility !== 'hidden' && v.style.zIndex !== '-1') return v;
      }
      const real = vids[0] ||
             document.querySelector('#player-component')?.shadowRoot?.querySelector('video') ||
             document.querySelector('video') ||
             deepQueryVideo();
      if (real) return real;

      if (typeof window.__ReactionSyncBridgeShim === 'function') {
        const br = window.__ReactionSyncBridgeShim();
        if (br && br.__alive && br.duration > 0) return br;
      }

      return null;
    },

    getVideoId() {
      let m = location.pathname.match(/\/cover\/([^/]+)\/([^/.]+)\.html/);
      if (m) return m[1] + '_' + m[2];
      m = location.pathname.match(/\/page\/([^/.]+)\.html/);
      return m ? m[1] : '';
    },

    isAd() {
      return false;
    },

    isAdForHold() {
      try {
        const ad = document.querySelector('.txp_ad');
        if (!ad || !ad.offsetHeight || getComputedStyle(ad).display === 'none') return false;
        const cd = ad.querySelector('.txp_ad_countdown');
        return !!(cd && cd.offsetHeight && /\d/.test(cd.textContent || ''));
      } catch (e) { return false; }
    },

    controlSelectors: [
      '.plugin_ctrl_txp_bottom',
      '.plugin_ctrl_txp_gradient_bottom',
      '.txp_progress_bar_container',
      '.txp_controls',
      '.barrage-control-v2',
      '.player-play-title'
    ]
  };

  const MangoAdapter = {
    name: 'mgtv',



    getVideo() {
      return document.querySelector('.kernel-video-element video') ||
             document.querySelector('.mango-kernel-layer video') ||
             document.querySelector('video');
    },

    getVideoId() {
      const m = location.pathname.match(/\/b\/(\d+)\/(\d+)\.html/);
      return m ? (m[1] + '_' + m[2]) : '';
    },

    isAd() {
      const adVideo = document.querySelector(
        'mango-ad-layer .as_stage-item--video video, mango-ad-outter-layer .as_stage-item--video video');
      if (adVideo && adVideo.src && !adVideo.paused && adVideo.currentTime > 0) return true;
      const timer = document.querySelector('mango-ad-layer .as_video-modal_timer, mango-ad-outter-layer .as_video-modal_timer');
      if (timer && timer.offsetParent !== null) return true;
      return false;
    },

    controlSelectors: [
      'mango-control-bar',
      'mango-danmu-layer',
      'mango-player-state',
      'mango-danmu-modal-layer'
    ]
  };

  function iqPickVideo() {
    return document.querySelector('.iqp-player video.inner-video') ||
           document.querySelector('[data-player-hook="container"] video.inner-video') ||
           document.querySelector('.iqp-player video:not(.main-video)') ||
           document.querySelector('.iqp-player video') ||
           document.querySelector('[data-player-hook="container"] video') ||
           document.querySelector('video');
  }

  const IqGlobalAdapter = {
    name: 'iq',
    recordAdAsPause: true,

    progressBarSelector: '[data-player-hook="loadbar"]',

    getVideo: iqPickVideo,

    getVideoId() {
      const m = location.pathname.match(/^\/play\/(?:[^/]*-)?([a-z0-9]+)\/?$/i);
      return m ? m[1] : '';
    },

    getSlug() {
      const m = location.pathname.match(/\/play\/([^/?#]+)/);
      return m ? m[1] : '';
    },

    isAd() {
      const vids = Array.from(document.querySelectorAll('video'));
      const main = vids.find(v => /^blob:/.test(v.currentSrc || v.src || '')) || this.getVideo();
      let seen = false;
      for (const v of vids) {
        if (v === main) continue;
        const r = v.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (v.currentSrc || v.src)) { seen = true; break; }
      }
      const now = performance.now();
      if (seen) this.__adSeenAt = now;
      return seen || (this.__adSeenAt != null && now - this.__adSeenAt < 1500);
    },

    controlSelectors: [
      '[data-player-hook="bottom"]',
      '[data-player-hook="control"]',
      '[data-player-hook="loadbar"]',
      '[data-player-hook="topweb"]',
      '[data-player-hook="logo"]'
    ]
  };

  const IqiyiCnAdapter = {
    name: 'iqiyi',

    fragileSeek: true,

    getVideo: iqPickVideo,

    getVideoId() {
      const m = location.pathname.match(/^\/v_([a-z0-9]+)\.html$/i);
      return m ? m[1] : '';
    },

    isAd() {
      const visible = (el) => el && el.offsetParent !== null &&
                              getComputedStyle(el).display !== 'none';
      const root = document.querySelector('.iqp-player') ||
                   document.querySelector('[data-player-hook="container"]');
      const inPlayer = (sel) => root && visible(root.querySelector(sel));
      if (inPlayer('.countdown-topright') || inPlayer('.cd-time') ||
          inPlayer('.vip-doc-wrap')) return true;

      const v = this.getVideo();
      if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return false;
      const label = document.querySelector('[class*="webHead_time"]');
      const m = label && (label.textContent || '').match(/(\d+)\s*分钟/);
      if (m) {
        const declaredSec = parseInt(m[1], 10) * 60;
        if (declaredSec > 0 && v.duration < declaredSec * 0.5) return true;
      }
      return false;
    },

    controlSelectors: [
      '[class*="XPlayer_bottom"]',
      '[class*="defaultController_playCtrl"]',
      '[class*="progressBar_container"]',
      '[class*="webHead_container"]',
      '[class*="XPlayer_webLongHead"]',
      '#subtitleContainer',
      '[class*="XPlayer_adLayer"]',
      '[class*="watermark"]'
    ]
  };


  const WetvAdapter = {
    name: 'wetv',

    getVideo() {
      const vids = document.querySelectorAll('video');
      for (const v of vids) {
        if (v.offsetParent === null) continue;
        if (isFinite(v.duration) && v.duration > 0) return v;
      }
      return vids[0] || deepQueryVideo();
    },

    getVideoId() {
      const m = location.pathname.match(/\/play\/([^/?#]+)\/([^/?#-]+)/);
      return m ? (m[1] + '_' + m[2]) : '';
    },

    getSlug() {
      const m = location.pathname.match(/\/play\/[^/?#]+\/[^/?#-]+-([^/?#]+)/);
      return m ? decodeURIComponent(m[1]) : '';
    },

    isAd() {
      const ad = document.querySelector('.txp_ad, [class*="ad-countdown"], [class*="adCountdown"]');
      if (ad && ad.offsetParent !== null) return true;
      for (const v of document.querySelectorAll('video')) {
        if (v.offsetParent === null || v.paused) continue;
        if (/2mdn\.net|doubleclick\.net|googlesyndication\.com|googlevideo\.com\/videoplayback.*ctier/.test(v.currentSrc || v.src || '')) return true;
      }
      return false;
    },

    controlSelectors: [
      '.txp_bottom', '.txp_controls', '.txp_progress_bar_container',
      '.player-header', '[class*="watermark"]'
    ]
  };

  function pickAdapter() {
    const h = location.hostname;
    if (h.includes('youtube.com')) return YouTubeAdapter;
    if (h.includes('bilibili.com')) return BilibiliAdapter;
    if (h.includes('v.qq.com')) return TencentAdapter;
    if (h.includes('mgtv.com')) return MangoAdapter;
    if (h.includes('iqiyi.com')) return IqiyiCnAdapter;
    if (h.includes('iq.com')) return IqGlobalAdapter;
    if (h.includes('wetv.vip')) return WetvAdapter;
    return null;
  }

  window.__ReactionSyncAdapter = pickAdapter();
  window.__ReactionSyncDeepQueryVideo = deepQueryVideo;
})();
