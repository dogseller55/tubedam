// 튜브담기 공통 화면 — 담은 영상 목록, 복사, 내보내기, 붙여넣어 담기, 설정.
import {
  watchUrl, thumbUrl, formatClock, formatDate, exportText,
  findYouTubeLinks, makeItem, upsert, fetchMeta,
} from './core.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * store: { load(), save(items), getSettings(), setSettings(obj) } — 모두 Promise
 * opts: { source, settingsSpec: [{key,label}], canShare }
 */
export function mountList(root, store, opts = {}) {
  const canShare = opts.canShare && typeof navigator.share === 'function';
  root.innerHTML = `
    <div class="notice" hidden></div>
    <div class="searchbar"><input type="search" class="search" placeholder="제목·채널로 찾기" aria-label="검색"></div>
    <ul class="list"></ul>
    <p class="empty" hidden></p>
    <div class="footer">
      <button class="primary" data-act="copy-all">전체 복사</button>
      ${canShare ? '<button data-act="share-all">목록 보내기</button>' : ''}
      <button data-act="toggle-more" aria-expanded="false">더보기</button>
    </div>
    <div class="more" hidden>
      <div class="group">
        <div class="label">파일로 저장</div>
        <div class="row">
          <button data-act="export" data-fmt="text">메모장(.txt)</button>
          <button data-act="export" data-fmt="csv">엑셀(.csv)</button>
          <button data-act="export" data-fmt="md">노션·마크다운(.md)</button>
        </div>
      </div>
      <div class="group">
        <div class="label">링크 붙여넣어 담기</div>
        <textarea class="paste" rows="3" placeholder="유튜브 링크가 들어 있는 글을 붙여넣으세요. 여러 개도 한꺼번에 담겨요."></textarea>
        <div class="row"><button data-act="import">담기</button></div>
      </div>
      <div class="group settings"><div class="label">설정</div></div>
      <div class="group"><div class="row"><button class="danger" data-act="clear">전체 지우기</button></div></div>
    </div>
    <div class="toast" role="status" aria-live="polite"></div>`;

  const $ = (sel) => root.querySelector(sel);
  const listEl = $('.list');
  const emptyEl = $('.empty');
  const searchEl = $('.search');
  let items = [];
  let settings = {};
  let toastTimer;

  function toast(msg) {
    const el = $('.toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function notice(html, kind = 'ok') {
    const el = $('.notice');
    if (!html) { el.hidden = true; return; }
    el.className = `notice ${kind}`;
    el.innerHTML = html;
    el.hidden = false;
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  function visibleItems() {
    const q = searchEl.value.trim().toLowerCase();
    if (!q) return items;
    return items.filter((x) => `${x.title} ${x.channel}`.toLowerCase().includes(q));
  }

  function render() {
    const shown = visibleItems();
    const withTime = !!settings.includeTime;
    listEl.innerHTML = shown.map((x) => {
      const url = watchUrl(x, withTime);
      const sub = [
        x.channel && esc(x.channel),
        formatDate(x.savedAt),
        x.kind === 'shorts' ? '<span class="badge">쇼츠</span>' : '',
        x.t > 0 && x.kind !== 'shorts'
          ? `<a class="at" href="${esc(watchUrl(x, true))}" target="_blank" rel="noopener">▶ ${formatClock(x.t)}부터</a>` : '',
      ].filter(Boolean).join(' · ');
      return `<li class="item" data-id="${esc(x.id)}">
        <a class="thumb" href="${esc(url)}" target="_blank" rel="noopener"><img loading="lazy" alt="" src="${thumbUrl(x.videoId)}"></a>
        <div class="meta">
          <a class="title" href="${esc(url)}" target="_blank" rel="noopener">${esc(x.title) || '<span class="muted">제목 불러오는 중…</span>'}</a>
          <div class="sub">${sub}</div>
        </div>
        <div class="acts">
          <button class="icon" data-act="copy" title="링크 복사" aria-label="링크 복사">복사</button>
          <button class="icon" data-act="del" title="지우기" aria-label="지우기">✕</button>
        </div>
      </li>`;
    }).join('');
    emptyEl.hidden = shown.length > 0;
    emptyEl.textContent = items.length ? '찾는 영상이 없어요.' : (opts.emptyText || '아직 담은 영상이 없어요.');
    $('.footer').hidden = items.length === 0;
    root.dispatchEvent(new CustomEvent('count', { detail: items.length }));
  }

  function renderSettings() {
    const box = $('.settings');
    box.querySelectorAll('label').forEach((l) => l.remove());
    for (const s of opts.settingsSpec || []) {
      const l = document.createElement('label');
      l.className = 'check';
      l.innerHTML = `<input type="checkbox" data-key="${esc(s.key)}" ${settings[s.key] ? 'checked' : ''}> ${esc(s.label)}`;
      box.appendChild(l);
    }
  }

  async function persist() {
    await store.save(items);
    render();
  }

  async function refresh() {
    [items, settings] = await Promise.all([store.load(), store.getSettings()]);
    renderSettings();
    render();
  }

  /** 제목을 못 가져온 영상(오프라인에서 담은 것 등)을 다시 시도 */
  async function fillMissingMeta() {
    const todo = items.filter((x) => !x.metaOk).slice(0, 10);
    if (!todo.length) return;
    const found = new Map();
    await Promise.all(todo.map(async (x) => {
      const meta = await fetchMeta(x.videoId);
      if (meta) found.set(x.id, meta);
    }));
    if (!found.size) return;
    // 기다리는 동안 다른 곳에서 목록이 바뀌었을 수 있으니 최신 목록에 덧씌웁니다.
    items = (await store.load()).map((x) => (found.has(x.id) ? { ...x, ...found.get(x.id), metaOk: true } : x));
    await persist();
  }

  /** 글 속 유튜브 링크들을 담습니다. fallbackTitle은 링크가 하나일 때만 씁니다. */
  async function addFromText(text, { fallbackTitle = '', source = opts.source } = {}) {
    const found = findYouTubeLinks(text);
    if (!found.length) return { added: 0, dupes: 0, items: [] };
    const metas = await Promise.all(found.map((p) => fetchMeta(p.videoId)));
    items = await store.load();
    let added = 0;
    let dupes = 0;
    const saved = [];
    // 순서 유지: 글의 첫 링크가 맨 위에 오도록 거꾸로 넣습니다.
    for (let i = found.length - 1; i >= 0; i--) {
      const p = found[i];
      const meta = metas[i];
      const entry = makeItem({
        ...p, source, metaOk: !!meta,
        title: meta?.title || (found.length === 1 ? fallbackTitle : ''),
        channel: meta?.channel || '',
      });
      const r = upsert(items, entry);
      items = r.items;
      r.duplicate ? dupes++ : added++;
      saved.unshift(r.item);
    }
    await persist();
    return { added, dupes, items: saved };
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const li = btn.closest('.item');
    const item = li && items.find((x) => x.id === li.dataset.id);
    const withTime = !!settings.includeTime;

    if (act === 'copy' && item) {
      if (await copy(`${item.title}\n${watchUrl(item, withTime)}`)) toast('제목과 링크를 복사했어요');
    } else if (act === 'del' && item) {
      const idx = items.indexOf(item);
      items.splice(idx, 1);
      await persist();
      toast('지웠어요');
    } else if (act === 'copy-all') {
      const list = visibleItems();
      if (await copy(exportText(list, 'text', withTime))) toast(`${list.length}개를 복사했어요. 카톡·메모에 붙여넣으세요`);
    } else if (act === 'share-all') {
      try { await navigator.share({ title: '튜브담기 목록', text: exportText(visibleItems(), 'text', withTime) }); } catch { /* 사용자가 취소 */ }
    } else if (act === 'toggle-more') {
      const more = $('.more');
      more.hidden = !more.hidden;
      btn.setAttribute('aria-expanded', String(!more.hidden));
      btn.textContent = more.hidden ? '더보기' : '접기';
    } else if (act === 'export') {
      const fmt = btn.dataset.fmt;
      const day = new Date().toISOString().slice(0, 10);
      const ext = { text: 'txt', csv: 'csv', md: 'md' }[fmt];
      const type = { text: 'text/plain', csv: 'text/csv', md: 'text/markdown' }[fmt];
      download(`튜브담기_${day}.${ext}`, exportText(items, fmt, withTime), `${type};charset=utf-8`);
    } else if (act === 'import') {
      const ta = $('.paste');
      const r = await addFromText(ta.value, { source: opts.source });
      if (!r.added && !r.dupes) { toast('유튜브 링크를 찾지 못했어요'); return; }
      ta.value = '';
      toast(`${r.added}개 담았어요${r.dupes ? ` (이미 있던 ${r.dupes}개는 맨 위로)` : ''}`);
    } else if (act === 'clear') {
      if (!items.length || !confirm(`담은 영상 ${items.length}개를 모두 지울까요? 되돌릴 수 없어요.`)) return;
      items = [];
      await persist();
    }
  });

  root.addEventListener('change', async (e) => {
    const key = e.target.dataset?.key;
    if (!key) return;
    settings[key] = e.target.checked;
    await store.setSettings(settings);
    render();
  });

  searchEl.addEventListener('input', render);

  return { refresh, render, notice, toast, addFromText, fillMissingMeta, getItems: () => items };
}

export { esc };
