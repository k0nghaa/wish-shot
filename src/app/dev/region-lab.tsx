import * as ImagePicker from 'expo-image-picker';
import { Redirect, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  type LayoutChangeEvent,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '@/constants/theme';
import { ensureFileReady, toFileUri } from '@/lib/imageBytes';
import {
  canFindFaces,
  canFindSubjects,
  canMaskFaces,
  cropRegionForAnalysis,
  findFaces,
  findSubjectCandidates,
  type NormRect,
  type SubjectCandidates,
} from '@/lib/region';

/**
 * 후보 영역 시험(개발용). 설정의 __DEV__ 영역에서만 들어온다(운영 빌드에선 홈으로 돌려보낸다).
 * 앨범 사진의 제품 후보·얼굴 사각형을 그려 보고, 후보를 탭하면 그 영역으로 만든 "전송 직전 이미지"
 * (크롭 + 얼굴 모자이크, 시트와 같은 함수)를 미리 본다. 서버로는 아무것도 보내지 않는다.
 */
export default function RegionLabRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <RegionLab />;
}

const MAX_STAGE_HEIGHT = 480;
const FULL_REGION: NormRect = { x: 0, y: 0, w: 1, h: 1 };

type Timed<T> = { value: T; ms: number };

type Preview = {
  label: string;
  base64: string;
  width: number;
  height: number;
  faceCount: number;
  ms: number;
};

function getImageSize(uri: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    Image.getSize(
      uri,
      (w, h) => resolve({ w, h }),
      (e) => reject(e),
    );
  });
}

async function timed<T>(fn: () => Promise<T>): Promise<Timed<T>> {
  const start = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - start };
}

function formatRect(r: NormRect): string {
  const p = (v: number) => v.toFixed(2);
  const score = r.score != null ? ` · ${r.score.toFixed(2)}` : '';
  return `(${p(r.x)}, ${p(r.y)}) ${p(r.w)}×${p(r.h)}${score}`;
}

function RegionLab() {
  const router = useRouter();
  const runRef = useRef(0);

  const [uri, setUri] = useState<string | null>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [forceSaliency, setForceSaliency] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [subjects, setSubjects] = useState<Timed<SubjectCandidates> | null>(null);
  const [faces, setFaces] = useState<Timed<{ rects: NormRect[]; error?: string }> | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);

  async function detect(target: string, saliency: boolean) {
    const run = ++runRef.current;
    const isCurrent = () => runRef.current === run;
    setDetecting(true);
    setSubjects(null);
    setFaces(null);
    setPreview(null);
    setPreviewError(null);
    try {
      await ensureFileReady(target);
      const size = await getImageSize(toFileUri(target));
      if (!isCurrent()) return;
      setNat(size);
      const [s, f] = await Promise.all([
        timed(() => findSubjectCandidates(target, saliency ? 'saliency' : 'auto')),
        timed(async () => {
          try {
            return { rects: await findFaces(target) };
          } catch (e) {
            return { rects: [] as NormRect[], error: e instanceof Error ? e.message : String(e) };
          }
        }),
      ]);
      if (!isCurrent()) return;
      setSubjects(s);
      setFaces(f);
    } catch (e) {
      if (isCurrent()) Alert.alert('오류', e instanceof Error ? e.message : '사진을 불러오지 못했습니다.');
    } finally {
      if (isCurrent()) setDetecting(false);
    }
  }

  async function handlePick() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1, exif: false });
    if (result.canceled) return;
    const picked = result.assets[0].uri;
    setUri(picked);
    setNat(null);
    void detect(picked, forceSaliency);
  }

  function handleToggleSaliency(next: boolean) {
    setForceSaliency(next);
    if (uri) void detect(uri, next);
  }

  async function handleCrop(region: NormRect, label: string) {
    if (!uri || cropping) return;
    setCropping(true);
    setPreviewError(null);
    try {
      const { value, ms } = await timed(() => cropRegionForAnalysis(uri, region));
      setPreview({
        label,
        base64: value.image.base64,
        width: value.width,
        height: value.height,
        faceCount: value.faceCount,
        ms,
      });
    } catch (e) {
      setPreview(null);
      setPreviewError(e instanceof Error ? e.message : String(e));
    } finally {
      setCropping(false);
    }
  }

  // 표시 크기(contain): 가로를 꽉 채우되 너무 길면 높이 상한에 맞춘다.
  const disp = (() => {
    if (!nat || stageWidth <= 0) return null;
    let w = stageWidth;
    let h = (stageWidth * nat.h) / nat.w;
    if (h > MAX_STAGE_HEIGHT) {
      h = MAX_STAGE_HEIGHT;
      w = (MAX_STAGE_HEIGHT * nat.w) / nat.h;
    }
    return { w, h };
  })();

  const previewDisp = (() => {
    if (!preview || stageWidth <= 0) return null;
    let w = stageWidth;
    let h = (stageWidth * preview.height) / preview.width;
    if (h > MAX_STAGE_HEIGHT) {
      h = MAX_STAGE_HEIGHT;
      w = (MAX_STAGE_HEIGHT * preview.width) / preview.height;
    }
    return { w, h };
  })();

  const yn = (v: boolean) => (v ? '있음' : '없음');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="뒤로">
          <Text style={styles.back}>‹ 뒤로</Text>
        </TouchableOpacity>
        <Text style={styles.title}>후보 영역 시험</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.meta}>
          함수: 후보 {yn(canFindSubjects)} · 얼굴 {yn(canFindFaces)} · 가리기 {yn(canMaskFaces)}
        </Text>

        <View style={styles.row}>
          <Text style={styles.label}>iOS 16 경로 강제(주목 영역)</Text>
          <Switch value={forceSaliency} onValueChange={handleToggleSaliency} />
        </View>

        <TouchableOpacity style={styles.button} onPress={handlePick} accessibilityRole="button" accessibilityLabel="사진 선택">
          <Text style={styles.buttonText}>사진 선택</Text>
        </TouchableOpacity>

        <View
          style={styles.stage}
          onLayout={(e: LayoutChangeEvent) => setStageWidth(e.nativeEvent.layout.width)}
        >
          {uri && disp ? (
            <View style={{ width: disp.w, height: disp.h }}>
              <Image source={{ uri: toFileUri(uri) }} style={StyleSheet.absoluteFill} resizeMode="stretch" />
              {(subjects?.value.rects ?? []).map((r, i) => (
                <TouchableOpacity
                  key={`s${i}`}
                  style={[
                    styles.candidate,
                    { left: r.x * disp.w, top: r.y * disp.h, width: r.w * disp.w, height: r.h * disp.h },
                  ]}
                  onPress={() => handleCrop(r, `후보 ${i + 1}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`후보 ${i + 1}`}
                >
                  <Text style={styles.candidateLabel}>{i + 1}</Text>
                </TouchableOpacity>
              ))}
              {(faces?.value.rects ?? []).map((r, i) => (
                <View
                  key={`f${i}`}
                  pointerEvents="none"
                  style={[styles.face, { left: r.x * disp.w, top: r.y * disp.h, width: r.w * disp.w, height: r.h * disp.h }]}
                />
              ))}
            </View>
          ) : uri ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={styles.meta}>사진을 선택하세요.</Text>
          )}
        </View>

        {detecting ? <ActivityIndicator color={colors.primary} /> : null}

        {subjects ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              후보 {subjects.value.rects.length}개 · {subjects.value.method} · {subjects.ms}ms
            </Text>
            {subjects.value.error ? <Text style={styles.error}>{subjects.value.error}</Text> : null}
            {subjects.value.fallbackReason ? (
              <Text style={styles.meta}>주목 영역 사용 이유: {subjects.value.fallbackReason}</Text>
            ) : null}
            {subjects.value.rects.map((r, i) => (
              <Text key={`sl${i}`} style={styles.meta}>
                {i + 1}. {formatRect(r)}
              </Text>
            ))}
            <Text style={styles.hint}>초록 = 후보(탭하면 전송 직전 이미지), 빨강 = 얼굴</Text>
          </View>
        ) : null}

        {faces ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              얼굴 {faces.value.rects.length}개 · {faces.ms}ms
            </Text>
            {faces.value.error ? <Text style={styles.error}>{faces.value.error}</Text> : null}
          </View>
        ) : null}

        {uri && nat ? (
          <TouchableOpacity
            style={styles.button}
            onPress={() => handleCrop(FULL_REGION, '사진 전체')}
            accessibilityRole="button"
            accessibilityLabel="사진 전체로 가리기 미리 보기"
          >
            <Text style={styles.buttonText}>사진 전체로 가리기 미리 보기</Text>
          </TouchableOpacity>
        ) : null}

        {cropping ? <ActivityIndicator color={colors.primary} /> : null}
        {previewError ? <Text style={styles.error}>전송 안 함: {previewError}</Text> : null}

        {preview && previewDisp ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>전송 직전 이미지 · {preview.label}</Text>
            <Text style={styles.meta}>
              {preview.width}×{preview.height} · 얼굴 {preview.faceCount}개 가림 · {preview.ms}ms · 약{' '}
              {Math.round((preview.base64.length * 3) / 4 / 1024)}KB
            </Text>
            <Image
              source={{ uri: `data:image/jpeg;base64,${preview.base64}` }}
              style={{ width: previewDisp.w, height: previewDisp.h }}
              resizeMode="stretch"
            />
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.three,
    paddingTop: spacing.two,
    paddingBottom: spacing.two,
  },
  back: { fontSize: 16, color: colors.primary, width: 72 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: colors.textMain, textAlign: 'center' },
  headerSpacer: { width: 72 },
  content: { padding: spacing.three, gap: spacing.two, paddingBottom: spacing.six },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 15, color: colors.textMain },
  button: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.silver,
    paddingVertical: spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, color: colors.textMain },
  stage: { alignItems: 'center', justifyContent: 'center', minHeight: 120 },
  candidate: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: colors.success,
  },
  candidateLabel: {
    alignSelf: 'flex-start',
    backgroundColor: colors.success,
    color: colors.bg,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  face: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: colors.error,
  },
  card: {
    backgroundColor: colors.bgCard,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.silver,
    padding: spacing.three,
    gap: spacing.one,
  },
  cardTitle: { fontSize: 15, fontWeight: '600', color: colors.textMain },
  meta: { fontSize: 13, color: colors.textSub },
  hint: { fontSize: 12, color: colors.textSub, marginTop: spacing.one },
  error: { fontSize: 13, color: colors.error },
});
