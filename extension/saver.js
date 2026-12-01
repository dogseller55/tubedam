// 크롬 확장 저장소 + 담기 동작 (팝업·백그라운드가 함께 씁니다)
import { parseYouTube, cleanTabTitle, fetchMeta, makeItem, upsert } from './lib/core.js';

const DEFAULT_SETTINGS = { autoSaveOnOpen: true, includeTime: false };

export const store = {
  async load() {
    const { items = [] } = await chrome.storage.local.get('items');
    return items;
  },
  async save(items) {
    await chrome.storage.local.set({ items });
  },
  async getSettings() {
    const { settings = {} } = await chrome.storage.local.get('settings');
    return { ...DEFAULT_SETTINGS, ...settings };
  },
  async setSettings(settings) {
    await chrome.storage.local.set({ settings });
  },
};

export const SETTINGS_SPEC = [
  { key: 'autoSaveOnOpen', label: '아이콘을 누르면 바로 담기' },
  { key: 'includeTime', label: '복사할 때 보던 위치(시간)부터 재생되는 링크로' },
];

/** 유튜브 탭에서 지금 재생 위치(초)를 읽습니다. 안 되면 0. */
async function readCurrentTime(tabId) {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const v = document.querySelector('#movie_player video, video');
        return v && !v.ended ? v.currentTime : 0;
      },
    });
    return res?.result || 0;
  } catch {
    return 0;
  }
}

/** 주소 하나를 담습니다. → { ok, duplicate, item } 또는 { ok:false } */
export async function saveUrl(url, { title = '', t, tabId } = {}) {
  const p = parseYouTube(url);
  if (!p) return { ok: false };
  const [meta, current] = await Promise.all([
    fetchMeta(p.videoId),
    tabId != null && t == null ? readCurrentTime(tabId) : Promise.resolve(t ?? p.t),
  ]);
  const entry = makeItem({
    ...p,
    t: current > 5 ? current : p.t,
    title: meta?.title || title,
    channel: meta?.channel || '',
    source: 'chrome',
    metaOk: !!meta,
  });
  const r = upsert(await store.load(), entry);
  await store.save(r.items);
  return { ok: true, duplicate: r.duplicate, item: r.item };
}

export function saveTab(tab) {
  return saveUrl(tab.url, { title: cleanTabTitle(tab.title), tabId: tab.id });
}

export async function updateBadge(count) {
  if (count == null) count = (await store.load()).length;
  await chrome.action.setBadgeBackgroundColor({ color: '#e8222b' });
  await chrome.action.setBadgeText({ text: count ? String(count > 999 ? '999+' : count) : '' });
}

/** 단축키·우클릭으로 담았을 때 아이콘 배지로 잠깐 알려줍니다. */
export async function flashBadge(ok) {
  await chrome.action.setBadgeBackgroundColor({ color: ok ? '#1a9a4a' : '#888888' });
  await chrome.action.setBadgeText({ text: ok ? '✓' : '×' });
  setTimeout(() => updateBadge(), 1500);
}
