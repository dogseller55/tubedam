import { saveTab, saveUrl, updateBadge, flashBadge } from './saver.js';

const YT_PATTERNS = [
  '*://*.youtube.com/watch*',
  '*://*.youtube.com/shorts/*',
  '*://*.youtube.com/live/*',
  '*://youtu.be/*',
];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'save-link',
      title: '튜브담기에 이 영상 담기',
      contexts: ['link'],
      targetUrlPatterns: YT_PATTERNS,
    });
    chrome.contextMenus.create({
      id: 'save-page',
      title: '튜브담기에 지금 영상 담기',
      contexts: ['page', 'video'],
      documentUrlPatterns: YT_PATTERNS,
    });
  });
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => updateBadge());

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  let r;
  if (info.menuItemId === 'save-link') {
    // 피드·검색결과의 링크: 링크 글자를 임시 제목으로 쓰고, 공식 제목으로 덮어씁니다.
    r = await saveUrl(info.linkUrl, { title: info.selectionText || '', t: 0 });
  } else {
    r = await saveTab(tab);
  }
  flashBadge(r.ok);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'save-current') return;
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = tab ? await saveTab(tab) : { ok: false };
  flashBadge(r.ok);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.items) updateBadge(changes.items.newValue?.length || 0);
});
