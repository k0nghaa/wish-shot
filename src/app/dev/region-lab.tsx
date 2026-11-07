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
  canFindSubjects,
  cropRegionForAnalysis,
  findSubjectCandidates,
  type NormRect,
  type SubjectCandidates,
} from '@/lib/region';

/**
 * 후보 영역 시험(개발용). 설정의 __DEV__ 영역에서만 들어온다(운영 빌드에선 홈으로 돌려보낸다).
 * 앨범 사진의 제품 후보 사각형을 그려 보고, 후보를 탭하면 그 영역으로 만든 "전송 직전 이미지"
 * (시트와 같은 크롭 함수)를 미리 본다. 서버로는 아무것도 보내지 않는다.
 */
export default function RegionLabRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <RegionLab />;
}

const MAX_STAGE_HEIGHT = 480;

type Timed<T> = { value: T; ms: number };

type Preview = {
  label: string;
  base64: string;
  width: number;
  height: number;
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
  const metric =
    r.areaRatio != null
      ? ` · 면적 ${(r.areaRatio * 100).toFixed(1)}%`
      : r.confidence != null
        ? ` · 신뢰도 ${r.confidence.toFixed(2)}`
        : '';
  return `(${p(r.x)}, ${p(r.y)}) ${p(r.w)}×${p(r.h)}${metric}`;
}

/** contain 표시 크기: 가로를 꽉 채우되 너무 길면 높이 상한에 맞춘다. */
function fitSize(stageWidth: number, w: number, h: number): { w: number; h: number } | null {
  if (stageWidth <= 0 || w <= 0 || h <= 0) return null;
  let dw = stageWidth;
  let dh = (stageWidth * h) / w;
  if (dh > MAX_STAGE_HEIGHT) {
    dh = MAX_STAGE_HEIGHT;
    dw = (MAX_STAGE_HEIGHT * w) / h;
  }
  return { w: dw, h: dh };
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
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);

  async function detect(target: string, saliency: boolean) {
    const run = ++runRef.current;
    const isCurrent = () => runRef.current === run;
    setDetecting(true);
    setSubjects(null);
    setPreview(null);
    setPreviewError(null);
    try {
      await ensureFileReady(target);
      const size = await getImageSize(toFileUri(target));
      if (!isCurrent()) return;
      setNat(size);
      const s = await timed(() => findSubjectCandidates(target, saliency ? 'saliency' : 'auto'));
      if (!isCurrent()) return;
      setSubjects(s);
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
    if (!uri || !nat || cropping) return;
    setCropping(true);
    setPreviewError(null);
    try {
      const { value, ms } = await timed(() => cropRegionForAnalysis(uri, region, nat));
      setPreview({ label, base64: value.image.base64, width: value.width, height: value.height, ms });
    } catch (e) {
      setPreview(null);
      setPreviewError(e instanceof Error ? e.message : String(e));
    } finally {
      setCropping(false);
    }
  }

  const disp = nat ? fitSize(stageWidth, nat.w, nat.h) : null;
  const previewDisp = preview ? fitSize(stageWidth, preview.width, preview.height) : null;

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
        <Text style={styles.meta}>후보 함수: {canFindSubjects ? '있음' : '없음(개발 빌드 필요)'}</Text>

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
            <Text style={styles.hint}>초록 상자를 탭하면 그 영역의 전송 직전 이미지를 보여 줍니다.</Text>
          </View>
        ) : null}

        {cropping ? <ActivityIndicator color={colors.primary} /> : null}
        {previewError ? <Text style={styles.error}>크롭 실패: {previewError}</Text> : null}

        {preview && previewDisp ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>전송 직전 이미지 · {preview.label}</Text>
            <Text style={styles.meta}>
              {preview.width}×{preview.height} · {preview.ms}ms · 약 {Math.round((preview.base64.length * 3) / 4 / 1024)}KB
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
