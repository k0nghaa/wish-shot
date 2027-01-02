// 위시 링크의 종류 판정과 기기 기록(계측 source_link_opened 용). import 없음 — Deno 시험이 그대로 불러온다.
// 기기 저장소·계측에 연결하는 곳은 sourceLink.ts.

const FOUND_KINDS = ['official', 'site', 'search'] as const;
const KINDS = [...FOUND_KINDS, 'manual'] as const;

/** 기기에 남기는 종류. official·site·search = 구매처 찾기가 찾은 링크, manual = 사용자가 직접 넣었거나 고친 링크. */
export type SourceLinkKind = (typeof KINDS)[number];

/** 링크를 열 때 보내는 종류. unknown = 이 기기에 지금 링크의 기록이 없음. */
export type SourceLinkOpenKind = SourceLinkKind | 'unknown';

/** 링크를 저장할 때 기록을 어떻게 바꿀지. */
export type LinkKindChange = { action: 'set'; kind: SourceLinkKind } | { action: 'keep' } | { action: 'remove' };

/**
 * 저장할 링크의 기록을 정한다.
 * - found: 이 폼에서 링크 칸에 채워 준 찾은 링크. 그대로 저장하면 그 종류를 쓴다.
 * - previousUrl: 저장 전 위시의 링크. 바꾸지 않았으면 기록도 그대로 둔다(기록이 없던 위시를 manual 로 만들지 않는다).
 */
export function decideLinkKind(input: {
  url: string | null;
  found?: { url: string; kind: string } | null;
  previousUrl?: string | null;
}): LinkKindChange {
  const url = input.url?.trim();
  if (!url) return { action: 'remove' };
  if (input.found && input.found.url.trim() === url) {
    const kind = FOUND_KINDS.find((k) => k === input.found?.kind);
    return kind ? { action: 'set', kind } : { action: 'remove' }; // 모르는 종류는 unknown 이 되게
  }
  if (input.previousUrl?.trim() === url) return { action: 'keep' };
  return { action: 'set', kind: 'manual' };
}

/** 저장값을 읽어 지금 링크의 종류를 정한다. 기록 없음·깨진 값·다른 URL 은 unknown. */
export function resolveLinkKind(raw: string | null, currentUrl: string): SourceLinkOpenKind {
  if (!raw) return 'unknown';
  try {
    const record = JSON.parse(raw) as { kind?: unknown; url?: unknown } | null;
    if (record?.url !== currentUrl) return 'unknown';
    return KINDS.find((k) => k === record.kind) ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** 위시마다 키를 따로 쓴다 — 여러 위시를 동시에 기록해도 서로 덮어쓰지 않는다. 로그아웃 정리(keysToRemove)도 이 앞부분으로 찾는다. */
export const LINK_KIND_KEY_PREFIX = 'wishshot.linkKind.';

const keyOf = (itemId: string) => `${LINK_KIND_KEY_PREFIX}${itemId}`;

export interface LinkKindStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  multiRemove(keys: string[]): Promise<void>;
}

export type LinkKindWriter = (itemId: string, url: string | null, change: LinkKindChange) => void;

export interface LinkKindStore {
  /**
   * 서버에 저장하기 전에 부르고, 성공하면 돌려받은 함수로 기록한다. 그사이 로그아웃·계정 삭제(invalidate)가 있었으면
   * 기록하지 않는다(지운 뒤에 다시 생기지 않게).
   */
  begin(): LinkKindWriter;
  remove(itemIds: string[]): void;
  /** 기다리는 기록을 모두 무효로 한다. 기기 정리가 저장 키를 지우기 직전에 부른다. */
  invalidate(): void;
  /** throw 하지 않는다. 읽지 못하면 unknown. */
  kindOf(itemId: string, url: string): Promise<SourceLinkOpenKind>;
}

/** 쓰기는 기다리지 않고 실패를 삼킨다 — 저장·삭제·로그아웃을 막거나 늦추지 않는다(기록이 없으면 unknown 이 될 뿐). */
export function createLinkKindStore(storage: LinkKindStorage, onError?: (error: unknown) => void): LinkKindStore {
  let epoch = 0;

  function run(write: () => Promise<void>): void {
    try {
      write().catch((e) => onError?.(e));
    } catch (e) {
      onError?.(e);
    }
  }

  function remove(itemIds: string[]): void {
    if (itemIds.length > 0) run(() => storage.multiRemove(itemIds.map(keyOf)));
  }

  return {
    begin() {
      const startedAt = epoch;
      return (itemId, url, change) => {
        if (startedAt !== epoch || change.action === 'keep') return;
        if (change.action === 'remove' || !url) remove([itemId]);
        else run(() => storage.setItem(keyOf(itemId), JSON.stringify({ kind: change.kind, url })));
      };
    },
    remove,
    invalidate() {
      epoch += 1;
    },
    async kindOf(itemId, url) {
      try {
        return resolveLinkKind(await storage.getItem(keyOf(itemId)), url);
      } catch (e) {
        onError?.(e);
        return 'unknown';
      }
    },
  };
}

/**
 * 링크를 열고, 성공하면 종류를 한 번 보낸다. 여는 데 실패하면 throw 하고 보내지 않는다.
 * 종류 읽기는 여는 것과 나란히 시작한다 — 읽기가 느려도 링크는 바로 열리고, 읽기·계측 실패는 여는 결과에 영향이 없다.
 */
export async function openAndCapture(deps: {
  open: () => Promise<unknown>;
  readKind: () => Promise<SourceLinkOpenKind>;
  capture: (kind: SourceLinkOpenKind) => void;
}): Promise<void> {
  const kind = deps.readKind().catch((): SourceLinkOpenKind => 'unknown');
  await deps.open();
  void kind.then(deps.capture).catch(() => undefined);
}
