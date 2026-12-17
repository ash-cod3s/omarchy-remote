function getText(sel) { const el = document.querySelector(sel); return el ? el.textContent.trim() : ''; }
function getNowPlaying() {
  // YouTube Music selectors (best-effort, may change)
  const title = getText('ytmusic-player-bar .title') || getText('h1.ytd-watch-metadata yt-formatted-string') || document.title.replace(/ - YouTube( Music)?$/, '');
  const artist = getText('ytmusic-player-bar .byline') || getText('#owner-name a') || '';
  const url = location.href;
  const video = document.querySelector('video');
  return {
    title, artist, url,
    playing: video ? !video.paused : false,
    currentTime: video ? Math.floor(video.currentTime) : null,
    duration: video ? Math.floor(video.duration || 0) : null,
  };
}
function getQueue() {
  // Best-effort for YouTube Music queue renderer; fragile by nature.
  const items = Array.from(document.querySelectorAll('ytmusic-player-queue-item'));
  return items.slice(0, 50).map((el, i) => {
    const title = el.querySelector('.song-title')?.textContent?.trim() || '';
    const artist = el.querySelector('.byline')?.textContent?.trim() || '';
    const current = !!el.hasAttribute('selected') || el.getAttribute('play-button-state') === 'playing';
    return { index: i, title, artist, current };
  }).filter(x => x.title);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'GET_STATE') {
    sendResponse({
      source: location.hostname,
      tabTitle: document.title,
      nowPlaying: getNowPlaying(),
      queue: getQueue(),
      playlists: [],
      supported: { queue: getQueue().length > 0, selectTrack: false, addToPlaylist: false, removeFromPlaylist: false, search: false }
    });
    return true;
  }
  if (msg?.type === 'PLAY_QUEUE_INDEX') {
    const items = Array.from(document.querySelectorAll('ytmusic-player-queue-item'));
    const item = items[msg.index];
    if (item) { (item.querySelector('.song-title') || item).click(); sendResponse({ ok: true }); }
    else sendResponse({ ok: false, error: 'not_found' });
    return true;
  }
});
