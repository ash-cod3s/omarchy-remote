async function load() {
  const s = await chrome.storage.local.get(['baseUrl','token']);
  document.getElementById('baseUrl').value = s.baseUrl || '';
  document.getElementById('token').value = s.token || '';
}
document.getElementById('save').addEventListener('click', async () => {
  const baseUrl = document.getElementById('baseUrl').value.trim().replace(/\/$/, '');
  const token = document.getElementById('token').value.trim();
  await chrome.storage.local.set({ baseUrl, token });
  document.getElementById('status').textContent = 'Saved. Keep a YouTube/YouTube Music tab open.';
});
load();
