(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = {
    authenticated: false,
    device: null,
    status: null,
    ws: null,
    wsConnected: false,
    volumeDragging: false,
    volumeSendTimer: null,
    lastVolumeSent: null,
    reconnectTimer: null,
    pollTimer: null,
  };

  function toast(msg, type = 'info', ms = 2600) {
    const wrap = $('toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 180ms ease'; setTimeout(() => el.remove(), 200); }, ms);
  }

  function fmtBytes(bytes) {
    if (!Number.isFinite(bytes)) return '—';
    const gb = bytes / (1024 ** 3);
    return gb >= 10 ? gb.toFixed(1) + ' GB' : gb.toFixed(2) + ' GB';
  }
  function fmtPct(v) { return Number.isFinite(v) ? Math.round(v) + '%' : '—'; }
  function fmtUptime(sec) {
    if (!Number.isFinite(sec)) return '—';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h < 1) return `${m}m`;
    if (h < 24) return `${h}h ${m}m`;
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h`;
  }
  function fmtTime(us) {
    if (!Number.isFinite(us) || us <= 0) return '0:00';
    const s = Math.floor(us / 1000000);
    const m = Math.floor(s / 60);
    const ss = String(s % 60).padStart(2, '0');
    return `${m}:${ss}`;
  }
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      credentials: 'same-origin',
      ...opts,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    if (!res.ok) {
      const err = new Error((data && (data.message || data.error)) || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function setConn(status, label) {
    const dot = $('connDot');
    const lab = $('connLabel');
    dot.className = 'dot ' + (status === 'ok' ? 'dot-ok' : status === 'warn' ? 'dot-warn' : status === 'bad' ? 'dot-bad' : '');
    lab.textContent = label;
  }

  async function checkAuth() {
    try {
      const r = await api('/api/auth/status');
      state.authenticated = !!r.authenticated;
      state.device = r.device || null;
      return r;
    } catch (e) {
      state.authenticated = false;
      return { authenticated: false };
    }
  }

  function showScreen(name) {
    $('pairScreen').classList.toggle('hidden', name !== 'pair');
    $('mainScreen').classList.toggle('hidden', name !== 'main');
  }

  async function handlePair() {
    const code = $('pairCode').value.trim();
    const deviceName = $('deviceName').value.trim() || 'Android phone';
    const msg = $('pairMsg');
    msg.className = 'form-msg';
    msg.textContent = '';
    if (!/^\d{6}$/.test(code)) {
      msg.textContent = 'Enter the 6-digit code from the laptop.';
      msg.classList.add('error');
      return;
    }
    $('pairBtn').disabled = true;
    $('pairBtn').textContent = 'Pairing…';
    try {
      const r = await api('/api/auth/pair', { method: 'POST', body: JSON.stringify({ code, deviceName }) });
      if (r.ok) {
        msg.textContent = 'Paired successfully. Loading controls…';
        msg.classList.add('success');
        toast('Phone paired', 'success');
        await enterMain();
      }
    } catch (e) {
      const d = e.data || {};
      if (d.reason === 'invalid_code') msg.textContent = `Wrong code. ${d.attemptsRemaining ?? 0} attempts remaining.`;
      else if (d.reason === 'blocked') msg.textContent = 'Too many attempts. Try again later.';
      else if (d.reason === 'expired') msg.textContent = 'Code expired. Generate a new one on the laptop.';
      else if (d.reason === 'no_active_pairing') msg.textContent = 'No active pairing code. Generate one on the laptop first.';
      else msg.textContent = e.message || 'Pairing failed.';
      msg.classList.add('error');
    } finally {
      $('pairBtn').disabled = false;
      $('pairBtn').innerHTML = '<span class="btn-icon">⟶</span> Pair this phone';
    }
  }

  function wsUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}`;
  }

  function connectWs() {
    clearTimeout(state.reconnectTimer);
    if (state.ws) { try { state.ws.close(); } catch {} }
    let ws;
    try { ws = new WebSocket(wsUrl()); } catch (e) { scheduleReconnect(); return; }
    state.ws = ws;

    ws.onopen = () => {
      state.wsConnected = true;
      setConn('ok', 'Connected');
      startPolling(15000);
    };
    ws.onclose = () => {
      state.wsConnected = false;
      setConn('warn', 'Reconnecting…');
      startPolling(5000);
      scheduleReconnect();
    };
    ws.onerror = () => { setConn('warn', 'Reconnecting…'); };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'status') renderStatus(msg.data);
      else if (msg.type === 'media') { if (state.status) { state.status.media = msg.data; renderMedia(msg.data); } else refreshStatus().catch(()=>{}); }
      else if (msg.type === 'volume') { if (state.status) { state.status.volume = msg.data; renderVolume(msg.data); } }
    };
  }

  function scheduleReconnect() {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(() => { if (state.authenticated) connectWs(); }, 3000);
  }

  function wsSend(obj) {
    if (state.ws && state.ws.readyState === 1) {
      state.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function startPolling(ms) {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(() => { if (state.authenticated) refreshStatus().catch(() => {}); }, ms);
  }

  async function refreshStatus() {
    try {
      const data = await api('/api/status');
      renderStatus(data);
      if (!state.wsConnected) setConn('ok', 'Connected');
      return data;
    } catch (e) {
      if (e.status === 401) {
        state.authenticated = false;
        showScreen('pair');
        setConn('bad', 'Pair required');
        return;
      }
      setConn('bad', 'Offline');
      $('laptopDot').className = 'dot dot-bad';
      $('laptopBadgeText').textContent = 'Offline';
      throw e;
    }
  }

  function renderStatus(data) {
    state.status = data;
    if (!data) return;
    $('hostName').textContent = data.system?.hostname || 'omarchy';
    $('laptopDot').className = 'dot dot-ok';
    $('laptopBadgeText').textContent = 'Online';
    $('footerMeta').textContent = `Omarchy Remote • ${data.network?.ip || data.server?.host || 'local'} • uptime ${fmtUptime(data.system?.uptime)}`;

    const bat = data.system?.battery;
    if (bat && bat.present) {
      $('batteryValue').textContent = fmtPct(bat.percent);
      $('batterySub').textContent = bat.status || '—';
      $('batteryMeter').style.width = Math.max(0, Math.min(100, bat.percent || 0)) + '%';
      $('batteryMeter').style.background = bat.percent <= 15 && !bat.charging
        ? 'linear-gradient(90deg, #d98a8a, #e7b0b0)'
        : 'linear-gradient(90deg, #7eaf8d, #a8d5b2)';
    } else {
      $('batteryValue').textContent = '—';
      $('batterySub').textContent = 'No battery';
      $('batteryMeter').style.width = '0%';
    }

    const cpu = data.system?.cpuPercent;
    $('cpuValue').textContent = fmtPct(cpu);
    $('cpuSub').textContent = `load ${Number(data.system?.load1 ?? 0).toFixed(2)}`;
    $('cpuMeter').style.width = Math.max(0, Math.min(100, cpu || 0)) + '%';

    const mem = data.system?.mem;
    $('ramValue').textContent = fmtPct(mem?.percent);
    $('ramSub').textContent = mem?.used ? `${fmtBytes(mem.used)} / ${fmtBytes(mem.total)}` : '—';
    $('ramMeter').style.width = Math.max(0, Math.min(100, mem?.percent || 0)) + '%';

    const net = data.network || {};
    $('wifiValue').textContent = net.ssid || (net.connected ? 'Connected' : 'Offline');
    $('wifiSub').textContent = net.ip ? net.ip : 'No IP';
    const sig = Number.isFinite(net.signal) ? net.signal : (net.connected ? 70 : 0);
    $('wifiMeter').style.width = Math.max(0, Math.min(100, sig)) + '%';

    renderConnectivity(data);
    renderNetwork(net);
    renderVolume(data.volume || {});
    renderMedia(data.media || { players: [], activePlayer: null });
    renderApps(data.apps || []);
    renderActivity(data.activity || { items: [], network: null });
  }

  function setConnValue(elId, ok, label, subId, subText) {
    const el = $(elId);
    if (!el) return;
    el.innerHTML = `<span class="dot ${ok ? 'dot-ok' : ''}"></span><span>${escapeHtml(label)}</span>`;
    if (subId && $(subId) && subText !== undefined) $(subId).textContent = subText;
  }

  function renderConnectivity(data) {
    const net = data.network || {};
    const localOk = !!(data.server && data.server.localUrl);
    setConnValue('localConnValue', localOk, localOk ? 'Connected' : 'Disconnected', 'localConnSub', net.ssid ? `Same network: ${net.ssid}` : 'Same Wi-Fi / hotspot');
    setConnValue('laptopConnValue', true, 'Online', 'laptopConnSub', data.system?.hostname || 'This device');
    const localUrl = data.server?.localUrl || (net.ip ? `https://${net.ip}:5000` : '—');
    const lu = $('localUrlValue'); if (lu) lu.textContent = localUrl;
  }

  function renderNetwork(net) {
    $('netSsid').textContent = net.ssid || '—';
    $('netIface').textContent = net.interface || '—';
    $('netIp').textContent = net.ip || '—';
    $('netGateway').textContent = net.gateway || '—';
    $('netSignal').textContent = Number.isFinite(net.signal) ? `${net.signal}%` : '—';
  }

  function renderVolume(vol) {
    const pct = Number.isFinite(vol.volume) ? vol.volume : 0;
    $('volumePercent').textContent = Number.isFinite(vol.volume) ? `${pct}%` : '—%';
    $('volumeLabel').textContent = vol.muted ? 'Muted' : 'System output';
    $('muteBtn').textContent = vol.muted ? 'Unmute' : 'Mute';
    if (!state.volumeDragging) $('volumeSlider').value = String(pct);
    $('volumeSlider').style.setProperty('--vol-pct', pct + '%');
  }

  function renderMedia(media) {
    const active = media.activePlayer;
    const players = media.players || [];
    $('playerChip').textContent = active ? active.app : (players.length ? 'Player available' : 'No player');

    const sel = $('playerSelect');
    const prev = sel.value;
    sel.innerHTML = '';
    if (players.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No MPRIS players detected';
      sel.appendChild(opt);
      sel.disabled = true;
    } else {
      sel.disabled = false;
      for (const p of players) {
        const opt = document.createElement('option');
        opt.value = p.busName;
        opt.textContent = `${p.app} — ${p.status}${p.busName === media.active ? ' (active)' : ''}`;
        sel.appendChild(opt);
      }
      if (media.active) sel.value = media.active;
      else if (prev) sel.value = prev;
    }

    if (!active) {
      $('trackTitle').textContent = 'Nothing playing';
      $('trackArtist').textContent = 'Start music on Brave or VLC';
      $('trackAlbum').textContent = '\u00A0';
      $('playState').textContent = 'Stopped';
      $('trackTime').textContent = '—';
      $('mediaElapsed').textContent = '0:00';
      $('mediaDuration').textContent = '0:00';
      $('mediaProgressFill').style.width = '0%';
      setArt(null);
      setPlayIcon(false);
      return;
    }

    $('trackTitle').textContent = active.title || 'Unknown track';
    $('trackArtist').textContent = active.artist || active.app || 'Unknown artist';
    $('trackAlbum').textContent = active.album || '\u00A0';
    $('playState').textContent = active.status || 'Stopped';
    const pos = fmtTime(active.positionUs);
    const len = active.lengthUs ? fmtTime(active.lengthUs) : null;
    $('trackTime').textContent = len ? `${pos} / ${len}` : pos;
    $('mediaElapsed').textContent = pos || '0:00';
    $('mediaDuration').textContent = len || '0:00';
    const pct = (active.lengthUs > 0) ? Math.max(0, Math.min(100, (active.positionUs / active.lengthUs) * 100)) : 0;
    $('mediaProgressFill').style.width = pct + '%';
    setArt(active.artUrl);
    // Icon reflects ACTUAL MPRIS playback status only.
    setPlayIcon(active.status === 'Playing');
  }

  function setPlayIcon(playing) {
    $('playPauseIcon').innerHTML = playing
      ? '<path d="M7 5h3v14H7zm7 0h3v14h-3z"/>'
      : '<path d="M8 5v14l11-7z"/>';
    $('playPauseBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('playPauseBtn').setAttribute('title', playing ? 'Pause' : 'Play');
  }

  function setArt(url) {
    const img = $('artImg');
    const ph = $('artPlaceholder');
    if (!url) {
      img.classList.add('hidden');
      img.removeAttribute('src');
      img.dataset.src = '';
      ph.classList.remove('hidden');
      return;
    }
    if (img.dataset.src === url) return; // avoid unnecessary reload
    img.dataset.src = url;
    img.onload = () => { img.classList.remove('hidden'); ph.classList.add('hidden'); };
    img.onerror = () => { img.classList.add('hidden'); ph.classList.remove('hidden'); img.dataset.src = ''; };
    img.src = url;
  }

  function iconSvg(kind) {
    const icons = {
      browser: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 4 5.2 4 8.5s-1.5 6-4 8.5c-2.5-2.5-4-5.2-4-8.5s1.5-6 4-8.5Z"/></svg>',
      media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h11v8H4z"/><path d="m15 10 5-3v10l-5-3z"/></svg>',
      terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m5 7 4 4-4 4"/><path d="M11 17h8"/></svg>',
      files: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>',
      chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
      code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg>',
      music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 18V5l12-2v13"/><circle cx="7" cy="18" r="2"/><circle cx="19" cy="16" r="2"/></svg>',
      settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1 1 0 0 0 .2 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1 1 0 0 0-1.8.2 1 1 0 0 0-.2.6V21a2 2 0 0 1-4 0v-.1a1 1 0 0 0-1.8-.2 1 1 0 0 0-1.8-.2l-.1.1a2 2 0 0 1-2.8-2.8l.1-.1a1 1 0 0 0-.2-1.8 1 1 0 0 0-.6-.2H3a2 2 0 0 1 0-4h.1a1 1 0 0 0 .2-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1 1 0 0 0 1.8-.2 1 1 0 0 0 .2-.6V3a2 2 0 0 1 4 0v.1a1 1 0 0 0 1.8.2 1 1 0 0 0 1.8.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1 1 0 0 0 .2 1.8 1 1 0 0 0 .6.2H21a2 2 0 0 1 0 4h-.1a1 1 0 0 0-.5.2Z"/></svg>',
    };
    return icons[kind] || icons.browser;
  }

  function renderActivity(activity) {
    const list = $('activityList');
    const netChip = $('activityNet');
    if (!list) return;
    const net = activity && activity.network;
    if (netChip) netChip.textContent = net ? `↓ ${net.down || '0 B/s'} ↑ ${net.up || '0 B/s'}` : '—';
    const items = Array.isArray(activity?.items) ? activity.items : [];
    if (!items.length) {
      list.innerHTML = '<div class="muted small">No notable activity detected.</div>';
      return;
    }
    list.innerHTML = items.map(item => {
      const cpu = (Number(item.cpu) >= 1) ? `<span class="activity-cpu">${Math.round(item.cpu)}% CPU</span>` : '';
      return `
        <div class="activity-item">
          <div class="activity-main">
            <div class="activity-name">${escapeHtml(item.name)}</div>
            <div class="activity-detail">${escapeHtml(item.detail || 'Running')}</div>
          </div>
          ${cpu}
        </div>`;
    }).join('');
  }

  function renderApps(apps) {
    const grid = $('appsGrid');
    grid.innerHTML = '';
    for (const app of apps) {
      const card = document.createElement('div');
      card.className = 'app-card';
      card.innerHTML = `
        <div class="app-card-top">
          <div>
            <div class="app-name">${escapeHtml(app.name)}</div>
            <div class="app-state ${app.running ? 'running' : ''}">${app.running ? 'Running' : 'Not running'}</div>
          </div>
          <div class="app-icon">${iconSvg(app.icon)}</div>
        </div>
        <button class="btn app-open-btn" data-app-id="${escapeHtml(app.id)}">Open</button>
      `;
      grid.appendChild(card);
    }
    grid.querySelectorAll('[data-app-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-app-id');
        btn.disabled = true;
        btn.textContent = 'Opening…';
        try {
          await api('/api/apps/launch', { method: 'POST', body: JSON.stringify({ id }) });
          toast('Launch command sent', 'success');
          setTimeout(() => refreshStatus().catch(() => {}), 1200);
        } catch (e) {
          toast('Could not launch app: ' + e.message, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Open';
        }
      });
    });
  }

  async function mediaAction(action) {
    try {
      const endpoint = action === 'playPause' ? 'play-pause' : action;
      const r = await api(`/api/media/${endpoint}`, { method: 'POST', body: '{}' });
      if (r && r.state && r.state.players) {
        renderMedia(r.state);
      } else {
        setTimeout(() => refreshStatus().catch(() => {}), 150);
      }
      setTimeout(() => refreshStatus().catch(() => {}), 700);
    } catch (e) {
      toast('Media command failed: ' + (e.message || 'error'), 'error');
    }
  }

  async function mediaSeek(offsetUs) {
    try {
      const r = await api('/api/media/seek', { method: 'POST', body: JSON.stringify({ offsetUs }) });
      if (r && r.state) renderMedia(r.state);
      setTimeout(() => refreshStatus().catch(() => {}), 400);
    } catch (e) {
      toast('Seek failed: ' + e.message, 'error');
    }
  }

  function scheduleVolumeSend(value) {
    clearTimeout(state.volumeSendTimer);
    state.volumeSendTimer = setTimeout(async () => {
      const v = Number(value);
      if (state.lastVolumeSent === v) return;
      state.lastVolumeSent = v;
      try {
        if (!wsSend({ type: 'volume.set', volume: v })) {
          await api('/api/volume', { method: 'POST', body: JSON.stringify({ volume: v }) });
        }
      } catch (e) {}
    }, 120);
  }

  async function toggleMute() {
    try {
      if (!wsSend({ type: 'volume.mute', muted: 'toggle' })) {
        await api('/api/volume', { method: 'POST', body: JSON.stringify({ toggle: true }) });
      }
      setTimeout(() => refreshStatus().catch(() => {}), 150);
    } catch (e) { toast('Mute failed: ' + e.message, 'error'); }
  }

  function openModal({ eyebrow, title, body, confirmWord, okLabel, danger }) {
    return new Promise((resolve) => {
      $('modalEyebrow').textContent = eyebrow || 'Confirm action';
      $('modalTitle').textContent = title;
      $('modalBody').textContent = body;
      $('modalOk').textContent = okLabel || 'Confirm';
      $('modalOk').className = 'btn ' + (danger ? 'btn-danger-solid' : 'btn-primary');
      const wrap = $('modalConfirmWrap');
      const input = $('modalConfirmInput');
      input.value = '';
      if (confirmWord) {
        wrap.classList.remove('hidden');
        $('modalConfirmLabel').textContent = `Type "${confirmWord}" to confirm`;
        input.placeholder = confirmWord;
      } else {
        wrap.classList.add('hidden');
      }
      $('modalOverlay').classList.remove('hidden');
      $('modalOverlay').setAttribute('aria-hidden', 'false');

      const cleanup = (val) => {
        $('modalOverlay').classList.add('hidden');
        $('modalOverlay').setAttribute('aria-hidden', 'true');
        $('modalCancel').onclick = null;
        $('modalOk').onclick = null;
        $('modalOverlay').onclick = null;
        resolve(val);
      };
      $('modalCancel').onclick = () => cleanup(false);
      $('modalOverlay').onclick = (e) => { if (e.target === $('modalOverlay')) cleanup(false); };
      $('modalOk').onclick = () => {
        if (confirmWord && input.value.trim() !== confirmWord) {
          toast(`Type "${confirmWord}" exactly to confirm.`, 'error');
          input.focus();
          return;
        }
        cleanup(true);
      };
    });
  }

  async function handlePower(action) {
    const defs = {
      suspend: { eyebrow: 'Power', title: 'Suspend laptop?', body: 'This will put the laptop to sleep. You can wake it by pressing the power button or opening the lid (depending on laptop settings). The remote will reconnect after wake.', confirmWord: null, okLabel: 'Suspend', danger: false },
      restart: { eyebrow: 'Power', title: 'Restart laptop?', body: 'This will restart the laptop and close running apps. The remote will be unavailable until it boots and reconnects to Wi-Fi. Do this only when you mean it.', confirmWord: 'restart', okLabel: 'Restart laptop', danger: true },
      shutdown: { eyebrow: 'Power', title: 'Shut down laptop?', body: 'This will fully shut the laptop down. Important: you cannot turn it back on from this phone with ordinary software. Wake-on-LAN needs special hardware/network support and is not configured here. You will need physical access to power it on.', confirmWord: 'shutdown', okLabel: 'Shut down', danger: true },
    };
    const def = defs[action];
    if (!def) return;
    const ok = await openModal(def);
    if (!ok) return;
    try {
      await api('/api/power', { method: 'POST', body: JSON.stringify({ action, confirmation: action }) });
      toast(`${action} command sent`, 'success');
      if (action === 'suspend') setConn('warn', 'Suspending…');
      if (action === 'restart' || action === 'shutdown') setConn('warn', `${action}...`);
    } catch (e) {
      toast('Power action failed: ' + (e.message || 'error'), 'error');
    }
  }

  async function handleLogout() {
    const ok = await openModal({
      eyebrow: 'Pairing',
      title: 'Unpair this phone?',
      body: 'This removes the saved session on this phone. You can pair again later with a new code from the laptop.',
      okLabel: 'Unpair this phone',
      danger: false,
    });
    if (!ok) return;
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch {}
    state.authenticated = false;
    state.device = null;
    if (state.ws) try { state.ws.close(); } catch {}
    showScreen('pair');
    setConn('warn', 'Pair required');
    toast('Phone unpaired on this device');
  }

  async function enterMain() {
    showScreen('main');
    setConn('warn', 'Connecting…');
    await refreshStatus().catch(() => {});
    connectWs();
    startPolling(5000);
  }

  function bindEvents() {
    $('pairBtn').addEventListener('click', handlePair);
    $('pairCode').addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    });
    $('pairCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') handlePair(); });

    $('prevBtn').addEventListener('click', () => mediaAction('previous'));
    $('playPauseBtn').addEventListener('click', () => mediaAction('playPause'));
    $('nextBtn').addEventListener('click', () => mediaAction('next'));
    $('seekBackBtn').addEventListener('click', () => mediaSeek(-10_000_000));
    $('seekFwdBtn').addEventListener('click', () => mediaSeek(10_000_000));
    $('muteBtn').addEventListener('click', toggleMute);
    $('refreshBtn').addEventListener('click', () => refreshStatus().then(() => toast('Refreshed', 'success')).catch(() => {}));
    $('logoutBtn').addEventListener('click', handleLogout);

    const menuBtn = $('trackMenuBtn');
    const menu = $('trackMenu');
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.toggle('hidden');
    });
    document.addEventListener('click', () => menu.classList.add('hidden'));
    menu.addEventListener('click', (e) => e.stopPropagation());
    $('copyTrackLinkBtn').addEventListener('click', async () => {
      const url = state.status?.media?.activePlayer?.url || '';
      if (!url) { toast('No track link available from this player', 'error'); menu.classList.add('hidden'); return; }
      try {
        await navigator.clipboard.writeText(url);
        toast('Track link copied', 'success');
      } catch {
        const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); toast('Track link copied', 'success'); } catch { toast('Could not copy link', 'error'); }
        ta.remove();
      }
      menu.classList.add('hidden');
    });

    $('playerSelect').addEventListener('change', async (e) => {
      const busName = e.target.value;
      if (!busName) return;
      try {
        await api('/api/media/select', { method: 'POST', body: JSON.stringify({ busName }) });
        await refreshStatus();
      } catch (err) { toast('Could not select player', 'error'); }
    });

    const slider = $('volumeSlider');
    slider.addEventListener('input', (e) => {
      state.volumeDragging = true;
      const v = Number(e.target.value);
      $('volumePercent').textContent = v + '%';
      slider.style.setProperty('--vol-pct', v + '%');
      scheduleVolumeSend(v);
    });
    slider.addEventListener('change', (e) => {
      state.volumeDragging = false;
      scheduleVolumeSend(e.target.value);
    });
    ['pointerup', 'touchend', 'mouseup'].forEach(ev => slider.addEventListener(ev, () => { state.volumeDragging = false; }));

    document.querySelectorAll('[data-power]').forEach(btn => {
      btn.addEventListener('click', () => handlePower(btn.getAttribute('data-power')));
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.authenticated) refreshStatus().catch(() => {});
    });
  }

  async function init() {
    bindEvents();
    setConn('warn', 'Connecting…');
    const auth = await checkAuth();
    if (auth.authenticated) {
      await enterMain();
    } else {
      showScreen('pair');
      setConn('warn', 'Pair required');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
