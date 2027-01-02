// 위시 링크의 종류 판정·기기 기록·열기 계측(src/lib/sourceLinkKind.ts — import 없는 순수 TS) 시험. 외부 접속·키 없음.
// 실행: deno test --no-lock supabase/tests/source_link_kind_test.ts
import { keysToRemove } from '../../src/lib/accountLogic.ts';
import {
  createLinkKindStore,
  decideLinkKind,
  LINK_KIND_KEY_PREFIX,
  openAndCapture,
  resolveLinkKind,
  type SourceLinkOpenKind,
} from '../../src/lib/sourceLinkKind.ts';

function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}\n  expected: ${e}\n  actual:   ${a}`);
}

const A = 'https://shop.test/p/1';
const B = 'https://other.test/p/2';
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// AsyncStorage 처럼 요청을 받은 순서대로 하나씩 처리하는 가짜 저장소. hold() 동안은 처리를 미룬다(느린 저장소).
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => T): Promise<T> => {
    const next = queue.then(job);
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    data,
    hold(): () => void {
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      queue = queue.then(() => gate);
      return release;
    },
    getItem: (key: string) => enqueue(() => data.get(key) ?? null),
    setItem: (key: string, value: string) => enqueue(() => void data.set(key, value)),
    multiRemove: (keys: string[]) => enqueue(() => keys.forEach((k) => data.delete(k))),
    getAllKeys: () => enqueue(() => [...data.keys()]),
  };
}

// ── 종류 판정 ────────────────────────────────────────────────

Deno.test('찾은 링크를 그대로 저장하면 찾은 종류(앞뒤 공백은 무시)', () => {
  for (const kind of ['official', 'site', 'search'] as const) {
    eq(decideLinkKind({ url: A, found: { url: A, kind } }), { action: 'set', kind });
  }
  eq(decideLinkKind({ url: ` ${A} `, found: { url: A, kind: 'site' } }), { action: 'set', kind: 'site' });
});

Deno.test('직접 넣었거나 찾은 링크를 고치면 manual', () => {
  eq(decideLinkKind({ url: A }), { action: 'set', kind: 'manual' });
  eq(decideLinkKind({ url: B, found: { url: A, kind: 'official' } }), { action: 'set', kind: 'manual' });
  eq(decideLinkKind({ url: B, previousUrl: A }), { action: 'set', kind: 'manual' });
  eq(decideLinkKind({ url: B, previousUrl: null }), { action: 'set', kind: 'manual' });
});

Deno.test('링크를 바꾸지 않고 저장하면 기록을 그대로 둔다', () => {
  eq(decideLinkKind({ url: A, previousUrl: A }), { action: 'keep' });
});

Deno.test('링크를 지우거나 비우면 기록도 지운다', () => {
  for (const url of [null, '', '  ']) {
    eq(decideLinkKind({ url, previousUrl: A }), { action: 'remove' });
    eq(decideLinkKind({ url, found: { url: A, kind: 'site' } }), { action: 'remove' });
  }
});

Deno.test('서버가 모르는 종류를 주면 기록하지 않는다(unknown)', () => {
  eq(decideLinkKind({ url: A, found: { url: A, kind: 'sponsored' } }), { action: 'remove' });
  eq(decideLinkKind({ url: A, found: { url: A, kind: 'manual' } }), { action: 'remove' });
});

Deno.test('저장값 읽기: 네 종류는 그대로, 없음·다른 URL·깨진 값·모르는 종류는 unknown', () => {
  for (const kind of ['official', 'site', 'search', 'manual']) {
    eq(resolveLinkKind(JSON.stringify({ kind, url: A }), A), kind);
  }
  eq(resolveLinkKind(JSON.stringify({ kind: 'site', url: A }), B), 'unknown', '다른 URL');
  for (const raw of [null, '', '{', 'null', '1', '[]', '"x"', JSON.stringify({ kind: 'site' }), JSON.stringify({ kind: 'x', url: A }), JSON.stringify({ url: A })]) {
    eq(resolveLinkKind(raw, A), 'unknown', String(raw));
  }
});

// ── 기기 기록 ────────────────────────────────────────────────

Deno.test('기록 갱신: 저장 → 그대로 둠 → 고침 → 지움', async () => {
  const store = createLinkKindStore(fakeStorage());
  eq(await store.kindOf('w1', A), 'unknown', '기록 없음(이전 위시·재설치·다른 기기)');
  store.begin()('w1', A, { action: 'set', kind: 'official' });
  eq(await store.kindOf('w1', A), 'official');
  store.begin()('w1', A, { action: 'keep' });
  eq(await store.kindOf('w1', A), 'official', '수정 없이 저장');
  store.begin()('w2', A, { action: 'keep' });
  eq(await store.kindOf('w2', A), 'unknown', '기록 없던 위시는 수정 없이 저장해도 unknown');
  store.begin()('w1', B, { action: 'set', kind: 'manual' });
  eq(await store.kindOf('w1', B), 'manual');
  eq(await store.kindOf('w1', A), 'unknown', 'URL 불일치');
  store.begin()('w1', null, { action: 'remove' });
  eq(await store.kindOf('w1', B), 'unknown', '링크 지움');
});

Deno.test('동시에 기록해도 서로 덮어쓰지 않고, 지운 위시만 사라진다', async () => {
  const storage = fakeStorage();
  const store = createLinkKindStore(storage);
  const release = storage.hold();
  store.begin()('w1', A, { action: 'set', kind: 'official' });
  store.begin()('w2', A, { action: 'set', kind: 'search' });
  store.begin()('w3', B, { action: 'set', kind: 'manual' });
  store.remove(['w2', 'w9']);
  store.remove([]);
  release();
  eq(await Promise.all(['w1', 'w2', 'w3'].map((id, i) => store.kindOf(id, i === 2 ? B : A))), ['official', 'unknown', 'manual']);
});

Deno.test('로그아웃·계정 삭제: 기록을 모두 지우고, 저장 중이던 기록이 뒤늦게 생기지 않는다', async () => {
  for (const kind of ['sign_out', 'delete_account'] as const) {
    const storage = fakeStorage({ other: 'x' });
    const store = createLinkKindStore(storage);
    store.begin()('w1', A, { action: 'set', kind: 'site' });
    const late = store.begin(); // 서버 응답을 기다리는 저장
    store.invalidate();
    await storage.multiRemove(keysToRemove(await storage.getAllKeys(), kind));
    late('w2', A, { action: 'set', kind: 'site' });
    eq(await storage.getAllKeys(), ['other'], kind);
    store.begin()('w3', A, { action: 'set', kind: 'manual' }); // 다시 로그인한 뒤에는 기록한다
    eq(await storage.getAllKeys(), ['other', `${LINK_KIND_KEY_PREFIX}w3`], kind);
  }
});

Deno.test('저장소가 실패하거나 멈춰도 쓰기·지우기는 바로 돌아오고 throw 하지 않는다', async () => {
  const fail = () => Promise.reject(new Error('disk'));
  const errors: unknown[] = [];
  const failing = createLinkKindStore({ getItem: fail, setItem: fail, multiRemove: fail }, (e) => errors.push(e));
  failing.begin()('w1', A, { action: 'set', kind: 'site' });
  failing.remove(['w1']);
  eq(await failing.kindOf('w1', A), 'unknown');
  eq(errors.length, 3);

  const broken = () => {
    throw new Error('no native module');
  };
  const sync = createLinkKindStore({ getItem: broken, setItem: broken, multiRemove: broken });
  sync.begin()('w1', A, { action: 'set', kind: 'site' });
  sync.remove(['w1']);
  eq(await sync.kindOf('w1', A), 'unknown');

  const never = () => new Promise<never>(() => {});
  const stuck = createLinkKindStore({ getItem: never, setItem: never, multiRemove: never });
  eq(stuck.begin()('w1', A, { action: 'set', kind: 'site' }), undefined);
  eq(stuck.remove(['w1']), undefined);
});

// ── 열기와 계측 ──────────────────────────────────────────────

Deno.test('열기에 성공하면 다섯 종류 각각 한 번 보낸다', async () => {
  for (const kind of ['official', 'site', 'search', 'manual', 'unknown'] as const) {
    const sent: string[] = [];
    await openAndCapture({ open: () => Promise.resolve(true), readKind: () => Promise.resolve(kind), capture: (k) => sent.push(k) });
    await tick();
    eq(sent, [kind]);
  }
});

Deno.test('열기에 실패하면 throw 하고 보내지 않는다', async () => {
  const sent: string[] = [];
  let thrown = false;
  await openAndCapture({
    open: () => Promise.reject(new Error('cannot open')),
    readKind: () => Promise.resolve('site'),
    capture: (k) => sent.push(k),
  }).catch(() => (thrown = true));
  await tick();
  eq([thrown, sent], [true, []]);
});

Deno.test('종류 읽기가 느리거나 실패해도, 계측이 throw 해도 열기는 그대로 끝난다', async () => {
  const sent: string[] = [];
  let opened = 0;
  let finishRead = (_: SourceLinkOpenKind) => {};
  const open = () => Promise.resolve(void opened++);
  await openAndCapture({ open, readKind: () => new Promise((resolve) => (finishRead = resolve)), capture: (k) => sent.push(k) });
  eq([opened, sent], [1, []], '읽기를 기다리지 않음');
  finishRead('site');
  await tick();
  eq(sent, ['site']);

  await openAndCapture({ open, readKind: () => Promise.reject(new Error('disk')), capture: (k) => sent.push(k) });
  await tick();
  eq(sent, ['site', 'unknown']);

  await openAndCapture({
    open,
    readKind: () => Promise.resolve('site'),
    capture: () => {
      throw new Error('posthog');
    },
  });
  await tick();
  eq(opened, 3);
});
