import { manipulateAsync, SaveFormat, type Action } from 'expo-image-manipulator';
import { detectSubjects, hasDetectSubjects, type NativeRect } from 'expo-vision-ocr';

import { toFileUri } from '@/lib/imageBytes';
import type { ParseImage } from '@/lib/queries';

/**
 * 제품 영역 후보(기기 안에서만)와 분석용 영역 크롭. 화면은 네이티브 모듈 대신 이 파일만 쓴다.
 *
 * 좌표: 정규화(0~1), 왼쪽 위 원점. 기준은 EXIF 방향을 적용한 원본 = RN Image.getSize 크기
 * = RegionSelectSheet 박스 비율과 같은 기준이다.
 * 후보 좌표는 서버로 보내지 않는다. 서버로 가는 것은 사용자가 고른 영역의 크롭(cropRegionForAnalysis)뿐.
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

/** 영역 전송 규격: 긴 변 1024px, JPEG q0.8. */
export const REGION_MAX_EDGE = 1024;
export const REGION_JPEG_QUALITY = 0.8;

export const canFindSubjects = hasDetectSubjects;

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

/**
 * 분석에 보낼 영역 이미지: 원본에서 영역(정규화)을 크롭해 긴 변 1024px 이하 JPEG(base64)로 만든다.
 * @param size 원본 크기(RN Image.getSize — EXIF 방향 적용). 비율 × 크기로 픽셀 좌표를 구한다.
 */
export async function cropRegionForAnalysis(
  uri: string,
  region: { x: number; y: number; w: number; h: number },
  size: { w: number; h: number },
): Promise<{ image: ParseImage; width: number; height: number }> {
  const originX = Math.max(0, Math.round(region.x * size.w));
  const originY = Math.max(0, Math.round(region.y * size.h));
  const width = Math.max(1, Math.min(Math.round(region.w * size.w), size.w - originX));
  const height = Math.max(1, Math.min(Math.round(region.h * size.h), size.h - originY));

  const actions: Action[] = [{ crop: { originX, originY, width, height } }];
  const longEdge = Math.max(width, height);
  if (longEdge > REGION_MAX_EDGE) {
    actions.push(width >= height ? { resize: { width: REGION_MAX_EDGE } } : { resize: { height: REGION_MAX_EDGE } });
  }

  const result = await manipulateAsync(toFileUri(uri), actions, {
    compress: REGION_JPEG_QUALITY,
    format: SaveFormat.JPEG,
    base64: true,
  });
  if (!result.base64) throw new Error('이미지 처리에 실패했습니다.');
  return {
    image: { base64: result.base64, mediaType: 'image/jpeg' },
    width: result.width,
    height: result.height,
  };
}
