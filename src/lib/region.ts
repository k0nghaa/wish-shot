import {
  cropAndMaskFaces,
  detectFaces,
  detectSubjects,
  hasCropAndMaskFaces,
  hasDetectFaces,
  hasDetectSubjects,
  type NativeRect,
} from 'expo-vision-ocr';

import { toFileUri } from '@/lib/imageBytes';
import type { ParseImage } from '@/lib/queries';

/**
 * 제품 영역 후보·얼굴 가리기(기기 안에서만). 화면은 네이티브 모듈 대신 이 파일만 쓴다.
 *
 * 좌표: 정규화(0~1), 왼쪽 위 원점. 기준은 EXIF 방향을 적용한 원본 = RN Image.getSize 크기
 * = RegionSelectSheet 박스 비율과 같은 기준이다.
 * 후보·얼굴 좌표는 서버로 보내지 않는다. 서버로 가는 것은 cropRegionForAnalysis 의 결과(사용자가 고른 영역) 하나뿐.
 */

export type NormRect = NativeRect;

export type SubjectMethod = 'instance' | 'saliency' | 'none';

export interface SubjectCandidates {
  method: SubjectMethod;
  rects: NormRect[];
  /** 실패 사유(개발용 표시). 실패해도 흐름은 막지 않는다 — 후보 없음과 같다. */
  error?: string;
  /** 자동 모드에서 iOS 17 인스턴스 경로 대신 주목 영역을 쓴 이유(개발용 표시). */
  fallbackReason?: string;
}

/** 지금의 영역 전송 규격(RegionSelectSheet 와 같다): 긴 변 1024px, JPEG q0.8. */
export const REGION_MAX_EDGE = 1024;
export const REGION_JPEG_QUALITY = 0.8;

/** 가리기 함수가 없는 빌드(이번 빌드 전의 앱) — 얼굴이 그대로 갈 수 있어 전송하지 않는다. */
export class FaceMaskUnavailableError extends Error {
  constructor() {
    super('얼굴 가리기를 사용할 수 없습니다. 앱 업데이트가 필요합니다.');
    this.name = 'FaceMaskUnavailableError';
  }
}

export const canFindSubjects = hasDetectSubjects;
export const canFindFaces = hasDetectFaces;
export const canMaskFaces = hasCropAndMaskFaces;

/**
 * 제품 후보 영역. 함수가 없거나 실패하면 후보 없음(method 'none')을 돌려준다.
 * @param mode 'saliency' 는 iOS 16 경로(주목 영역)를 강제한다 — 개발용 시험.
 */
export async function findSubjectCandidates(
  uri: string,
  mode: 'auto' | 'saliency' = 'auto',
): Promise<SubjectCandidates> {
  if (!hasDetectSubjects) return { method: 'none', rects: [], error: '후보 함수 없음(개발 빌드 필요)' };
  try {
    const result = await detectSubjects(toFileUri(uri), mode);
    return { method: result.method, rects: result.rects ?? [], fallbackReason: result.fallbackReason };
  } catch (e) {
    if (__DEV__) console.warn('[WishShot/region] 후보 찾기 실패', e);
    return { method: 'none', rects: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** 얼굴 사각형(개발용 시험 화면 표시용). 함수가 없거나 실패하면 throw. */
export async function findFaces(uri: string): Promise<NormRect[]> {
  return detectFaces(toFileUri(uri));
}

/**
 * 분석에 보낼 영역 이미지: 원본에서 영역을 크롭하고 얼굴을 모자이크한 JPEG(base64).
 * 가리기 함수가 없으면 FaceMaskUnavailableError, 실패하면 그대로 throw — 어느 쪽이든 전송하지 않는다.
 * faceCount 는 개발용 기록에만 쓰고 서버로 보내지 않는다.
 */
export async function cropRegionForAnalysis(
  uri: string,
  region: { x: number; y: number; w: number; h: number },
): Promise<{ image: ParseImage; faceCount: number; width: number; height: number }> {
  if (!hasCropAndMaskFaces) throw new FaceMaskUnavailableError();
  const result = await cropAndMaskFaces(toFileUri(uri), region, {
    maxEdge: REGION_MAX_EDGE,
    quality: REGION_JPEG_QUALITY,
  });
  if (!result?.base64) throw new Error('영역 이미지를 만들지 못했습니다.');
  return {
    image: { base64: result.base64, mediaType: 'image/jpeg' },
    faceCount: result.faceCount,
    width: result.width,
    height: result.height,
  };
}
