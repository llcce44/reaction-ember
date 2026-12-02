(() => {
  if (window.__reVideoExport) return;

  const C = { bg: '#14110f', panel: '#1f1b18', line: '#3a322c', ink: '#f4ede4', soft: '#d2c6ba', muted: '#9a8e82', acc: '#e8743b', ember: '#FFE105', cream: '#FDF0DA', fish: '#E8531C' };
  const FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

  const TXT = {
    zh: {
      tag: '仅声音',
      h1: '这条视频只有 reaction 的声音',
      sub: '画面在你自己打开的原片里。装上「荧火」，原片会跟着这条 reaction 同步播放、暂停、跳转。',
      steps: [['安装「荧火」插件', 'Chrome / Edge 浏览器'], ['打开 reaction-ember.com', '搜到这条 reaction'], ['点「一键观看」', '原片自动同步']],
      foot: '同步复现，不搬运原片'
    },
    en: {
      tag: 'AUDIO ONLY',
      h1: 'This video is reaction audio only',
      sub: 'The picture is the original, opened in your own browser. With Reaction Ember it plays, pauses and seeks in sync with this reaction.',
      steps: [['Install Reaction Ember', 'extension for Chrome / Edge'], ['Open reaction-ember.com', 'and find this reaction'], ['Click "Watch now"', 'the original syncs itself']],
      foot: 'Synced replay. The original is never re-uploaded.'
    }
  };
  const SITE = 'reaction-ember.com';

  function wrap(g, text, maxW) {
    const tokens = text.match(/[A-Za-z0-9'".,:;!?()\-–—「」《》]+\s*|\s+|[^\s]/g) || [];
    const lines = []; let cur = '';
    for (const tk of tokens) {
      if (cur && g.measureText((cur + tk).trimEnd()).width > maxW) { lines.push(cur.trimEnd()); cur = tk.trimStart(); }
      else cur += tk;
    }
    if (cur.trim()) lines.push(cur.trimEnd());
    for (let i = 1; i < lines.length; i++) {
      while (/^[,。、;:!?」》)]/.test(lines[i]) && lines[i - 1].length > 1) { lines[i - 1] += lines[i][0]; lines[i] = lines[i].slice(1).trimStart(); }
    }
    return lines.filter(Boolean);
  }
  function font(g, px, weight) { g.font = (weight || 400) + ' ' + px + 'px ' + FONT; }
  function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  function drawLogo(g, x, y, size) {
    g.save(); g.translate(x, y); g.scale(size / 160, size / 160);
    rrect(g, 0, 0, 160, 160, 34); g.clip();
    g.fillStyle = '#2a1d14'; g.fillRect(0, 0, 160, 160);
    const sun = g.createRadialGradient(80, 80, 0, 80, 80, 71);
    sun.addColorStop(0, '#F58220'); sun.addColorStop(0.52, 'rgba(251,160,85,0.94)'); sun.addColorStop(1, 'rgba(251,160,85,0)');
    g.fillStyle = sun; g.beginPath(); g.arc(80, 80, 71, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(80, 76); g.scale(1.32, 1.32);
    const fin = g.createLinearGradient(9, 0, 36, 0);
    fin.addColorStop(0, 'rgba(232,83,28,1)'); fin.addColorStop(0.35, 'rgba(232,83,28,0.74)'); fin.addColorStop(1, 'rgba(232,83,28,0.26)');
    const tail = new Path2D('M9 0c6-13 17-20 25-21 3 14 3 28 0 42-8-2-19-8-25-21z');
    const rot = (deg, cx, cy, fn) => { g.save(); g.translate(cx, cy); g.rotate(deg * Math.PI / 180); g.translate(-cx, -cy); fn(); g.restore(); };
    rot(-12, 9, 0, () => { g.globalAlpha = 0.55; g.fillStyle = fin; g.fill(tail); g.globalAlpha = 1; });
    const dor = g.createLinearGradient(-6, -11, 1, -31);
    dor.addColorStop(0, 'rgba(232,83,28,1)'); dor.addColorStop(0.38, 'rgba(232,83,28,0.78)'); dor.addColorStop(1, 'rgba(232,83,28,0.32)');
    g.fillStyle = dor; g.fill(new Path2D('M-12 -13C-9 -24 -4 -29 0 -29C3 -25 5 -16 4 -6C1 -11 -4 -12 -12 -13Z'));
    g.fillStyle = C.fish; g.fill(new Path2D('M-32 0c5-12 17-18 29-16 8 2 12 8 14 16-11 21-32 21-43 0z'));
    g.fill(new Path2D('M-21 7C-19 14 -15 18 -9 19C-11 14 -13 10 -16 8Z'));
    rot(17, 9, 0, () => { g.fillStyle = fin; g.fill(tail); });
    g.fillStyle = C.ember; g.beginPath(); g.arc(-23, -1, 3, 0, Math.PI * 2); g.fill();
    g.restore();
    g.fillStyle = C.cream; g.globalAlpha = 0.8;
    g.beginPath(); g.arc(56, 112, 2.6, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(104, 104, 2, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1; g.strokeStyle = C.cream; g.lineCap = 'round';
    g.globalAlpha = 0.92; g.lineWidth = 4.6; g.stroke(new Path2D('M-160 80q20 -13 40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0'));
    g.globalAlpha = 0.5; g.lineWidth = 3.4; g.stroke(new Path2D('M26 96h26M96 96h30'));
    g.globalAlpha = 0.3; g.lineWidth = 3; g.stroke(new Path2D('M48 108h34M100 108h18'));
    g.globalAlpha = 0.18; g.lineWidth = 2.6; g.stroke(new Path2D('M62 119h24'));
    g.restore();
  }
  const YH_YING = 'M71 431V629H188V536H808V622H930V431ZM611 150V221H391V150H267V221H57V326H267V402H391V326H611V402H734V326H946V221H734V150ZM451 557C420 819 298 935 27 975C49 999 82 1056 94 1087C303 1049 431 969 506 823C583 962 703 1045 903 1082C918 1048 950 997 976 970C745 939 620 844 558 677C566 645 572 611 577 575Z';
  const YH_DOTS = 'M233 624C209 687 165 757 114 801L215 856C268 809 306 733 334 666ZM758 627C732 683 683 758 646 805L743 848C781 803 829 737 870 672Z';
  const YH_HUO = 'M187 349C166 450 125 554 69 625L189 680C246 608 282 490 306 386ZM797 349C773 440 727 558 686 634L791 678C834 608 886 497 930 398ZM430 158C427 508 449 830 35 989C68 1015 104 1060 119 1091C325 1007 435 881 494 732C571 907 690 1024 894 1082C910 1048 946 995 973 969C727 913 602 762 545 536C563 416 564 287 565 158Z';
  function drawYinghuo(g, x, y, h) {
    const s = h / 1091; g.save(); g.translate(x, y - 150 * s * 0.5); g.scale(s, s);
    g.fillStyle = C.ink; g.fill(new Path2D(YH_YING));
    g.fillStyle = C.ember; g.fill(new Path2D(YH_DOTS));
    g.translate(1080, 0); g.fillStyle = C.acc; g.fill(new Path2D(YH_HUO));
    g.restore(); return 2080 * s;
  }
  function drawBrand(g, x, y, lang) {
    const L = 68; drawLogo(g, x, y, L);
    let tx = x + L + 20; const mid = y + L / 2;
    g.textBaseline = 'middle'; g.textAlign = 'left';
    if (lang === 'zh') {
      tx += drawYinghuo(g, tx, y + 13, 44) + 14;
      font(g, 38, 600); g.fillStyle = C.ink; g.fillText('Reaction', tx, mid + 2);
    } else {
      font(g, 40, 600); g.fillStyle = C.ink; g.fillText('Reaction ', tx, mid + 2);
      tx += g.measureText('Reaction ').width; g.fillStyle = C.acc; g.fillText('Ember', tx, mid + 2);
    }
  }

  function drawInfoCard(g, W, H, opts) {
    opts = opts || {}; const lang = opts.lang === 'en' ? 'en' : 'zh'; const bi = !!opts.bilingual;
    const A = TXT[lang], B = TXT[lang === 'zh' ? 'en' : 'zh'];
    g.save(); g.scale(W / 1280, H / 720);
    g.fillStyle = C.bg; g.fillRect(0, 0, 1280, 720);
    const glow = g.createRadialGradient(1180, 760, 0, 1180, 760, 760);
    glow.addColorStop(0, 'rgba(232,116,59,0.30)'); glow.addColorStop(0.45, 'rgba(232,116,59,0.10)'); glow.addColorStop(1, 'rgba(232,116,59,0)');
    g.fillStyle = glow; g.fillRect(0, 0, 1280, 720);
    const M = 76, CW = 1280 - M * 2;

    drawBrand(g, M, 52, lang);
    font(g, 24, 600); const tagTxt = bi ? (A.tag + ' · ' + B.tag) : A.tag; const tw = g.measureText(tagTxt).width + 44;
    rrect(g, 1280 - M - tw, 64, tw, 44, 22); g.fillStyle = 'rgba(232,116,59,0.16)'; g.fill(); g.strokeStyle = 'rgba(232,116,59,0.55)'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = C.acc; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tagTxt, 1280 - M - tw / 2, 87);

    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    let y = 0;
    if (!bi) {
      font(g, lang === 'zh' ? 68 : 62, 700); g.fillStyle = C.ink; g.fillText(A.h1, M, 232);
      font(g, 31, 400); g.fillStyle = C.soft; y = 296;
      for (const ln of wrap(g, A.sub, CW - 40)) { g.fillText(ln, M, y); y += 46; }
    } else {
      font(g, lang === 'zh' ? 60 : 56, 700); g.fillStyle = C.ink; g.fillText(A.h1, M, 214);
      font(g, lang === 'zh' ? 34 : 36, 500); g.fillStyle = C.soft; g.fillText(B.h1, M, 268);
      font(g, 25, 400); g.fillStyle = C.muted; y = 322;
      for (const ln of wrap(g, A.sub, CW - 20)) { g.fillText(ln, M, y); y += 36; }
    }

    const gap = 22, cw = (CW - gap * 2) / 3, cy = bi ? 418 : 420, ch = bi ? 168 : 150;
    const sz = (T, row, px, wt) => { let p = px; for (;;) { font(g, p, wt); if (p <= 14 || T.steps.every(s => g.measureText(s[row]).width <= cw - 96)) return p; p -= 1; } };
    for (let i = 0; i < 3; i++) {
      const cx = M + i * (cw + gap);
      rrect(g, cx, cy, cw, ch, 18); g.fillStyle = 'rgba(31,27,24,0.92)'; g.fill(); g.strokeStyle = C.line; g.lineWidth = 1.5; g.stroke();
      g.beginPath(); g.arc(cx + 44, cy + 46, 22, 0, Math.PI * 2); g.fillStyle = C.acc; g.fill();
      font(g, 26, 700); g.fillStyle = '#1a1310'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), cx + 44, cy + 47);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      const tx = cx + 80;
      if (!bi) {
        font(g, sz(A, 0, 28, 600), 600); g.fillStyle = C.ink; g.fillText(A.steps[i][0], tx, cy + 56);
        font(g, sz(A, 1, 23, 400), 400); g.fillStyle = C.muted; g.fillText(A.steps[i][1], tx, cy + 96);
      } else {
        font(g, sz(A, 0, 27, 600), 600); g.fillStyle = C.ink; g.fillText(A.steps[i][0], tx, cy + 55);
        font(g, sz(A, 1, 21, 400), 400); g.fillStyle = C.muted; g.fillText(A.steps[i][1], tx, cy + 86);
        font(g, sz(B, 0, 21, 500), 500); g.fillStyle = C.soft; g.fillText(B.steps[i][0], tx, cy + 124);
        font(g, sz(B, 1, 18, 400), 400); g.fillStyle = C.muted; g.fillText(B.steps[i][1], tx, cy + 149);
      }
    }

    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    font(g, 46, 700); g.fillStyle = C.acc; g.fillText(SITE, M, 664);
    g.textAlign = 'right';
    if (!bi) { font(g, 24, 400); g.fillStyle = C.muted; g.fillText(A.foot, 1280 - M, 660); }
    else { font(g, 22, 400); g.fillStyle = C.muted; g.fillText(A.foot, 1280 - M, 640); font(g, 19, 400); g.fillText(B.foot, 1280 - M, 668); }
    g.restore();
  }

  const FPS = 5, GOP_SEC = 60, CLUSTER_MS = 5000, VP9_Q = 28;

  function rVint(b, p, keep) {
    const f = b[p]; if (f === undefined) return null;
    let len = 1; for (let m = 0x80; m && !(f & m); m >>= 1) len++;
    if (len > 8) return null;
    let v = keep ? f : (f & (0xff >> len));
    for (let i = 1; i < len; i++) v = v * 256 + b[p + i];
    return { v, len };
  }
  function rEl(b, p) {
    const id = rVint(b, p, true); if (!id) return null;
    const sz = rVint(b, p + id.len, false); if (!sz) return null;
    const head = id.len + sz.len, unknown = sz.v === Math.pow(2, 7 * sz.len) - 1;
    return { id: id.v, start: p, data: p + head, end: unknown ? -1 : p + head + sz.v };
  }
  function rUint(b, a, e) { let v = 0; for (let i = a; i < e; i++) v = v * 256 + b[i]; return v; }
  function wId(id) { const o = []; let v = id; while (v > 0) { o.unshift(v & 0xff); v = Math.floor(v / 256); } return o; }
  function wUint(n, w) { const o = new Array(w); let v = n; for (let i = w - 1; i >= 0; i--) { o[i] = v & 0xff; v = Math.floor(v / 256); } return o; }
  function cat(parts) { let n = 0; for (const c of parts) n += c.length; const o = new Uint8Array(n); let p = 0; for (const c of parts) { o.set(c, p); p += c.length; } return o; }
  function el(id, payload) {
    const pl = payload instanceof Uint8Array ? payload : Uint8Array.from(payload);
    return cat([wId(id), [0x01].concat(wUint(pl.length, 7)), pl]);
  }
  const uintEl = (id, n, w) => el(id, wUint(n, w || 4));
  const strEl = (id, s) => el(id, new TextEncoder().encode(s));
  const f64El = (id, x) => el(id, new Uint8Array(new Float64Array([x]).buffer).reverse());

  const E = { EBML: 0x1a45dfa3, Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekID: 0x53ab, SeekPos: 0x53ac,
    Info: 0x1549a966, TimecodeScale: 0x2ad7b1, Duration: 0x4489, MuxingApp: 0x4d80, WritingApp: 0x5741,
    Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackUID: 0x73c5, TrackType: 0x83, FlagLacing: 0x9c, CodecID: 0x86,
    DefaultDuration: 0x23e383, Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba,
    Cluster: 0x1f43b675, Timecode: 0xe7, SimpleBlock: 0xa3,
    Cues: 0x1c53bb6b, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7, CueClusterPosition: 0xf1 };

  const TOP_IDS = new Set([0x1f43b675, 0x1c53bb6b, 0x1254c367, 0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1941a469, 0x1043a770]);
  function parseAudioWebm(buf) {
    const top = rEl(buf, 0);
    if (!top || top.id !== E.EBML) throw new Error('not webm');
    const seg = rEl(buf, top.end);
    if (!seg || seg.id !== E.Segment) throw new Error('no segment');
    const segEnd = seg.end < 0 ? buf.length : Math.min(seg.end, buf.length);
    let trackEntry = null, trackNum = 1; const frames = [];
    let pos = seg.data;
    while (pos < segEnd) {
      const e = rEl(buf, pos); if (!e) break;
      const end = e.end < 0 ? segEnd : Math.min(e.end, segEnd);
      if (e.id === E.Tracks) {
        for (let p = e.data; p < end;) {
          const t = rEl(buf, p); if (!t || t.end < 0) break;
          if (t.id === E.TrackEntry) {
            let type = 0, num = 0;
            for (let q = t.data; q < t.end;) { const c = rEl(buf, q); if (!c || c.end < 0) break; if (c.id === E.TrackType) type = rUint(buf, c.data, c.end); if (c.id === E.TrackNumber) num = rUint(buf, c.data, c.end); q = c.end; }
            if (type === 2 && !trackEntry) { trackEntry = buf.subarray(t.start, t.end); trackNum = num || 1; }
          }
          p = t.end;
        }
      } else if (e.id === E.Cluster) {
        let tc = 0, p = e.data;
        while (p < end) {
          const c = rEl(buf, p); if (!c) { p = end; break; }
          if (e.end < 0 && TOP_IDS.has(c.id)) break;
          if (c.end < 0 || c.end > end) { p = end; break; }
          if (c.id === E.Timecode) tc = rUint(buf, c.data, c.end);
          else if (c.id === E.SimpleBlock) {
            const tn = rVint(buf, c.data, false);
            if (tn && tn.v === trackNum) {
              const rel = (buf[c.data + tn.len] << 8) | buf[c.data + tn.len + 1];
              frames.push({ t: tc + (rel > 32767 ? rel - 65536 : rel), data: buf.subarray(c.data + tn.len + 3, c.end) });
            }
          }
          p = c.end;
        }
        if (e.end < 0) { pos = p; continue; }
      }
      if (e.end < 0) break;
      pos = end;
    }
    if (!trackEntry || !frames.length) throw new Error('no opus track');
    if (trackNum > 126) throw new Error('track number too large');
    frames.sort((a, b) => a.t - b.t);
    const cnt = {}; for (let i = 1; i < Math.min(frames.length, 400); i++) { const d = frames[i].t - frames[i - 1].t; if (d > 0) cnt[d] = (cnt[d] || 0) + 1; }
    const frameMs = +(Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 20);
    return { trackEntry, trackNum, frames, durationMs: frames[frames.length - 1].t + frameMs };
  }

  function fastSupported() { return typeof VideoEncoder === 'function' && typeof VideoFrame === 'function'; }

  async function encodeStillGop(canvas) {
    const W = canvas.width, H = canvas.height, n = FPS * GOP_SEC;
    const tries = [
      { codecId: 'V_VP9', cfg: { codec: 'vp09.00.31.08', width: W, height: H, framerate: FPS, bitrateMode: 'quantizer', latencyMode: 'quality' }, per: { vp9: { quantizer: VP9_Q } } },
      { codecId: 'V_VP8', cfg: { codec: 'vp8', width: W, height: H, framerate: FPS, bitrate: 60000, latencyMode: 'quality' }, per: {} },
    ];
    let lastErr = null;
    for (const t of tries) {
      try {
        const sup = await VideoEncoder.isConfigSupported(t.cfg);
        if (!sup || !sup.supported) { lastErr = new Error(t.cfg.codec + ' unsupported'); continue; }
        const out = []; let err = null;
        const enc = new VideoEncoder({
          output: (chunk) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); out.push({ key: chunk.type === 'key', ts: chunk.timestamp, data: d }); },
          error: (e) => { err = e; }
        });
        enc.configure(t.cfg);
        const bmp = await createImageBitmap(canvas);
        for (let i = 0; i < n && !err; i++) {
          const f = new VideoFrame(bmp, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
          enc.encode(f, Object.assign({ keyFrame: i === 0 }, t.per)); f.close();
          if (enc.encodeQueueSize > 20) await new Promise(r => enc.addEventListener('dequeue', r, { once: true }));
        }
        await enc.flush(); try { enc.close(); } catch (e) {} try { bmp.close(); } catch (e) {}
        if (err) throw err;
        out.sort((a, b) => a.ts - b.ts);
        if (out.length !== n || !out[0].key || out.slice(1).some(c => c.key)) throw new Error('unexpected gop shape');
        return { codecId: t.codecId, frames: out };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('no video encoder');
  }

  function muxStillWebm(audio, enc, W, H) {
    const gop = enc.frames;
    const durMs = audio.durationMs, vNum = audio.trackNum === 1 ? 2 : 1, frameMs = 1000 / FPS;
    const nVideo = Math.max(1, Math.ceil(durMs / frameMs));
    const blocks = [];
    for (let i = 0; i < nVideo; i++) { const g = gop[i % gop.length]; blocks.push({ t: Math.round(i * frameMs), v: 1, key: g.key, data: g.data }); }
    for (const f of audio.frames) blocks.push({ t: Math.max(0, f.t), v: 0, key: true, data: f.data });
    blocks.sort((a, b) => a.t - b.t || b.v - a.v);

    const ebml = el(E.EBML, cat([uintEl(0x4286, 1, 1), uintEl(0x42f7, 1, 1), uintEl(0x42f2, 4, 1), uintEl(0x42f3, 8, 1), strEl(0x4282, 'webm'), uintEl(0x4287, 4, 1), uintEl(0x4285, 2, 1)]));
    const info = el(E.Info, cat([uintEl(E.TimecodeScale, 1000000, 4), f64El(E.Duration, durMs), strEl(E.MuxingApp, 'reaction-ember'), strEl(E.WritingApp, 'reaction-ember video-export')]));
    const vEntry = el(E.TrackEntry, cat([uintEl(E.TrackNumber, vNum, 1), uintEl(E.TrackUID, 0x52450001 + vNum, 4), uintEl(E.TrackType, 1, 1), uintEl(E.FlagLacing, 0, 1),
      strEl(E.CodecID, enc.codecId), uintEl(E.DefaultDuration, Math.round(1e9 / FPS), 4), el(E.Video, cat([uintEl(E.PixelWidth, W, 2), uintEl(E.PixelHeight, H, 2)]))]));
    const tracks = el(E.Tracks, cat([vEntry, audio.trackEntry]));

    const clusters = []; const cues = [];
    let cur = null;
    const flush = () => { if (!cur) return; clusters.push({ tc: cur.tc, key: cur.key, bytes: el(E.Cluster, cat([uintEl(E.Timecode, cur.tc, 8)].concat(cur.parts))) }); cur = null; };
    for (const b of blocks) {
      const tc = Math.floor(b.t / CLUSTER_MS) * CLUSTER_MS;
      if (!cur || cur.tc !== tc) { flush(); cur = { tc, key: false, parts: [] }; }
      if (b.v && b.key) cur.key = true;
      const rel = b.t - tc, num = b.v ? vNum : audio.trackNum;
      const head = Uint8Array.from([0x80 | num, (rel >> 8) & 0xff, rel & 0xff, b.key ? 0x80 : 0x00]);
      cur.parts.push(cat([wId(E.SimpleBlock), [0x01].concat(wUint(head.length + b.data.length, 7)), head, b.data]));
    }
    flush();

    const seekEntry = (id, pos) => el(E.Seek, cat([el(E.SeekID, wId(id)), uintEl(E.SeekPos, pos, 8)]));
    const seekHeadSize = el(E.SeekHead, cat([seekEntry(E.Info, 0), seekEntry(E.Tracks, 0), seekEntry(E.Cues, 0)])).length;
    const infoPos = seekHeadSize, tracksPos = infoPos + info.length; let p = tracksPos + tracks.length;
    for (const c of clusters) { if (c.key) cues.push(el(E.CuePoint, cat([uintEl(E.CueTime, c.tc, 8), el(E.CueTrackPositions, cat([uintEl(E.CueTrack, vNum, 1), uintEl(E.CueClusterPosition, p, 8)]))]))); p += c.bytes.length; }
    const cuesPos = p, cuesEl = el(E.Cues, cat(cues));
    const seekHead = el(E.SeekHead, cat([seekEntry(E.Info, infoPos), seekEntry(E.Tracks, tracksPos), seekEntry(E.Cues, cuesPos)]));
    const segSize = cuesPos + cuesEl.length;
    const segHead = cat([wId(E.Segment), [0x01].concat(wUint(segSize, 7))]);
    return new Blob([ebml, segHead, seekHead, info, tracks].concat(clusters.map(c => c.bytes), [cuesEl]), { type: 'video/webm' });
  }

  async function buildStillVideo(audioBytes, canvas, onProg) {
    const prog = onProg || (() => {});
    if (!fastSupported()) throw new Error('webcodecs unavailable');
    prog(10); const audio = parseAudioWebm(audioBytes instanceof Uint8Array ? audioBytes : new Uint8Array(audioBytes));
    prog(30); const enc = await encodeStillGop(canvas);
    prog(80); const blob = muxStillWebm(audio, enc, canvas.width, canvas.height);
    prog(100); return { blob, durationMs: audio.durationMs, codec: enc.codecId };
  }

  async function buildStillVideoRealtime(audioBlob, canvas, onProg) {
    const prog = onProg || (() => {});
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    try {
      const audioBuf = await ctx.decodeAudioData((await audioBlob.arrayBuffer()).slice(0));
      const duration = audioBuf.duration;
      const g = canvas.getContext('2d');
      const snap = g.getImageData(0, 0, canvas.width, canvas.height);
      const videoStream = canvas.captureStream(FPS);
      const src = ctx.createBufferSource(); src.buffer = audioBuf;
      const dest = ctx.createMediaStreamDestination(); src.connect(dest);
      const mixed = new MediaStream();
      videoStream.getVideoTracks().forEach(t => mixed.addTrack(t));
      dest.stream.getAudioTracks().forEach(t => mixed.addTrack(t));
      let mime = 'video/webm;codecs=vp8,opus';
      if (!MediaRecorder.isTypeSupported(mime)) mime = 'video/webm';
      const rec = new MediaRecorder(mixed, { mimeType: mime });
      const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise(res => { rec.onstop = () => res(new Blob(chunks, { type: 'video/webm' })); });
      const t0 = performance.now();
      const timer = setInterval(() => { g.putImageData(snap, 0, 0); prog(Math.min(99, Math.round((performance.now() - t0) / 10 / duration))); }, 200);
      const stop = () => { clearInterval(timer); if (rec.state !== 'inactive') rec.stop(); };
      rec.start(); src.start(); src.onended = stop;
      setTimeout(stop, (duration + 0.5) * 1000);
      const blob = await done;
      return { blob, durationMs: Math.round(duration * 1000), codec: 'realtime' };
    } finally { try { ctx.close(); } catch (e) {} }
  }

  function drawCover(g, W, H, img) {
    const iw = img.width, ih = img.height;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (!iw || !ih) return;
    const s = Math.max(W / iw, H / ih), dw = iw * s, dh = ih * s;
    g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  async function bitmapFromDataUrl(dataUrl) {
    const m = /^data:([^;,]+)[^,]*;base64,(.*)$/.exec(dataUrl || ''); if (!m) throw new Error('bad data url');
    const bin = atob(m[2]); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return await createImageBitmap(new Blob([u8], { type: m[1] }));
  }
  async function makeFrameCanvas(opts) {
    opts = opts || {}; const W = 1280, H = 720;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    if (opts.card === 'custom' && opts.cover) {
      try { const bmp = await bitmapFromDataUrl(opts.cover); drawCover(g, W, H, bmp); try { bmp.close(); } catch (e) {} return canvas; } catch (e) {}
    }
    drawInfoCard(g, W, H, { lang: opts.lang, bilingual: opts.card !== 'single' });
    return canvas;
  }

  window.__reVideoExport = { drawInfoCard, drawCover, makeFrameCanvas, buildStillVideo, buildStillVideoRealtime, fastSupported, W: 1280, H: 720 };
})();
