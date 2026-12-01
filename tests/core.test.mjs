import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseYouTube, findYouTubeLinks, parseTime, cleanTabTitle, watchUrl, upsert, makeItem, exportText, formatClock,
} from '../shared/core.js';

const ID = 'dQw4w9WgXcQ';

test('여러 형태의 유튜브 주소를 알아본다', () => {
  const cases = [
    [`https://www.youtube.com/watch?v=${ID}`, 'video', 0],
    [`https://m.youtube.com/watch?v=${ID}&feature=share`, 'video', 0],
    [`https://youtu.be/${ID}?si=abcDEF123`, 'video', 0],
    [`https://youtu.be/${ID}?t=95`, 'video', 95],
    [`https://www.youtube.com/watch?v=${ID}&t=1m30s`, 'video', 90],
    [`https://youtube.com/shorts/${ID}?si=xyz`, 'shorts', 0],
    [`https://www.youtube.com/live/${ID}`, 'video', 0],
    [`https://music.youtube.com/watch?v=${ID}&list=RD`, 'video', 0],
    [`https://www.youtube.com/embed/${ID}?start=12`, 'video', 12],
  ];
  for (const [url, kind, t] of cases) {
    assert.deepEqual(parseYouTube(url), { videoId: ID, kind, t }, url);
  }
});

test('유튜브 영상이 아닌 주소는 거른다', () => {
  for (const url of [
    'https://www.youtube.com/', 'https://www.youtube.com/@channel', 'https://www.youtube.com/results?search_query=a',
    `https://notyoutube.com/watch?v=${ID}`, `https://evil.com/youtube.com/watch?v=${ID}`,
    'https://youtu.be/short', 'not a url', '', null,
  ]) {
    assert.equal(parseYouTube(url), null, String(url));
  }
});

test('공유 문구 속 링크를 찾는다 (유튜브 앱 공유 형태 포함)', () => {
  const text = `이거 봐봐!\nhttps://youtu.be/${ID}?si=Zx_9 그리고 youtube.com/shorts/abcdefghijk 도\n또 https://youtu.be/${ID}`;
  const found = findYouTubeLinks(text);
  assert.equal(found.length, 2);
  assert.equal(found[0].videoId, ID);
  assert.equal(found[1].kind, 'shorts');
  assert.deepEqual(findYouTubeLinks('링크 없음'), []);
});

test('시간 표기', () => {
  assert.equal(parseTime('1h2m3s'), 3723);
  assert.equal(parseTime('45s'), 45);
  assert.equal(parseTime('abc'), 0);
  assert.equal(formatClock(3723), '1:02:03');
  assert.equal(formatClock(95), '1:35');
});

test('탭 제목 정리', () => {
  assert.equal(cleanTabTitle('(12) 멋진 영상 - YouTube'), '멋진 영상');
  assert.equal(cleanTabTitle('노래 - YouTube Music'), '노래');
});

test('깨끗한 링크 만들기', () => {
  assert.equal(watchUrl({ videoId: ID, kind: 'video', t: 95 }), `https://youtu.be/${ID}`);
  assert.equal(watchUrl({ videoId: ID, kind: 'video', t: 95 }, true), `https://youtu.be/${ID}?t=95`);
  assert.equal(watchUrl({ videoId: ID, kind: 'shorts', t: 5 }, true), `https://youtube.com/shorts/${ID}`);
});

test('같은 영상은 중복 없이 맨 위로 올린다', () => {
  let items = [];
  items = upsert(items, makeItem({ videoId: ID, title: '첫 제목', channel: '채널' })).items;
  items = upsert(items, makeItem({ videoId: 'abcdefghijk', title: '다른 영상' })).items;
  const r = upsert(items, makeItem({ videoId: ID, title: '' }));
  assert.equal(r.duplicate, true);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].id, ID);
  assert.equal(r.items[0].title, '첫 제목', '빈 제목으로 덮어쓰지 않음');
});

test('내보내기 형식', () => {
  const items = [makeItem({ videoId: ID, title: '제목, "따옴표"', channel: '채널' })];
  assert.equal(exportText(items, 'text'), `제목, "따옴표"\nhttps://youtu.be/${ID}\n`);
  const csv = exportText(items, 'csv');
  assert.ok(csv.startsWith('﻿담은 날짜,제목,채널,링크'));
  assert.ok(csv.includes('"제목, ""따옴표"""'));
  assert.ok(exportText(items, 'md').startsWith(`- [제목, "따옴표"](https://youtu.be/${ID}) · 채널`));
});
