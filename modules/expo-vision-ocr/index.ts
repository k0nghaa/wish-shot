import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * 정규화 사각형(0~1, 왼쪽 위 원점). 기준은 EXIF 방향을 적용한 원본(= RN Image.getSize 크기).
 * 크기 지표는 경로마다 의미가 달라 이름을 나눴다 — 한 기준값으로 섞어 거르지 않는다.
 * - instance: areaRatio = 이미지 전체 대비 인스턴스 픽셀 비율(작은 물체는 0.01 안팎)
 * - saliency: confidence = Vision 신뢰도
 */
export type NativeRect = { x: number; y: number; w: number; h: number; areaRatio?: number; confidence?: number };

export type NativeSubjects = {
  method: 'instance' | 'saliency' | 'none';
  rects: NativeRect[];
  /** 자동 모드에서 인스턴스 경로를 못 쓴 이유(개발용 표시). */
  fallbackReason?: string;
};

// 네이티브 모듈이 없으면(Expo Go·미빌드) null. import 시점에 throw하지 않도록 optional 사용.
// detectSubjects 는 이 빌드부터 생겼다 — 이전 빌드엔 모듈은 있어도 함수가 없으므로 함수 단위로 확인한다.
const ExpoVisionOcr = requireOptionalNativeModule<{
  isSupported: boolean;
  recognizeText: (uri: string) => Promise<string[]>;
  detectSubjects?: (uri: string, mode: string) => Promise<NativeSubjects>;
}>('ExpoVisionOcr');

/** 현재 기기에서 온디바이스 OCR을 실행할 수 있는지(네이티브 모듈 존재 여부). */
export const isAvailable: boolean = ExpoVisionOcr != null;

/** 제품 후보 영역 찾기 함수가 있는지. */
export const hasDetectSubjects: boolean = typeof ExpoVisionOcr?.detectSubjects === 'function';

/**
 * 로컬 이미지 uri에서 Apple Vision으로 텍스트를 인식한다(iOS, 온디바이스).
 * 한국어·영어를 함께 인식한다(recognitionLanguages = ["ko-KR", "en-US"]).
 * @returns 인식된 텍스트 줄 배열. 네이티브 모듈이 없으면 throw.
 */
export async function recognizeText(uri: string): Promise<string[]> {
  if (!ExpoVisionOcr) {
    throw new Error('ExpoVisionOcr 네이티브 모듈을 사용할 수 없어요(개발 빌드 필요).');
  }
  return ExpoVisionOcr.recognizeText(uri);
}

/**
 * 제품 후보 영역(기기 안에서만). iOS 17+는 전경 인스턴스, 그 밖(또는 mode='saliency')은 주목 영역.
 * 함수가 없으면 throw — 호출 측(@/lib/region)이 후보 없음으로 처리한다.
 */
export async function detectSubjects(uri: string, mode: 'auto' | 'saliency'): Promise<NativeSubjects> {
  if (!ExpoVisionOcr?.detectSubjects) throw new Error('detectSubjects 를 사용할 수 없습니다(개발 빌드 필요).');
  return ExpoVisionOcr.detectSubjects(uri, mode);
}
