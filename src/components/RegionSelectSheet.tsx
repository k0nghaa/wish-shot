import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { colors, spacing, type } from '@/constants/theme';
import { toFileUri } from '@/lib/imageBytes';
import type { ParseImage } from '@/lib/queries';
import { cropRegionForAnalysis, findSubjectCandidates, type NormRect } from '@/lib/region';

// 모서리 핸들 터치 크기(px)와 크롭 박스 최소 크기(표시 px).
const HANDLE = 30;
const MIN_BOX = 56;
// 후보 탭 판정 최소 크기(표시 pt) — 작은 후보도 손가락으로 누를 수 있게 중심 기준으로 넓혀 판정한다.
const MIN_TAP = 44;
// 탭으로 인정하는 손가락 이동 한계(pt). 넘으면 박스 이동(Pan)으로 넘어간다.
const TAP_MAX_DIST = 10;
// 후보 강조 모양·움직임.
const CAND_RADIUS = 10;
const MOVE_MS = 220; // 후보 탭 → 박스 이동
const APPEAR_MS = 250; // 강조 나타남
const SWEEP_DELAY_MS = 150;
const SWEEP_MS = 900; // 빛이 한 번 훑고 지나감(그 뒤엔 정지)
const HINT_MS = 3500; // 사용법 안내가 떠 있는 시간(그 뒤 사라짐)

const NO_RECTS: NormRect[] = [];

function clampW(v: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(v, min), max);
}

type NatSize = { w: number; h: number };
type Found = { uri: string; rects: NormRect[] };

/**
 * 탭한 점(표시 px)에 놓인 후보 중 가장 작은 것(가장 구체적인 물건)의 번호. 없으면 -1.
 * 후보마다 판정 영역을 MIN_TAP 이상으로 넓힌다(중심 기준).
 */
function pickCandidate(rects: NormRect[], px: number, py: number, dw: number, dh: number): number {
  let best = -1;
  let bestArea = Infinity;
  rects.forEach((r, i) => {
    const w = r.w * dw;
    const h = r.h * dh;
    const cx = r.x * dw + w / 2;
    const cy = r.y * dh + h / 2;
    const hitW = Math.max(w, MIN_TAP);
    const hitH = Math.max(h, MIN_TAP);
    if (Math.abs(px - cx) <= hitW / 2 && Math.abs(py - cy) <= hitH / 2 && w * h < bestArea) {
      best = i;
      bestArea = w * h;
    }
  });
  return best;
}

/** 후보를 조절 박스(비율)로: 최소 박스 크기를 보장하고(중심 기준으로 넓힘) 이미지 안으로 맞춘다. */
function boxForCandidate(r: NormRect, dw: number, dh: number): { x: number; y: number; w: number; h: number } {
  const w = Math.min(1, Math.max(r.w, MIN_BOX / dw));
  const h = Math.min(1, Math.max(r.h, MIN_BOX / dh));
  const x = clampW(r.x + r.w / 2 - w / 2, 0, 1 - w);
  const y = clampW(r.y + r.h / 2 - h / 2, 0, 1 - h);
  return { x, y, w, h };
}

/**
 * 제품 영역 지정 시트(Phase 6). OCR 텍스트가 부족하면 자동으로, 또는 "제품 영역으로 분석" 버튼으로 언제든 열린다.
 * 원본 이미지를 비율대로 보여주고, 중앙 사각 박스 + 4모서리 핸들로 영역을 고른다.
 * "분석" 시 선택 영역만 크롭·리사이즈·JPEG 로 만들어 onSubmit 으로 넘긴다(통이미지 전송 아님).
 *
 * 박스는 이미지 표시 영역 대비 "비율"(0~1)로 다룬다 — 초기화 effect 가 필요 없어(상수 기본값)
 * shared value 뮤테이션이 제스처·탭에서만 일어난다. 크롭 좌표는 비율 × 원본 픽셀로 바로 환산.
 *
 * 제품 후보: 시트가 열리면 기기 안에서 후보 영역을 찾아(@/lib/region) 강조한다. 박스 조작을 막지 않고
 * 결과가 오면 나타난다. 후보를 탭하면 박스가 그 영역으로 옮겨진다. 후보가 없거나 후보 함수가 없는
 * 빌드면 강조 없이 기본 박스 그대로다. 후보 좌표는 서버로 보내지 않는다.
 */
export function RegionSelectSheet({
  visible,
  imageUri,
  busy,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  imageUri: string | null;
  busy: boolean; // 상위(imageParsing) 진행 중 — 버튼 비활성
  onSubmit: (image: ParseImage) => void;
  onCancel: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [container, setContainer] = useState<{ w: number; h: number } | null>(null);
  const [nat, setNat] = useState<NatSize | null>(null);
  const [cropping, setCropping] = useState(false);
  // 후보 찾기 결과(어느 사진의 결과인지 함께). 사진이 바뀌면 옛 결과는 쓰지 않는다.
  const [found, setFound] = useState<Found | null>(null);
  // VoiceOver 로 고른 후보 번호(접근성 값 표시용). 화면 표시는 shared value(selected)를 쓴다.
  const [a11yIndex, setA11yIndex] = useState(-1);

  // 표시 이미지의 화면 내 사각형(contain fit).
  const disp = useMemo(() => {
    if (!container || !nat) return null;
    const scale = Math.min(container.w / nat.w, container.h / nat.h);
    const w = nat.w * scale;
    const h = nat.h * scale;
    return { w, h, offsetX: (container.w - w) / 2, offsetY: (container.h - h) / 2 };
  }, [container, nat]);

  // 크롭 박스 = 이미지 표시 영역 대비 비율(0~1). 기본 중앙 70%.
  const fx = useSharedValue(0.15);
  const fy = useSharedValue(0.15);
  const fw = useSharedValue(0.7);
  const fh = useSharedValue(0.7);
  // 제스처 시작값 캡처용.
  const sfx = useSharedValue(0);
  const sfy = useSharedValue(0);
  const sfw = useSharedValue(0);
  const sfh = useSharedValue(0);
  // 드래그 시작 때 이미 쌓인 이동량(pt). 평소엔 0 — 후보로 옮겨 가는 도중에 잡았을 때만 쓴다(아래 제스처 참고).
  const otx = useSharedValue(0);
  const oty = useSharedValue(0);
  // 후보 탭으로 박스가 옮겨 가는 중인지, 그리고 이번에 손을 댄 순간 옮겨 가는 중이었는지.
  // (손을 댄 뒤 드래그로 넘어가기 전에 이동이 끝나도, 시작값을 다시 잡아야 박스가 중간 위치로 튀지 않는다.)
  const moving = useSharedValue(false);
  const grabbedMidMove = useSharedValue(false);
  // 박스가 놓인 후보 번호(-1 = 없음). 박스를 직접 움직이면 -1 로 돌아가 그 후보 강조가 다시 보인다.
  const selected = useSharedValue(-1);
  // 후보 강조 나타남(0~1), 빛이 훑는 진행(0~1), 사용법 안내 불투명도.
  const appear = useSharedValue(0);
  const sweep = useSharedValue(0);
  const hintOpacity = useSharedValue(0);
  // 후보 찾기를 마지막으로 요청한 사진. 사진마다 한 번만 부르고, 더 새 사진을 요청했으면 옛 결과는 버린다.
  const requestedUri = useRef<string | null>(null);

  // 원본 크기 조회(파일 uri). 이미지가 바뀌면 다시. (shared value 는 건드리지 않는다.)
  useEffect(() => {
    if (!imageUri) return;
    // 이미지가 바뀌면 이전 크기를 리셋해 로딩 상태로(새 크기 로드 전까지 stale disp 방지).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNat(null);
    let alive = true;
    Image.getSize(
      toFileUri(imageUri),
      (w, h) => {
        if (alive) setNat({ w, h });
      },
      () => {
        if (alive) Alert.alert('오류', '이미지를 불러오지 못했습니다.');
      },
    );
    return () => {
      alive = false;
    };
  }, [imageUri]);

  // 후보 찾기: 시트가 열려 있을 때만(OCR 과 같은 네이티브 직렬 큐라 미리 돌리면 OCR 을 늦춘다).
  // 사진마다 한 번 — 시트를 닫았다 다시 열어도 다시 부르지 않고, 닫은 뒤 도착한 결과도 쓴다.
  // 실패·함수 없음은 후보 없음(빈 배열)으로 온다.
  useEffect(() => {
    if (!visible || !imageUri || requestedUri.current === imageUri) return;
    requestedUri.current = imageUri;
    void findSubjectCandidates(imageUri).then((result) => {
      if (requestedUri.current !== imageUri) return; // 그사이 다른 사진을 요청함
      // 큰 것부터 그린다 — 작은 후보가 위에 놓여 보이게. (탭 판정은 가장 작은 후보가 이긴다)
      const rects = result.rects
        .filter((r) => r.w > 0 && r.h > 0)
        .sort((a, b) => b.w * b.h - a.w * a.h);
      selected.set(-1);
      setA11yIndex(-1);
      setFound({ uri: imageUri, rects });
    });
  }, [visible, imageUri, selected]);

  const rects = found && found.uri === imageUri ? found.rects : NO_RECTS;

  // 강조 등장: 시트가 열릴 때마다(결과가 있으면) 나타나고 빛이 한 번 훑는다. 사용법 안내는 잠시 떴다 사라진다.
  // 모션 줄이기면 강조는 바로 표시·빛 없음, 안내는 페이드 없이 나타났다 사라진다. 닫히면 다음 열림을 위해 0 으로.
  useEffect(() => {
    if (!visible || rects.length === 0) return;
    // 안내는 보였다가 잠시 뒤 사라져야 하므로 Reanimated 의 동작 줄이기 처리(순서 건너뛰기·대기 생략)를 끈다.
    // 동작 줄이기면 페이드 시간이 0 이라 움직임은 없다.
    const fade = reduceMotion ? 0 : APPEAR_MS;
    const keep = ReduceMotion.Never;
    hintOpacity.set(
      withSequence(
        keep,
        withTiming(1, { duration: fade, reduceMotion: keep }),
        withDelay(HINT_MS, withTiming(0, { duration: fade, reduceMotion: keep }), keep),
      ),
    );
    if (reduceMotion) {
      appear.set(1);
    } else {
      appear.set(withTiming(1, { duration: APPEAR_MS }));
      sweep.set(0);
      sweep.set(withDelay(SWEEP_DELAY_MS, withTiming(1, { duration: SWEEP_MS })));
    }
    return () => {
      appear.set(0);
      hintOpacity.set(0);
    };
  }, [visible, rects, reduceMotion, appear, sweep, hintOpacity]);

  const dw = disp?.w ?? 0;
  const dh = disp?.h ?? 0;

  // 제스처 시작값은 손을 댈 때(onBegin) 잡는다 — 기존과 같다. 드래그로 넘어갈 때(onStart):
  // - 박스를 직접 움직이므로 고른 후보를 푼다(-1).
  // - 손을 댈 때나 지금 후보로 옮겨 가는 중이었으면 애니메이션을 멈추고 지금 위치·지금까지의 이동량을 다시 잡아 거기서 이어 간다.
  //   멈춤을 onBegin 이 아니라 여기서 하는 이유: 누르기만 하고 떼거나(탭) 오래 눌러도 이동이 중간에 서지 않게.
  //   옮겨 가는 중이 아니면 이동량 보정(otx·oty)은 0 이라 계산이 기존과 같다.
  const bodyPan = useMemo(() => {
    const minFW = dw > 0 ? MIN_BOX / dw : 0;
    const minFH = dh > 0 ? MIN_BOX / dh : 0;
    return Gesture.Pan()
      .onBegin(() => {
        'worklet';
        sfx.value = fx.value;
        sfy.value = fy.value;
        otx.value = 0;
        oty.value = 0;
        grabbedMidMove.value = moving.value;
      })
      .onStart((e) => {
        'worklet';
        if (moving.value || grabbedMidMove.value) {
          cancelAnimation(fx);
          cancelAnimation(fy);
          cancelAnimation(fw);
          cancelAnimation(fh);
          moving.value = false;
          sfx.value = fx.value;
          sfy.value = fy.value;
          otx.value = e.translationX;
          oty.value = e.translationY;
        }
        selected.set(-1);
        scheduleOnRN(setA11yIndex, -1);
      })
      .onUpdate((e) => {
        'worklet';
        fx.value = clampW(sfx.value + (e.translationX - otx.value) / dw, 0, 1 - fw.value);
        fy.value = clampW(sfy.value + (e.translationY - oty.value) / dh, 0, 1 - fh.value);
      })
      .enabled(dw > 0 && dh > 0 && minFW < 1 && minFH < 1);
    // shared value 는 안정적 ref — deps 제외(mutate 충돌 방지). 표시 크기 변할 때만 재생성.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dw, dh]);

  // 모서리 핸들: 각 모서리가 두 변을 조절. 최소 크기(비율)·이미지 경계로 클램프. 시작값 처리는 bodyPan 과 같다.
  const corner = useMemo(() => {
    const minFW = dw > 0 ? MIN_BOX / dw : 0.1;
    const minFH = dh > 0 ? MIN_BOX / dh : 0.1;
    const captureNow = () => {
      'worklet';
      sfx.value = fx.value;
      sfy.value = fy.value;
      sfw.value = fw.value;
      sfh.value = fh.value;
    };
    const capture = (g: ReturnType<typeof Gesture.Pan>) =>
      g
        .onBegin(() => {
          'worklet';
          captureNow();
          otx.value = 0;
          oty.value = 0;
          grabbedMidMove.value = moving.value;
        })
        .onStart((e) => {
          'worklet';
          if (moving.value || grabbedMidMove.value) {
            cancelAnimation(fx);
            cancelAnimation(fy);
            cancelAnimation(fw);
            cancelAnimation(fh);
            moving.value = false;
            captureNow();
            otx.value = e.translationX;
            oty.value = e.translationY;
          }
          selected.set(-1);
          scheduleOnRN(setA11yIndex, -1);
        })
        .enabled(dw > 0 && dh > 0);
    const tl = capture(Gesture.Pan()).onUpdate((e) => {
      'worklet';
      const tx = e.translationX - otx.value;
      const ty = e.translationY - oty.value;
      const nx = clampW(sfx.value + tx / dw, 0, sfx.value + sfw.value - minFW);
      const ny = clampW(sfy.value + ty / dh, 0, sfy.value + sfh.value - minFH);
      fx.value = nx;
      fy.value = ny;
      fw.value = sfw.value + (sfx.value - nx);
      fh.value = sfh.value + (sfy.value - ny);
    });
    const tr = capture(Gesture.Pan()).onUpdate((e) => {
      'worklet';
      const tx = e.translationX - otx.value;
      const ty = e.translationY - oty.value;
      const ny = clampW(sfy.value + ty / dh, 0, sfy.value + sfh.value - minFH);
      fy.value = ny;
      fh.value = sfh.value + (sfy.value - ny);
      fw.value = clampW(sfw.value + tx / dw, minFW, 1 - sfx.value);
    });
    const bl = capture(Gesture.Pan()).onUpdate((e) => {
      'worklet';
      const tx = e.translationX - otx.value;
      const ty = e.translationY - oty.value;
      const nx = clampW(sfx.value + tx / dw, 0, sfx.value + sfw.value - minFW);
      fx.value = nx;
      fw.value = sfw.value + (sfx.value - nx);
      fh.value = clampW(sfh.value + ty / dh, minFH, 1 - sfy.value);
    });
    const br = capture(Gesture.Pan()).onUpdate((e) => {
      'worklet';
      const tx = e.translationX - otx.value;
      const ty = e.translationY - oty.value;
      fw.value = clampW(sfw.value + tx / dw, minFW, 1 - sfx.value);
      fh.value = clampW(sfh.value + ty / dh, minFH, 1 - sfy.value);
    });
    return { tl, tr, bl, br };
    // shared value 는 안정적 ref — deps 제외(mutate 충돌 방지). 표시 크기 변할 때만 재생성.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dw, dh]);

  /** 박스를 후보 영역으로 옮긴다(모션 줄이기면 즉시). */
  function selectCandidate(i: number) {
    const r = rects[i];
    if (!r || dw <= 0 || dh <= 0) return;
    const b = boxForCandidate(r, dw, dh);
    selected.set(i);
    setA11yIndex(i);
    if (reduceMotion) {
      fx.set(b.x);
      fy.set(b.y);
      fw.set(b.w);
      fh.set(b.h);
      moving.set(false);
      return;
    }
    moving.set(true);
    fx.set(withTiming(b.x, { duration: MOVE_MS }));
    fy.set(withTiming(b.y, { duration: MOVE_MS }));
    fw.set(withTiming(b.w, { duration: MOVE_MS }));
    fh.set(
      withTiming(b.h, { duration: MOVE_MS }, (finished) => {
        'worklet';
        // 다른 후보 탭·드래그로 중간에 끊기면 finished=false — 그쪽이 moving 을 다시 정한다.
        if (finished) moving.set(false);
      }),
    );
  }

  /** 이미지 위 탭(표시 px). 박스 안이든 밖이든 그 점의 후보를 고른다. 모서리 핸들 위의 탭은 무시한다. */
  function handleTap(px: number, py: number) {
    if (rects.length === 0 || dw <= 0 || dh <= 0) return;
    const left = fx.get() * dw;
    const top = fy.get() * dh;
    const right = (fx.get() + fw.get()) * dw;
    const bottom = (fy.get() + fh.get()) * dh;
    const reach = HANDLE / 2 + 4; // 핸들(정사각 판정) + 여유
    const corners: [number, number][] = [
      [left, top],
      [right, top],
      [left, bottom],
      [right, bottom],
    ];
    if (corners.some(([cx, cy]) => Math.abs(px - cx) <= reach && Math.abs(py - cy) <= reach)) return;
    const i = pickCandidate(rects, px, py, dw, dh);
    if (i >= 0) selectCandidate(i);
  }

  const tap = Gesture.Tap()
    .maxDistance(TAP_MAX_DIST)
    .runOnJS(true)
    .onEnd((e, success) => {
      if (success) handleTap(e.x, e.y);
    });

  // VoiceOver: 이미지 영역을 '조절' 요소로 — 위아래로 쓸어 후보를 차례로 고른다.
  function handleA11yAction(e: AccessibilityActionEvent) {
    if (rects.length === 0) return;
    const n = rects.length;
    const cur = selected.get();
    if (e.nativeEvent.actionName === 'increment') selectCandidate(cur < 0 ? 0 : (cur + 1) % n);
    else if (e.nativeEvent.actionName === 'decrement') selectCandidate(cur < 0 ? n - 1 : (cur - 1 + n) % n);
  }

  const hintStyle = useAnimatedStyle(() => ({ opacity: hintOpacity.get() }));
  const boxStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateX: fx.value * dw }, { translateY: fy.value * dh }],
      width: fw.value * dw,
      height: fh.value * dh,
    }),
    [dw, dh],
  );
  const tlStyle = useAnimatedStyle(() => ({ transform: [{ translateX: fx.value * dw - HANDLE / 2 }, { translateY: fy.value * dh - HANDLE / 2 }] }), [dw, dh]);
  const trStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (fx.value + fw.value) * dw - HANDLE / 2 }, { translateY: fy.value * dh - HANDLE / 2 }] }), [dw, dh]);
  const blStyle = useAnimatedStyle(() => ({ transform: [{ translateX: fx.value * dw - HANDLE / 2 }, { translateY: (fy.value + fh.value) * dh - HANDLE / 2 }] }), [dw, dh]);
  const brStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (fx.value + fw.value) * dw - HANDLE / 2 }, { translateY: (fy.value + fh.value) * dh - HANDLE / 2 }] }), [dw, dh]);

  // 선택 영역 "밖"만 어둡게(영역 안은 원본 색 그대로). 상/하/좌/우 4개 사각형으로 박스만 비운다.
  const dimTop = useAnimatedStyle(() => ({ left: 0, top: 0, width: dw, height: fy.value * dh }), [dw, dh]);
  const dimBottom = useAnimatedStyle(() => {
    const b = (fy.value + fh.value) * dh;
    return { left: 0, top: b, width: dw, height: Math.max(0, dh - b) };
  }, [dw, dh]);
  const dimLeft = useAnimatedStyle(() => ({ left: 0, top: fy.value * dh, width: fx.value * dw, height: fh.value * dh }), [dw, dh]);
  const dimRight = useAnimatedStyle(() => {
    const r = (fx.value + fw.value) * dw;
    return { left: r, top: fy.value * dh, width: Math.max(0, dw - r), height: fh.value * dh };
  }, [dw, dh]);

  async function handleAnalyze() {
    if (!nat || !imageUri || cropping || busy) return;
    setCropping(true);
    try {
      // 후보를 고른 채면(박스를 직접 움직이지 않았으면) 그 후보의 박스를 쓴다 — 옮겨 가는 도중에 눌러도
      // 중간 위치가 아니라 화면에 곧 맞춰질 영역을 보낸다. 그 밖에는 지금 박스(기존과 같다).
      const s = selected.get();
      const picked = s >= 0 ? rects[s] : undefined;
      const region = picked
        ? boxForCandidate(picked, dw, dh)
        : { x: fx.get(), y: fy.get(), w: fw.get(), h: fh.get() };
      // 크롭 규격(긴 변 1024px·JPEG q0.8)은 후보 시험 화면과 같은 함수(@/lib/region)가 정한다.
      const { image } = await cropRegionForAnalysis(imageUri, region, nat);
      setCropping(false);
      onSubmit(image);
    } catch {
      setCropping(false);
      Alert.alert('오류', '이미지 처리에 실패했습니다.');
    }
  }

  const working = busy || cropping;
  const ready = !!disp;
  const hasCandidates = ready && rects.length > 0;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <SafeAreaProvider>
        <GestureHandlerRootView style={styles.flex}>
          <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
          <View style={styles.header}>
            <TouchableOpacity onPress={onCancel} hitSlop={8} accessibilityRole="button" accessibilityLabel="취소" disabled={working}>
              <Text style={[styles.cancel, working && styles.disabled]}>취소</Text>
            </TouchableOpacity>
            <Text style={styles.title}>제품 영역 지정</Text>
            <TouchableOpacity onPress={handleAnalyze} hitSlop={8} accessibilityRole="button" accessibilityLabel="분석" disabled={!ready || working}>
              {working ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text style={[styles.analyze, !ready && styles.disabled]}>분석</Text>
              )}
            </TouchableOpacity>
          </View>

          <View
            style={styles.stage}
            onLayout={(e: LayoutChangeEvent) => setContainer({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          >
            {imageUri ? (
              <Image source={{ uri: toFileUri(imageUri) }} style={StyleSheet.absoluteFill} resizeMode="contain" />
            ) : null}

            {ready ? (
              <GestureDetector gesture={tap}>
                <View
                  style={[styles.imageLayer, { left: disp!.offsetX, top: disp!.offsetY, width: disp!.w, height: disp!.h }]}
                  accessible={hasCandidates}
                  accessibilityRole={hasCandidates ? 'adjustable' : undefined}
                  accessibilityLabel={hasCandidates ? '제품 후보' : undefined}
                  accessibilityHint={hasCandidates ? '위아래로 쓸어 후보 선택' : undefined}
                  accessibilityValue={
                    hasCandidates
                      ? { text: a11yIndex >= 0 ? `${rects.length}개 중 ${a11yIndex + 1}번째` : `${rects.length}개` }
                      : undefined
                  }
                  accessibilityActions={hasCandidates ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
                  onAccessibilityAction={hasCandidates ? handleA11yAction : undefined}
                >
                  {/* 영역 밖 딤(안은 원본 색 유지) — 제스처는 통과 */}
                  <Animated.View pointerEvents="none" style={[styles.dim, dimTop]} />
                  <Animated.View pointerEvents="none" style={[styles.dim, dimBottom]} />
                  <Animated.View pointerEvents="none" style={[styles.dim, dimLeft]} />
                  <Animated.View pointerEvents="none" style={[styles.dim, dimRight]} />
                  {/* 제품 후보 강조 — 딤 위(박스 밖 후보도 또렷하게), 박스 아래. 탭 판정은 이 레이어의 Tap 이 하고 강조는 터치를 받지 않는다. */}
                  {rects.map((r, i) => (
                    <SubjectHighlight
                      key={`${i}:${r.x}:${r.y}`}
                      rect={r}
                      index={i}
                      dw={disp!.w}
                      dh={disp!.h}
                      selected={selected}
                      appear={appear}
                      sweep={sweep}
                      shine={!reduceMotion}
                    />
                  ))}
                  {/* 크롭 박스(이동) */}
                  <GestureDetector gesture={bodyPan}>
                    <Animated.View style={[styles.box, boxStyle]} />
                  </GestureDetector>
                  {/* 모서리 핸들(리사이즈) */}
                  <GestureDetector gesture={corner.tl}>
                    <Animated.View style={[styles.handle, tlStyle]} />
                  </GestureDetector>
                  <GestureDetector gesture={corner.tr}>
                    <Animated.View style={[styles.handle, trStyle]} />
                  </GestureDetector>
                  <GestureDetector gesture={corner.bl}>
                    <Animated.View style={[styles.handle, blStyle]} />
                  </GestureDetector>
                  <GestureDetector gesture={corner.br}>
                    <Animated.View style={[styles.handle, brStyle]} />
                  </GestureDetector>
                </View>
              </GestureDetector>
            ) : (
              <ActivityIndicator color={colors.primary} />
            )}

            {/* 사용법 안내 — 이미지 위에 잠시 떴다 사라진다. 레이아웃 밖(절대 배치)이라 나타나도 이미지·박스가 움직이지 않고, 터치는 통과한다.
                VoiceOver 는 이미지 영역의 접근성 힌트로 같은 내용을 듣는다. */}
            {hasCandidates ? (
              <Animated.View
                pointerEvents="none"
                style={[styles.hintWrap, hintStyle]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Text style={styles.hint}>표시된 제품을 탭하면 영역이 맞춰집니다</Text>
              </Animated.View>
            ) : null}
          </View>

          <Text style={styles.notice}>
            선택한 영역만 AI 분석에 전송됩니다.{'\n'}이 영역은 분석에만 쓰이며, 사진은 원본 그대로 저장됩니다.
          </Text>
          </SafeAreaView>
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </Modal>
  );
}

/**
 * 후보 하나의 강조: 흰빛 그라데이션 + 흰 테두리(사진이 밝아도 보이게 바깥에 어두운 가는 선).
 * 나타날 때 빛이 한 번 훑고 지나간다(shine=false 면 생략 — 모션 줄이기). 박스가 놓인 후보는 숨긴다.
 */
function SubjectHighlight({
  rect,
  index,
  dw,
  dh,
  selected,
  appear,
  sweep,
  shine,
}: {
  rect: NormRect;
  index: number;
  dw: number;
  dh: number;
  selected: SharedValue<number>;
  appear: SharedValue<number>;
  sweep: SharedValue<number>;
  shine: boolean;
}) {
  const width = rect.w * dw;
  const height = rect.h * dh;
  const band = Math.max(24, width * 0.45);
  const style = useAnimatedStyle(() => ({ opacity: selected.get() === index ? 0 : appear.get() }), [index]);
  const shineStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: -band + sweep.get() * (width + band) }] }),
    [width, band],
  );
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.cand, { left: rect.x * dw, top: rect.y * dh, width, height }, style]}
    >
      <View style={styles.candInner}>
        <LinearGradient
          colors={[colors.subjectGlow, colors.subjectGlowClear]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {shine ? (
          <Animated.View style={[styles.shine, { width: band }, shineStyle]}>
            <LinearGradient
              colors={[colors.subjectGlowClear, colors.subjectShine, colors.subjectGlowClear]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.three,
    paddingTop: spacing.three,
    paddingBottom: spacing.two,
  },
  cancel: { fontSize: 16, color: colors.primary },
  title: { ...type.headline, color: colors.textMain },
  analyze: { fontSize: 16, fontWeight: '700', color: colors.primary },
  disabled: { color: colors.textDisabled },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  imageLayer: { position: 'absolute' },
  dim: { position: 'absolute', backgroundColor: colors.overlay },
  cand: {
    position: 'absolute',
    borderRadius: CAND_RADIUS,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.overlay,
  },
  candInner: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: CAND_RADIUS - 1,
    borderWidth: 1.5,
    borderColor: colors.bg,
    overflow: 'hidden',
  },
  shine: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  box: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: 'transparent',
    borderRadius: 2,
  },
  handle: {
    position: 'absolute',
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  hintWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: spacing.three,
    alignItems: 'center',
  },
  hint: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.bg,
    backgroundColor: colors.primary,
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: spacing.three,
    paddingVertical: spacing.two,
  },
  notice: {
    fontSize: 13,
    color: colors.textMain,
    textAlign: 'center',
    paddingHorizontal: spacing.three,
    paddingVertical: spacing.two,
  },
});
