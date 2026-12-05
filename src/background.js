chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.cmd === 'fetchAudioB64') {
    fetchWithProgress(msg.url, sender.tab && sender.tab.id)
      .then((buf) => { sendResponse({ ok: true, b64: arrayBufferToBase64(buf) }); })
      .catch((err) => { sendResponse({ ok: false, error: String(err && err.message || err) }); });
    return true;
  }
});

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function fetchWithProgress(url, tabId) {
  const resp = await fetch(url, { method: 'GET' });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const total = +(resp.headers.get('content-length') || 0);
  if (!resp.body || !total) return await resp.arrayBuffer();

  const reader = resp.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (tabId != null) {
      try { chrome.tabs.sendMessage(tabId, { type: 'dlProgress', pct: Math.round((received / total) * 100) }, () => void chrome.runtime.lastError); } catch (e) {}
    }
  }
  const out = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out.buffer;
}

const SK = { slave: 'sync_slaveTabId', slaveInfo: 'sync_slaveInfo', master: 'sync_masterTabId', replay: 'replay_tabId' };

function getState() {
  return new Promise((res) => {
    chrome.storage.local.get([SK.slave, SK.slaveInfo, SK.master], (r) => {
      res({ slaveTabId: r[SK.slave] ?? null, slaveInfo: r[SK.slaveInfo] ?? null, masterTabId: r[SK.master] ?? null });
    });
  });
}
async function setSlave(tabId, info) {
  const st = await getState();
  if (st.slaveTabId != null && st.slaveTabId !== tabId) {
    sendTabAsync(st.slaveTabId, { cmd: 'sync_beSlave', on: false }, 1500);
  }
  return chrome.storage.local.set({ [SK.slave]: tabId, [SK.slaveInfo]: info || null });
}
function setMaster(tabId) {
  return chrome.storage.local.set({ [SK.master]: tabId });
}
function clearSlave() {
  return chrome.storage.local.remove([SK.slave, SK.slaveInfo]);
}

function sendTabAsync(tabId, payload, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve({ ok: false, reason: 'timeout' }); } }, timeoutMs || 3000);
    try {
      chrome.tabs.sendMessage(tabId, payload, (resp) => {
        if (done) return; done = true; clearTimeout(t);
        if (chrome.runtime.lastError) resolve({ ok: false, reason: chrome.runtime.lastError.message });
        else resolve(resp);
      });
    } catch (e) { if (!done) { done = true; clearTimeout(t); resolve({ ok: false, reason: String(e) }); } }
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const st = await getState();

    if (msg.cmd === 'replay_claim') {
      const me = sender.tab && sender.tab.id;
      const prev = await new Promise(res => chrome.storage.local.get(SK.replay, x => res(x[SK.replay] ?? null)));
      if (prev != null && prev !== me) sendTabAsync(prev, { cmd: 'stopPlayback' }, 2000);
      if (me != null) await chrome.storage.local.set({ [SK.replay]: me });
      sendResponse({ ok: true, stopped: (prev != null && prev !== me) ? prev : null });
      return;
    }
    if (msg.cmd === 'replay_release') {
      const me = sender.tab && sender.tab.id;
      const prev = await new Promise(res => chrome.storage.local.get(SK.replay, x => res(x[SK.replay] ?? null)));
      if (prev === me) await chrome.storage.local.remove(SK.replay);
      sendResponse({ ok: true });
      return;
    }
    if (msg.cmd === 'auto_setup') {
      const origTabId = sender.tab && sender.tab.id;
      const reactionUrl = msg.reactionUrl;
      if (!reactionUrl) { sendResponse({ ok: false, reason: 'no_url' }); return; }
      try {
        const last = await new Promise(res => chrome.storage.local.get('sync_autoLast', x => res(x.sync_autoLast || null)));
        if (last && last.origTabId === origTabId && last.reactionUrl === reactionUrl &&
            Date.now() - last.ts < 180000 && last.slaveTabId != null) {
          let alive = null;
          try { alive = await chrome.tabs.get(last.slaveTabId); } catch (e) {}
          if (alive) {
            await setSlave(last.slaveTabId, null);
            const r = await sendTabAsync(last.slaveTabId, { cmd: 'sync_beSlave', on: true }, 2500);
            if (r && r.ok) { await setSlave(last.slaveTabId, r.snap || null); }
            sendResponse({ ok: true, slaveTabId: last.slaveTabId, reused: true });
            return;
          }
        }
        const rTab = await chrome.tabs.create({ url: reactionUrl, active: false });
        await chrome.storage.local.set({ sync_autoLast: { origTabId, reactionUrl, slaveTabId: rTab.id, ts: Date.now() } });
        await setSlave(rTab.id, null);
        let marked = false;
        for (let i = 0; i < 20; i++) {
          await new Promise(r => setTimeout(r, 1000));
          try { await chrome.scripting.executeScript({ target: { tabId: rTab.id }, files: ['src/i18n.js', 'src/adapters.js', 'src/video-export.js', 'src/content.js'] }); } catch (e) {}
          const r = await sendTabAsync(rTab.id, { cmd: 'sync_beSlave', on: true }, 2500);
          if (r && r.ok && r.snap) {
            await setSlave(rTab.id, r.snap);
            marked = true;
            break;
          }
        }
        sendResponse({ ok: marked, slaveTabId: rTab.id });
      } catch (e) {
        sendResponse({ ok: false, reason: String(e && e.message || e) });
      }
      return;
    }

    if (msg.cmd === 'sync_markSlave') {
      const tabId = msg.tabId || (sender.tab && sender.tab.id);
      try { await chrome.scripting.executeScript({ target: { tabId }, files: ['src/i18n.js', 'src/adapters.js', 'src/video-export.js', 'src/content.js'] }); } catch (e) {}
      await setSlave(tabId, null);
      const r = await sendTabAsync(tabId, { cmd: 'sync_beSlave', on: true }, 2500);
      const info = (r && r.snap) || null;
      await setSlave(tabId, info);
      sendResponse({ ok: !!(r && r.ok), slaveTabId: tabId, snap: info });
      return;
    }
    if (msg.cmd === 'sync_getSlave') {
      sendResponse({ slaveTabId: st.slaveTabId, slaveInfo: st.slaveInfo });
      return;
    }
    if (msg.cmd === 'sync_clearSlave') {
      if (st.slaveTabId != null) sendTabAsync(st.slaveTabId, { cmd: 'sync_beSlave', on: false }, 1500);
      await clearSlave();
      sendResponse({ ok: true });
      return;
    }
    if (msg.cmd === 'sync_control') {
      if (st.slaveTabId == null) { sendResponse({ ok: false, reason: 'no_slave' }); return; }
      const t0 = Date.now();
      const r = await sendTabAsync(st.slaveTabId, { cmd: 'sync_exec', action: msg.action, arg: msg.arg }, 3000);
      if (r && r.reason && /Receiving end|timeout/i.test(r.reason)) {
        try { await chrome.scripting.executeScript({ target: { tabId: st.slaveTabId }, files: ['src/i18n.js', 'src/adapters.js', 'src/video-export.js', 'src/content.js'] }); } catch (e) {}
        await sendTabAsync(st.slaveTabId, { cmd: 'sync_beSlave', on: true }, 2000);
        const r2 = await sendTabAsync(st.slaveTabId, { cmd: 'sync_exec', action: msg.action, arg: msg.arg }, 3000);
        sendResponse({ ok: !!(r2 && r2.ok), rtt: Date.now() - t0, resp: r2 });
        return;
      }
      sendResponse({ ok: !!(r && r.ok), rtt: Date.now() - t0, resp: r });
      return;
    }
    if (msg.cmd === 'sync_report') {
      const senderTab = sender.tab && sender.tab.id;
      if (st.slaveTabId != null && senderTab != null && senderTab !== st.slaveTabId) {
        sendTabAsync(senderTab, { cmd: 'sync_beSlave', on: false }, 1500);
        return;
      }
      if (st.slaveTabId == null && senderTab != null) {
        await setSlave(senderTab, msg.report && msg.report.snap || null);
      }
      if (st.masterTabId != null) {
        try { chrome.tabs.sendMessage(st.masterTabId, { type: 'sync_tick', report: msg.report }, () => void chrome.runtime.lastError); } catch (e) {}
      }
      return;
    }
    if (msg.cmd === 'sync_beMaster') {
      const tabId = sender.tab && sender.tab.id;
      await setMaster(tabId);
      sendResponse({ ok: true, masterTabId: tabId });
      return;
    }
    if (msg.cmd === 'sync_amISlave') {
      const tabId = sender.tab && sender.tab.id;
      sendResponse({ yes: tabId != null && tabId === st.slaveTabId });
      return;
    }
    if (msg.cmd === 'sync_amIMaster') {
      const tabId = sender.tab && sender.tab.id;
      sendResponse({ yes: tabId != null && tabId === st.masterTabId });
      return;
    }
  })();
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const st = await getState();
  if (tabId === st.slaveTabId) {
    await clearSlave();
  }
  if (tabId === st.masterTabId) {
    await chrome.storage.local.remove(SK.master);
    if (st.slaveTabId != null) {
      try { chrome.tabs.sendMessage(st.slaveTabId, { cmd: 'sync_beSlave', on: false }, () => void chrome.runtime.lastError); } catch (e) {}
    }
    await clearSlave();
    await chrome.storage.local.remove('dual_session');
  }
});
