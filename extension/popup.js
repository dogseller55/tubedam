import { parseYouTube } from './lib/core.js';
import { mountList, esc } from './lib/ui.js';
import { store, saveTab, SETTINGS_SPEC, updateBadge } from './saver.js';

const app = document.getElementById('app');
const countEl = document.querySelector('.count');
app.addEventListener('count', (e) => { countEl.textContent = `${e.detail}개`; });

const ui = mountList(app, store, {
  source: 'chrome',
  settingsSpec: SETTINGS_SPEC,
  emptyText: '유튜브 영상을 보다가 이 아이콘을 누르면 여기에 쌓여요.',
});

async function saveAndTell(tab) {
  const r = await saveTab(tab);
  await ui.refresh();
  if (!r.ok) { ui.notice('이 페이지에서는 영상을 찾지 못했어요.', 'warn'); return; }
  ui.notice(`${r.duplicate ? '이미 담긴 영상이라 맨 위로 올렸어요' : '담았어요 ✓'}
    <span class="small">${esc(r.item.title || '')}</span>`, 'ok');
  updateBadge();
}

(async () => {
  const settings = await store.getSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const onVideo = tab && parseYouTube(tab.url);
  await ui.refresh();

  if (onVideo && settings.autoSaveOnOpen) {
    await saveAndTell(tab);
  } else if (onVideo) {
    ui.notice('<button class="primary" id="saveNow">지금 영상 담기</button>', 'ok');
    document.getElementById('saveNow').addEventListener('click', () => saveAndTell(tab));
  } else {
    ui.notice(`유튜브 영상 페이지에서 누르면 바로 담겨요.
      <span class="small">단축키 ⌘(Ctrl)+Shift+S, 또는 영상 링크 우클릭 → "튜브담기에 이 영상 담기"</span>`, 'warn');
  }
  ui.fillMissingMeta();
})();
