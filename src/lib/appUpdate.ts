import * as Updates from 'expo-updates';

import { colorsDark } from '@/constants/theme';

// 새 업데이트가 있는지 확인하는 데 기다리는 최대 시간. 넘기면 지금 화면으로 진행한다.
const CHECK_TIMEOUT_MS = 3000;
// 새 업데이트를 찾은 뒤 내려받기를 기다리는 최대 시간. 넘기면 지금 화면으로 진행한다. 네트워크가 멈췄을 때
// 앱이 멈춘 것처럼 보이지 않게 한다.
const DOWNLOAD_TIMEOUT_MS = 15000;

/** 업데이트를 쓸 수 있는 빌드인지. 개발용 앱·Expo Go(업데이트 꺼짐)와 __DEV__ 에서는 false. */
export function isUpdateEnabled(): boolean {
  return !__DEV__ && Updates.isEnabled;
}

function wait(ms: number): { promise: Promise<'timeout'>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

type UpdateJob = {
  /** 새 업데이트가 있다고 확인되면 true, 없거나 실패하면 false 로 끝난다. */
  found: Promise<boolean>;
  /** 새 업데이트를 다 받았으면 true. */
  downloaded: Promise<boolean>;
};

// 진행 중인 확인·내려받기(앱 전체에 1개). 기다리는 시간을 넘겨도 멈추지 않고 끝까지 이어 가서, 받은 업데이트는
// 다음 콜드스타트(또는 다음 웜스타트의 확인)에 적용된다. 자동 확인(app.json checkAutomatically)을 꺼 두었으므로
// 뒤에서 받아 주는 것은 이 작업뿐이다. 진행 중이면 새로 시작하지 않고 같은 작업을 기다린다.
let inFlight: UpdateJob | null = null;

function startUpdateJob(): UpdateJob {
  if (inFlight) return inFlight;
  let resolveFound: (value: boolean) => void = () => undefined;
  const found = new Promise<boolean>((resolve) => {
    resolveFound = resolve;
  });
  const downloaded = (async () => {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return false;
    resolveFound(true);
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew;
  })()
    .catch(() => false)
    .finally(() => {
      resolveFound(false);
      inFlight = null;
    });
  inFlight = { found, downloaded };
  return inFlight;
}

/**
 * 새 업데이트를 확인하고, 있으면 내려받는다. 정한 시간 안에 새 업데이트를 다 받았으면 true.
 * onFound 는 시간 안에 새 업데이트가 있다고 확인한 순간 부른다(내려받는 동안 화면을 가릴 때). 시간을 넘기면 false 를
 * 돌려주지만 확인·내려받기는 뒤에서 이어진다. 실패는 false — 업데이트가 앱을 막지 않는다.
 */
export async function downloadNewUpdate(onFound?: () => void): Promise<boolean> {
  if (!isUpdateEnabled()) return false;
  const job = startUpdateJob();

  const checkWait = wait(CHECK_TIMEOUT_MS);
  const found = await Promise.race([job.found, checkWait.promise]);
  checkWait.cancel();
  if (found !== true) return false;
  onFound?.();

  const downloadWait = wait(DOWNLOAD_TIMEOUT_MS);
  const downloaded = await Promise.race([job.downloaded, downloadWait.promise]);
  downloadWait.cancel();
  return downloaded === true;
}

/**
 * 다시 시작하는 동안 expo-updates 가 띄우는 화면. 스플래시(검정 배경)와 '업데이트 중' 화면(UpdatingOverlay)과 같은
 * 검정 배경 + 가운데 로딩 표시로 맞춰, 내려받기 → 다시 시작 → 스플래시가 흰 화면 없이 이어지게 한다.
 */
export const RELOAD_SCREEN = {
  backgroundColor: colorsDark.bg,
  spinnerColor: colorsDark.textSub,
} as const;

/** 받아 둔 업데이트로 앱을 다시 시작한다. 보던 화면은 초기화된다. */
export async function reloadApp(): Promise<void> {
  await Updates.reloadAsync({
    reloadScreenOptions: {
      backgroundColor: RELOAD_SCREEN.backgroundColor,
      spinner: { enabled: true, color: RELOAD_SCREEN.spinnerColor, size: 'medium' },
    },
  }).catch(() => undefined);
}

/** 다시 시작하지 않고 새 업데이트를 뒤에서 받아 두기만 한다(다음 콜드스타트에 적용). 공유 시트로 켜졌을 때 쓴다. */
export function prefetchUpdate(): void {
  if (isUpdateEnabled()) startUpdateJob();
}

/**
 * 앱을 켤 때(스플래시 유지 중) 새 업데이트가 있으면 내려받아 바로 적용한다 — 새로 설치한 사람도 첫 실행부터 새 화면을 본다.
 * 확인은 최대 3초, 새 업데이트를 찾으면 내려받기를 최대 15초 기다린다.
 */
export async function applyUpdateOnLaunch(): Promise<void> {
  if (await downloadNewUpdate()) await reloadApp();
}
