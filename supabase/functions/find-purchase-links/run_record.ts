// 실행 기록 저장(0010) + 저장에 실패했을 때 이유 저장(0011). 응답을 보낸 뒤의 백그라운드 작업에서 부른다.
//   - 실행 기록 저장에 실패하면 오류 코드·요청 시각만 한 번 저장한다(개발자 호출 여부는 DB 함수가 판정).
//   - 그것도 실패하면 함수 로그에만 남긴다. 어느 쪽도 재시도하지 않고, 던지지 않는다.
//   - 오류 메시지 원문은 저장도 로그도 하지 않는다(저장하려던 도메인 등이 섞일 수 있음).

import { type RunInput, buildRunRecord } from './logic.ts';

export type RpcResult = { error: unknown; status?: number };
// DB 함수 호출(시간 제한은 부르는 쪽이 건다). 시험에서는 가짜로 바꾼다.
export type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;

// DB check(0011)와 같은 형식. 벗어나는 값은 내용이 섞였을 수 있어 버린다.
const CODE_FORMAT = /^[A-Za-z0-9_]{1,40}$/;

// 저장 실패의 종류: Postgres·PostgREST 코드(23514, PGRST202 …) → http_상태 → timeout·network → 예외 이름 → unknown.
// supabase-js 는 연결 실패·시간 초과를 code 없이 status 0, message "<예외 이름>: …"으로 돌려준다.
// message 는 그 예외 이름을 아는 이름과 비교하는 데만 쓴다.
export function runErrorCode(error: unknown, status = 0): string {
  const e = (error && typeof error === 'object' ? error : {}) as { code?: unknown; name?: unknown; message?: unknown };
  if (typeof e.code === 'string' && CODE_FORMAT.test(e.code)) return e.code;
  if (status >= 400) return `http_${status}`;
  const message = typeof e.message === 'string' ? e.message : '';
  if (e.name === 'TimeoutError' || e.name === 'AbortError' || /^(TimeoutError|AbortError):/.test(message)) return 'timeout';
  if (/^TypeError:/.test(message)) return 'network'; // fetch 의 연결 실패
  return typeof e.name === 'string' && CODE_FORMAT.test(e.name) ? e.name : 'unknown';
}

// DB 함수 1회 호출. 성공이면 null, 실패면 오류 코드.
async function callOnce(call: () => PromiseLike<RpcResult>): Promise<string | null> {
  try {
    const { error, status } = await call();
    return error ? runErrorCode(error, status) : null;
  } catch (e) {
    return runErrorCode(e);
  }
}

export async function saveRun(rpc: Rpc | null, userId: string, run: RunInput): Promise<void> {
  if (!rpc) {
    console.log('purchase_run_record_error: no_service_key');
    return;
  }
  const code = await callOnce(() => rpc('record_purchase_link_run', { p_user_id: userId, p_run: buildRunRecord(run) }));
  if (code === null) return;
  console.log(`purchase_run_record_error: ${code}`);

  const second = await callOnce(() =>
    rpc('record_purchase_link_run_error', {
      p_user_id: userId,
      p_created_at: run.startedAt.toISOString(),
      p_error_code: code,
    })
  );
  if (second !== null) console.log(`purchase_run_error_record_error: ${second}`);
}
