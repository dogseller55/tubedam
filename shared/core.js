// 튜브담기 공통 로직 — 크롬 확장과 안드로이드 웹앱이 같은 파일을 씁니다.
// 수정은 shared/ 에서만 하고 scripts/sync-shared.sh 로 복사하세요.

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HOST_RE = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;

/** "90", "90s", "1m30s", "1h2m3s" → 초 */
export function parseTime(v) {
  if (!v) return 0;
  v = String(v).trim();
  if (/^\d+$/.test(v)) return Number(v);
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!m) return 0;
  return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
}

/** 유튜브 주소에서 영상 ID·종류·시작 시간을 뽑습니다. 유튜브 영상이 아니면 null. */
export function parseYouTube(input) {
  if (!input) return null;
  let u;
  try { u = new URL(String(input).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !HOST_RE.test(u.hostname)) return null;

  const parts = u.pathname.split('/').filter(Boolean);
  let id = null;
  let kind = 'video';
  if (/(^|\.)youtu\.be$/i.test(u.hostname)) {
    id = parts[0];
  } else if (parts[0] === 'watch' || parts.length === 0) {
    id = u.searchParams.get('v');
  } else if (['shorts', 'live', 'embed', 'v', 'e'].includes(parts[0])) {
    id = parts[1];
    if (parts[0] === 'shorts') kind = 'shorts';
  }
  if (!id || !ID_RE.test(id)) return null;

  const hashT = (u.hash.match(/[#&]t=([^&]+)/) || [])[1];
  const t = parseTime(u.searchParams.get('t') || u.searchParams.get('start') || hashT);
  return { videoId: id, kind, t };
}

/** 아무 글(공유 문구 등) 속에서 유튜브 링크를 모두 찾습니다. 같은 영상은 한 번만. */
export function findYouTubeLinks(text) {
  const re = /(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s<>"'`)\]}]+/gi;
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').match(re) || []) {
    const url = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
    const p = parseYouTube(url);
    if (p && !seen.has(p.videoId)) { seen.add(p.videoId); out.push(p); }
  }
  return out;
}

/** 브라우저 탭 제목 "(3) 제목 - YouTube" → "제목" */
export function cleanTabTitle(title) {
  return String(title || '')
    .replace(/^\(\d+\+?\)\s*/, '')
    .replace(/\s*-\s*YouTube(?: Music)?\s*$/i, '')
    .trim();
}

export function watchUrl(item, withTime = false) {
  if (item.kind === 'shorts') return `https://youtube.com/shorts/${item.videoId}`;
  const base = `https://youtu.be/${item.videoId}`;
  return withTime && item.t > 0 ? `${base}?t=${Math.floor(item.t)}` : base;
}

export function thumbUrl(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

/** 유튜브 공식 oEmbed로 제목·채널명을 가져옵니다(로그인·키 불필요). 실패하면 null. */
export async function fetchMeta(videoId, timeoutMs = 4000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl && setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const target = `https://www.youtube.com/watch?v=${videoId}`;
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(target)}`,
      ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) return null;
    const j = await res.json();
    return { title: j.title || '', channel: j.author_name || '' };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function makeItem({ videoId, kind = 'video', t = 0, title = '', channel = '', source = 'web', metaOk = false }) {
  return { id: videoId, videoId, kind, t: Math.max(0, Math.floor(t || 0)), title, channel, source, metaOk, savedAt: Date.now() };
}

/** 목록 맨 위에 넣습니다. 이미 있던 영상이면 맨 위로 올리고 duplicate=true. */
export function upsert(items, entry) {
  const old = items.find((x) => x.id === entry.id);
  const merged = old
    ? { ...old, ...entry, title: entry.title || old.title, channel: entry.channel || old.channel,
        metaOk: entry.metaOk || old.metaOk, t: entry.t || old.t, note: old.note }
    : entry;
  return { items: [merged, ...items.filter((x) => x.id !== entry.id)], duplicate: !!old, item: merged };
}

export function formatClock(sec) {
  sec = Math.floor(sec || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const opts = { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleString('ko-KR', opts);
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 목록을 글로 바꿉니다. fmt: 'text' | 'md' | 'csv' */
export function exportText(items, fmt = 'text', withTime = false) {
  const title = (x) => x.title || '(제목 없음)';
  if (fmt === 'md') {
    return items.map((x) => `- [${title(x).replace(/[[\]]/g, '')}](${watchUrl(x, withTime)})` +
      (x.channel ? ` · ${x.channel}` : '') + ` · ${formatDate(x.savedAt)}`).join('\n') + '\n';
  }
  if (fmt === 'csv') {
    const rows = [['담은 날짜', '제목', '채널', '링크']].concat(items.map((x) => [
      new Date(x.savedAt).toLocaleString('ko-KR'), title(x), x.channel || '', watchUrl(x, withTime),
    ]));
    return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
  return items.map((x) => `${title(x)}\n${watchUrl(x, withTime)}`).join('\n\n') + '\n';
}
