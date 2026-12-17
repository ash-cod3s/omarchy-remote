const DEFAULTS = { baseUrl: '', token: '' };

async function getSettings() { return { ...DEFAULTS, ...(await chrome.storage.local.get(['baseUrl','token'])) }; }

async function findMediaTab() {
  const tabs = await chrome.tabs.query({ url: ['https://music.youtube.com/*', 'https://www.youtube.com/*'] });
  // prefer actively playing/audible
  return tabs.find(t => t.audible) || tabs[0] || null;
}

async function getTabState(tabId) {
  try { return await chrome.tabs.sendMessage(tabId, { type: 'GET_STATE' }); } catch { return null; }
}

async function postHeartbeat() {
  const { baseUrl, token } = await getSettings();
  if (!baseUrl || !token) return;
  const tab = await findMediaTab();
  if (!tab) return;
  const state = await getTabState(tab.id);
  if (!state) return;
  try {
    const res = await fetch(`${baseUrl}/api/bridge/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OMR-Extension-Token': token },
      body: JSON.stringify({ browser: 'Brave', ...state })
    });
    const data = await res.json();
    const cmds = data.commands || [];
    for (const cmd of cmds) {
      if (cmd.action === 'playQueueIndex') {
        await chrome.tabs.sendMessage(tab.id, { type: 'PLAY_QUEUE_INDEX', index: cmd.payload?.index });
      }
      // openUrl is intentionally limited server-side to youtube/music.youtube.com
      if (cmd.action === 'openUrl' && cmd.payload?.url) {
        await chrome.tabs.update(tab.id, { url: cmd.payload.url });
      }
    }
  } catch (e) {
    // server unreachable; ignore (local-only)
  }
}

chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create('omr-heartbeat', { periodInMinutes: 0.08 }); });
chrome.runtime.onStartup?.addListener(() => { chrome.alarms.create('omr-heartbeat', { periodInMinutes: 0.08 }); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'omr-heartbeat') postHeartbeat(); });
setInterval(postHeartbeat, 5000);
