import { mountList, esc } from './lib/ui.js';

// ── 저장소: 이 휴대폰 브라우저 안에 저장 (2단계에서 계정 동기화로 바뀔 자리) ──
const KEY_ITEMS = 'tubedam.items';
const KEY_SETTINGS = 'tubedam.settings';
const DEFAULT_SETTINGS = { autoClose: true, includeTime: false };

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장 공간 부족 등 */ }
}

const store = {
  async load() { return readJson(KEY_ITEMS, []); },
  async save(items) { writeJson(KEY_ITEMS, items); },
  async getSettings() { return { ...DEFAULT_SETTINGS, ...readJson(KEY_SETTINGS, {}) }; },
  async setSettings(s) { writeJson(KEY_SETTINGS, s); },
};

const app = document.getElementById('app');
const countEl = document.querySelector('.count');
app.addEventListener('count', (e) => { countEl.textContent = `${e.detail}개`; });

const ui = mountList(app, store, {
  source: 'android',
  canShare: true,
  settingsSpec: [
    { key: 'autoClose', label: '공유로 담은 뒤 자동으로 닫기 (유튜브로 바로 돌아가기)' },
    { key: 'includeTime', label: '복사할 때 공유한 시간부터 재생되는 링크로' },
  ],
  emptyText: '유튜브 앱에서 공유 → 튜브담기를 누르면 여기에 쌓여요.',
});

// ── 공유로 들어온 경우 ──
async function handleShare() {
  const q = new URLSearchParams(location.search);
  if (!['url', 'text', 'title'].some((k) => q.has(k))) return false;
  history.replaceState(null, '', location.pathname); // 새로고침해도 두 번 담기지 않게

  const blob = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join('\n');
  const r = await ui.addFromText(blob, { fallbackTitle: q.get('title') || '', source: 'android' });
  if (!r.items.length) {
    ui.notice(`유튜브 링크를 찾지 못했어요.<span class="small">${esc(blob.slice(0, 120))}</span>`, 'warn');
    return true;
  }
  const first = r.items[0];
  const head = r.dupes && !r.added ? '이미 담긴 영상이라 맨 위로 올렸어요' : '담았어요 ✓';
  const more = r.items.length > 1 ? ` 외 ${r.items.length - 1}개` : '';
  ui.notice(`${head}<span class="small">${esc(first.title || '')}${more}</span>`, 'ok big');

  const settings = await store.getSettings();
  if (settings.autoClose) {
    // 공유로 열린 창은 닫으면 유튜브 앱으로 돌아갑니다. 닫히지 않는 환경이면 그대로 둡니다.
    setTimeout(() => window.close(), 1200);
  }
  return true;
}

// ── 설치 안내 ──
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const installBox = document.querySelector('.install');
const installBtn = document.getElementById('installBtn');
let deferredPrompt = null;
if (!standalone) installBox.hidden = false;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false;
});
installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});
addEventListener('appinstalled', () => { installBox.hidden = true; });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

(async () => {
  await ui.refresh();
  await handleShare();
  ui.fillMissingMeta();
})();
