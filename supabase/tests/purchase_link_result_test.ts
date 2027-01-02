// 앱의 링크 찾기 결과 판정과 중복 방지·계측 흐름(src/lib/purchaseLinkResult.ts — import 없는 순수 TS) 시험. 외부 접속·키 없음.
// 시간 초과·네트워크 오류·응답 코드는 설치된 supabase-js 를 가짜 fetch 에 연결해 실제 오류 모양으로 확인한다(node_modules 필요).
// 실행: deno test --no-lock supabase/tests/purchase_link_result_test.ts
import { createClient } from '@supabase/supabase-js';

import {
  callWithTimeout,
  judgeError,
  judgeResponse,
  type LinkSearch,
  type PurchaseLinkOutcome,
  startLinkSearch,
  toResultProps,
} from '../../src/lib/purchaseLinkResult.ts';

function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}\n  expected: ${e}\n  actual:   ${a}`);
}

const LINK = { url: 'https://shop.test/p/1', domain: 'shop.test', kind: 'site' as const };

const json = (body: string, status = 200, headers: Record<string, string> = {}) => () =>
  Promise.resolve(new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } }));

// 앱과 같은 방법(signal 을 넘겨 functions.invoke)으로 부른다.
function call(fakeFetch: (signal: AbortSignal) => Promise<Response>, timeoutMs = 5_000): Promise<PurchaseLinkOutcome> {
  const client = createClient('https://db.test', 'test-anon', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (_input, init) => fakeFetch(init!.signal!) },
  });
  return callWithTimeout(
    (signal) => client.functions.invoke('find-purchase-links', { body: { productName: 'x' }, signal }),
    timeoutMs,
  );
}

Deno.test('응답 코드별 결과: 503·504 는 server_error, 429 만 rate_limited', async () => {
  const cases: [number, string][] = [
    [400, 'server_error'],
    [401, 'unauthorized'],
    [429, 'rate_limited'],
    [500, 'server_error'],
    [502, 'server_error'],
    [503, 'server_error'],
    [504, 'server_error'],
  ];
  for (const [status, result] of cases) {
    eq(await call(json('{"error":"x"}', status)), { result, link: null }, String(status));
  }
});

Deno.test('정상 응답: 링크 있음·없음, 읽을 수 없는 본문·중계 오류는 server_error', async () => {
  eq(await call(json(JSON.stringify({ link: LINK }))), { result: 'found', link: LINK });
  eq(await call(json('{"link":null}')), { result: 'not_found', link: null });
  eq(await call(json('<html>')), { result: 'server_error', link: null });
  eq(await call(json('{}', 500, { 'x-relay-error': 'true' })), { result: 'server_error', link: null });
});

Deno.test('네트워크 오류와 시간 초과를 가른다(응답 전·본문을 읽는 중 모두)', async () => {
  eq(await call(() => Promise.reject(new TypeError('Network request failed'))), { result: 'network_error', link: null });

  const beforeResponse = (signal: AbortSignal) =>
    new Promise<Response>((_, reject) =>
      signal.addEventListener('abort', () => reject(new Error('fetch failed: canceled')))
    );
  eq(await call(beforeResponse, 20), { result: 'timeout', link: null });

  const whileReading = (signal: AbortSignal) => {
    const body = new ReadableStream({
      start: (c) => signal.addEventListener('abort', () => c.error(signal.reason)),
    });
    return Promise.resolve(new Response(body, { headers: { 'content-type': 'application/json' } }));
  };
  eq(await call(whileReading, 20), { result: 'timeout', link: null });
});

Deno.test('호출이 throw 해도 결과로 돌려주고, 끝나면 타이머를 지운다', async () => {
  const seen: unknown[] = [];
  const boom = new Error('boom');
  eq(await callWithTimeout(() => { throw boom; }, 60_000, (e) => seen.push(e)), { result: 'network_error', link: null });
  eq(seen.length === 1 && seen[0] === boom, true);
  // 타이머가 남으면 Deno 의 누수 검사가 이 시험을 실패시킨다.
});

Deno.test('오류 응답을 받았으면 타이머와 겹쳐도 그 응답을 따른다', () => {
  eq(judgeError({ name: 'FunctionsHttpError', context: { status: 429 } }, true).result, 'rate_limited');
  eq(judgeError({ name: 'FunctionsFetchError' }, true).result, 'timeout');
  eq(judgeError(undefined, false).result, 'network_error');
});

Deno.test('본문 판정: https 가 아니거나 모양이 다르면 링크로 받지 않는다', () => {
  for (const data of [{ link: { ...LINK, url: 'http://shop.test' } }, { link: {} }, { link: 'https://a.test' }, {}, null, 'x']) {
    eq(judgeResponse(data), { result: 'server_error', link: null }, JSON.stringify(data));
  }
});

Deno.test('이벤트 속성: 내용 없이 정해진 값만, kind 는 세 값일 때만', () => {
  const base = { searchId: 'id-1', durationMs: 1200, savedBeforeResult: true };
  const found = (kind: string) => ({ result: 'found', link: { ...LINK, kind } }) as PurchaseLinkOutcome;
  for (const kind of ['official', 'site', 'search']) {
    eq(toResultProps({ ...base, outcome: found(kind), channel: { domain: 'shop.test' } }), {
      search_id: 'id-1',
      result: 'found',
      kind,
      channel: 'domain',
      duration_ms: 1200,
      saved_before_result: true,
    });
  }
  const unknown = toResultProps({ ...base, outcome: found('https://leak.test'), channel: { mall: 'coupang' } });
  eq('kind' in unknown, false);
  eq(unknown.channel, 'mall');
  const none = toResultProps({ ...base, outcome: { result: 'timeout', link: null }, channel: null });
  eq(none, { search_id: 'id-1', result: 'timeout', channel: 'none', duration_ms: 1200, saved_before_result: true });
});

// 찾기 1건의 흐름(startLinkSearch). 등록 폼 하나를 흉내 낸다: 찾기는 finish() 를 부를 때 끝나고, ID 는 id-1, id-2 … 순서다.
const FOUND: PurchaseLinkOutcome = { result: 'found', link: LINK };
const TIMEOUT: PurchaseLinkOutcome = { result: 'timeout', link: null };

function form(options: { newId?: () => string } = {}) {
  const searches = new Map<string, LinkSearch>();
  const events: { event: string; props: Record<string, unknown> }[] = [];
  const finds: { key: string; finish: (outcome: PurchaseLinkOutcome) => void }[] = [];
  const state = { now: 1_000, blocked: false, saved: false };
  let ids = 0;
  return {
    events,
    finds,
    state,
    searches,
    // 화면이 다시 그려지거나 조합이 바뀔 때 훅의 effect 가 부르는 것과 같다.
    render: (key: string) =>
      startLinkSearch(searches, key, null, {
        find: () => new Promise((finish) => finds.push({ key, finish })),
        capture: (event: string, props: Record<string, unknown>) => void events.push({ event, props }),
        newId: options.newId ?? (() => `id-${++ids}`),
        now: () => state.now,
        isBlocked: () => state.blocked,
        isSaved: () => state.saved,
      }),
    of: (event: string) => events.filter((e) => e.event === event).map((e) => e.props),
  };
}

Deno.test('같은 조합을 여러 번 불러도(찾는 중·끝난 뒤) 찾기·시작·결과는 1회씩', async () => {
  const f = form();
  const search = f.render('A')!;
  eq(f.render('A'), null);
  f.state.now += 700;
  f.finds[0].finish(FOUND);
  eq(await search.promise, LINK);
  eq(f.render('A'), null);
  eq(f.finds.length, 1);
  eq(f.events, [
    { event: 'purchase_link_started', props: { search_id: 'id-1' } },
    {
      event: 'purchase_link_result',
      props: {
        search_id: 'id-1',
        result: 'found',
        kind: 'site',
        channel: 'none',
        duration_ms: 700,
        saved_before_result: false,
      },
    },
  ]);
});

Deno.test('A → B → A 로 바뀌어도 조합마다 1회', async () => {
  const f = form();
  for (const key of ['A', 'B', 'A']) f.render(key);
  eq(f.finds.map((x) => x.key), ['A', 'B']);
  for (const x of f.finds) x.finish(FOUND);
  await Promise.all([...f.searches.values()].map((s) => s.promise));
  f.render('A');
  eq(f.finds.length, 2);
  eq(f.of('purchase_link_started').map((p) => p.search_id), ['id-1', 'id-2']);
  eq(f.of('purchase_link_result').map((p) => p.search_id), ['id-1', 'id-2']);
});

Deno.test('겹친 찾기에서 늦게 시작한 쪽이 먼저 끝나도 search_id 와 결과·시간의 짝이 맞는다', async () => {
  const f = form();
  const a = f.render('A')!;
  f.state.now += 100;
  const b = f.render('B')!;
  f.state.now += 100;
  f.finds[1].finish(TIMEOUT);
  eq(await b.promise, null);
  f.state.now += 100;
  f.finds[0].finish(FOUND);
  eq(await a.promise, LINK);
  eq(f.of('purchase_link_result').map((p) => [p.search_id, p.result, p.duration_ms]), [
    ['id-2', 'timeout', 100],
    ['id-1', 'found', 300],
  ]);
});

Deno.test('실패 결과도 1회만 보내고, 같은 조합을 다시 찾지 않는다', async () => {
  const results = ['not_found', 'timeout', 'network_error', 'rate_limited', 'server_error', 'unauthorized'] as const;
  for (const result of results) {
    const f = form();
    const search = f.render('A')!;
    f.finds[0].finish({ result, link: null });
    eq(await search.promise, null);
    eq(f.render('A'), null);
    eq(f.finds.length, 1, result);
    eq(f.of('purchase_link_started').length, 1, result);
    eq(f.of('purchase_link_result').map((p) => p.result), [result]);
  }
});

Deno.test('saved_before_result: 찾는 중에 저장하면 true, 결과가 온 뒤 저장하면 false', async () => {
  for (const savedFirst of [true, false]) {
    const f = form();
    const search = f.render('A')!;
    f.state.saved = savedFirst;
    f.finds[0].finish(FOUND);
    await search.promise;
    f.state.saved = true;
    eq(f.of('purchase_link_result').map((p) => p.saved_before_result), [savedFirst]);
  }
});

Deno.test('저장이 시작된 뒤에는 새 찾기와 이벤트가 없고, 저장이 실패해 풀리면 다시 찾을 수 있다', () => {
  const f = form();
  f.state.blocked = true;
  eq(f.render('A'), null);
  eq([f.finds.length, f.events.length, f.searches.size], [0, 0, 0]);
  f.state.blocked = false;
  eq(f.render('A') !== null, true);
  eq([f.finds.length, f.events.length], [1, 1]);
});

Deno.test('ID 를 만들지 못하면 이벤트 없이 찾기는 끝까지 간다', async () => {
  const f = form({
    newId: () => {
      throw new Error('no native uuid');
    },
  });
  const search = f.render('A')!;
  eq(f.render('A'), null);
  f.finds[0].finish(FOUND);
  eq(await search.promise, LINK);
  eq([f.finds.length, f.events.length], [1, 0]);
});
