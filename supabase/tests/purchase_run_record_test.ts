// 실행 기록 저장과 저장 실패 이유 저장(run_record.ts, 0010·0011) 시험 — 외부 접속·키 없음(node_modules 필요).
// 배포 함수(index.ts)를 그대로 불러 가짜 fetch 에 연결한다: 로그인·한도·Claude·Web Risk·몰 접속은 늘 성공하고
// 저장 함수 2개의 응답만 바꾼다. 응답을 받은 뒤에야 저장이 끝나게 해, 저장이 응답을 늦추거나 바꾸지 않는지도 본다.
// 실행: deno test --no-lock supabase/tests/purchase_run_record_test.ts
import { runErrorCode } from '../functions/find-purchase-links/run_record.ts';

function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}\n  expected: ${e}\n  actual:   ${a}`);
}

const USER_ID = '11111111-2222-4333-8444-555555555555';
const ENV: Record<string, string> = {
  ANTHROPIC_API_KEY: 'test',
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'test-anon',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  WEB_RISK_API_KEY: 'test',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const saved = () => new Response(null, { status: 204 });
const reject = (e: Error) => () => {
  throw e;
};
// 메시지에 저장하려던 값이 섞인 Postgres 오류
const checkViolation = () =>
  json({ code: '23514', message: 'violates check: coupang.com', details: `Failing row: ${USER_ID}`, hint: null }, 400);

type Outcome = { status: number; body: unknown; errorArgs: Record<string, unknown>[]; runCalls: number; logs: string[] };

// 배포 함수는 불러올 때 Deno.serve 로 처리기를 등록하므로, 그 처리기를 붙잡아 직접 부른다.
let handler: ((req: Request) => Promise<Response>) | null = null;
async function loadHandler(): Promise<(req: Request) => Promise<Response>> {
  if (handler) return handler;
  const original = Deno.serve;
  Deno.serve = ((h: (req: Request) => Promise<Response>) => {
    handler = h;
  }) as unknown as typeof Deno.serve;
  try {
    await import('../functions/find-purchase-links/index.ts');
  } finally {
    Deno.serve = original;
  }
  return handler!;
}

async function request(saveRun: () => Response, saveError: () => Response): Promise<Outcome> {
  const original = { fetch: globalThis.fetch, log: console.log, env: Deno.env.get };
  const g = globalThis as unknown as { EdgeRuntime?: unknown };
  const out: Outcome = { status: 0, body: null, errorArgs: [], runCalls: 0, logs: [] };
  const tasks: Promise<unknown>[] = [];
  const responded = Promise.withResolvers<void>();

  Deno.env.get = (k: string) => ENV[k];
  console.log = (...a: unknown[]) => void out.logs.push(a.join(' '));
  g.EdgeRuntime = { waitUntil: (p: Promise<unknown>) => void tasks.push(p) };
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith('https://db.test/auth/v1/user')) return json({ id: USER_ID, aud: 'authenticated' });
    if (url.endsWith('/rpc/consume_purchase_link_quota')) return json({ allowed: true });
    if (url.endsWith('/rpc/record_purchase_link_run')) {
      out.runCalls++;
      await responded.promise;
      return saveRun();
    }
    if (url.endsWith('/rpc/record_purchase_link_run_error')) {
      out.errorArgs.push(JSON.parse(String(init?.body)));
      await new Promise((r) => setTimeout(r, 20)); // 백그라운드 작업이 끝까지 기다리는지 보려고 늦춘다
      return saveError();
    }
    if (url.startsWith('https://api.anthropic.com/')) return json({ content: [], stop_reason: 'end_turn', usage: {} });
    if (url.startsWith('https://webrisk.googleapis.com/')) return json({});
    if (url.startsWith('https://www.coupang.com/')) return new Response('ok');
    throw new Error(`예상하지 못한 접속: ${url}`);
  };
  try {
    const res = await (await loadHandler())(
      new Request('https://fn.test/find-purchase-links', {
        method: 'POST',
        headers: { Authorization: 'Bearer test' },
        body: JSON.stringify({ productName: '산양유 비누', brand: '샤워메이트', mall: 'coupang' }),
      }),
    );
    out.status = res.status;
    out.body = await res.json();
    responded.resolve();
    eq(tasks.length, 1, '백그라운드 작업은 하나');
    await Promise.all(tasks); // 던지면 시험 실패
    return out;
  } finally {
    responded.resolve();
    globalThis.fetch = original.fetch;
    console.log = original.log;
    Deno.env.get = original.env;
    delete g.EdgeRuntime;
  }
}

const recordLogs = (o: Outcome) => o.logs.filter((l) => l.includes('record_error'));

function assertLinkReturned(o: Outcome): void {
  eq(o.status, 200);
  const link = (o.body as { link: { domain: string; kind: string } | null }).link;
  eq([link?.domain, link?.kind], ['www.coupang.com', 'search'], '사용자는 링크를 그대로 받는다');
}

Deno.test('저장 성공: 이유를 남기지 않는다', async () => {
  const o = await request(saved, saved);
  assertLinkReturned(o);
  eq(o.runCalls, 1);
  eq(o.errorArgs, []);
  eq(recordLogs(o), []);
});

Deno.test('저장 실패 → 이유 저장 성공: 오류 코드·요청 시각만 한 번 보낸다', async () => {
  const before = Date.now();
  const o = await request(checkViolation, saved);
  assertLinkReturned(o);
  eq(o.runCalls, 1, '실행 기록은 다시 시도하지 않는다');
  eq(o.errorArgs.length, 1);
  const args = o.errorArgs[0];
  eq(Object.keys(args).sort(), ['p_created_at', 'p_error_code', 'p_user_id']);
  eq(args.p_error_code, '23514');
  eq(args.p_user_id, USER_ID, '개발자 판정용(DB 함수가 저장하지 않음)');
  const at = Date.parse(String(args.p_created_at));
  if (!(at >= before && at <= Date.now())) throw new Error(`요청 시각이 아님: ${args.p_created_at}`);
  eq(recordLogs(o), ['purchase_run_record_error: 23514'], '메시지 원문은 로그에도 없다');
});

Deno.test('둘 다 실패: 로그만 남기고 다시 시도하지 않는다', async () => {
  const timeout = reject(new DOMException('Signal timed out.', 'TimeoutError'));
  const o = await request(timeout, () => json({ code: 'PGRST202', message: 'no function' }, 404));
  assertLinkReturned(o);
  eq(o.runCalls, 1);
  eq(o.errorArgs.map((a) => a.p_error_code), ['timeout']);
  eq(recordLogs(o), ['purchase_run_record_error: timeout', 'purchase_run_error_record_error: PGRST202']);

  const network = reject(new TypeError('error sending request for https://db.test'));
  const p = await request(network, network);
  assertLinkReturned(p);
  eq([p.runCalls, p.errorArgs.length], [1, 1]);
  eq(recordLogs(p), ['purchase_run_record_error: network', 'purchase_run_error_record_error: network']);
});

Deno.test('runErrorCode: 종류만 뽑고 내용은 버린다', () => {
  eq(runErrorCode({ code: 'PGRST202', message: 'x' }, 404), 'PGRST202');
  eq(runErrorCode({ message: '<html>502 example.com</html>' }, 502), 'http_502', '코드 없는 HTTP 오류');
  eq(runErrorCode({ code: '', message: 'AbortError: The signal has been aborted' }, 0), 'timeout');
  eq(runErrorCode(new DOMException('x', 'TimeoutError')), 'timeout');
  eq(runErrorCode(new RangeError('Invalid time value')), 'RangeError', '저장 전 예외');
  eq(runErrorCode({ code: 'example.com', message: 'example.com: 실패' }), 'unknown', '형식 밖 값은 버린다');
  eq(runErrorCode({ code: 'a'.repeat(41) }), 'unknown');
  eq(runErrorCode(null), 'unknown');
});
