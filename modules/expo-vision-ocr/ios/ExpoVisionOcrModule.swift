import CoreImage
import CoreVideo
import ExpoModulesCore
import Vision

// 제품 후보 영역(detectSubjects) 좌표 규칙:
// 1) 기준 이미지는 원본을 EXIF 방향대로 바로 세운 CIImage(applyOrientationProperty)이고 원점을 (0,0)으로 옮긴다.
//    RN Image.getSize 도 방향을 적용한 크기를 주므로 시트의 박스 비율과 같은 기준이다.
// 2) Vision boundingBox 는 왼쪽 아래 원점, JS 는 왼쪽 위 원점이다(둘 다 0~1 정규화).
//    정규화 사각형 변환: x·w·h 는 그대로, y_js = 1 - y - h.
// 3) 인스턴스 마스크(CVPixelBuffer)는 0행이 이미지 맨 위라 픽셀 좌표가 곧 왼쪽 위 원점이다(뒤집지 않는다).
// 기존 recognizeText 는 이 규칙을 쓰지 않는다(방향 정보 없이 Vision 에 넘김 — 스크린샷은 영향 없음).

private struct VisionModuleError: LocalizedError {
  let message: String
  var errorDescription: String? { message }
}

public class ExpoVisionOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoVisionOcr")

    Constants([
      "isSupported": true
    ])

    // 로컬 이미지에서 온디바이스 OCR(Apple Vision) 수행. 한국어+영어 인식.
    AsyncFunction("recognizeText") { (uri: String, promise: Promise) in
      // file:// 스킴이 붙어 오면 제거하고 파일 URL 구성
      let path = uri.replacingOccurrences(of: "file://", with: "")
      let url = URL(fileURLWithPath: path)

      guard let imageData = try? Data(contentsOf: url),
            let cgImage = UIImage(data: imageData)?.cgImage else {
        promise.reject("E_IMAGE", "이미지를 읽지 못했어요.")
        return
      }

      let request = VNRecognizeTextRequest { (request, error) in
        if let error = error {
          promise.reject("E_OCR", error.localizedDescription)
          return
        }
        guard let observations = request.results as? [VNRecognizedTextObservation] else {
          promise.resolve([String]())
          return
        }
        let lines = observations.compactMap { $0.topCandidates(1).first?.string }
        promise.resolve(lines)
      }

      // 한국어를 우선 후보로, 영어도 함께 인식. 정확도 우선 + 언어 보정.
      request.recognitionLanguages = ["ko-KR", "en-US"]
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = true

      let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          try handler.perform([request])
        } catch {
          promise.reject("E_OCR", error.localizedDescription)
        }
      }
    }

    // 제품 후보 영역(기기 안에서만). mode: "auto" | "saliency"(iOS 16 경로 강제 — 개발용 시험).
    // 결과: { method: "instance" | "saliency" | "none", rects: [{x, y, w, h, score}], fallbackReason? }
    // — 왼쪽 위 원점 정규화. 좌표는 서버로 보내지 않는다.
    AsyncFunction("detectSubjects") { (uri: String, mode: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        guard let image = self.loadUprightImage(uri) else {
          promise.reject("E_IMAGE", "이미지를 읽지 못했습니다.")
          return
        }
        do {
          // 인스턴스 경로를 못 쓴 이유(개발용 시험 화면 표시용 — 빌드 없이 원인을 보기 위해).
          var fallbackReason: String? = nil
          if mode != "saliency" {
            if #available(iOS 17.0, *) {
              // iOS 17+: 전경 인스턴스. 실패하거나 비면 주목 영역으로 내려간다.
              do {
                let rects = try self.instanceRects(image)
                if !rects.isEmpty {
                  promise.resolve(["method": "instance", "rects": rects] as [String: Any])
                  return
                }
                fallbackReason = "인스턴스 없음"
              } catch {
                fallbackReason = "인스턴스 실패: \(error.localizedDescription)"
              }
            } else {
              fallbackReason = "iOS 17 미만"
            }
          }
          let rects = try self.saliencyRects(image)
          var result: [String: Any] = ["method": rects.isEmpty ? "none" : "saliency", "rects": rects]
          if let reason = fallbackReason { result["fallbackReason"] = reason }
          promise.resolve(result)
        } catch {
          promise.reject("E_SUBJECT", error.localizedDescription)
        }
      }
    }
  }

  // MARK: - 이미지 로드

  /// 원본을 EXIF 방향대로 바로 세우고 원점을 (0,0)으로 옮긴 CIImage. 실패하면 nil.
  private func loadUprightImage(_ uri: String) -> CIImage? {
    // file:// 주소는 URL 로 해석하고(퍼센트 인코딩 처리), 해석이 안 되면 스킴을 떼어 경로로 쓴다.
    let scheme = "file://"
    let url: URL
    if uri.hasPrefix(scheme) {
      url = URL(string: uri) ?? URL(fileURLWithPath: String(uri.dropFirst(scheme.count)))
    } else {
      url = URL(fileURLWithPath: uri)
    }
    guard let image = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
      return nil
    }
    let extent = image.extent
    guard !extent.isInfinite, extent.width >= 1, extent.height >= 1 else { return nil }
    return image.transformed(by: CGAffineTransform(translationX: -extent.origin.x, y: -extent.origin.y))
  }

  // MARK: - 좌표 변환

  /// Vision 정규화 사각형(왼쪽 아래 원점) → JS 사전(왼쪽 위 원점).
  /// 이미지 밖으로 넘친 부분은 잘라 낸다.
  private func topLeftDict(_ r: CGRect) -> [String: Double] {
    let c = r.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
    if c.isNull || c.isEmpty { return ["x": 0, "y": 0, "w": 0, "h": 0] }
    return ["x": Double(c.minX), "y": Double(1 - c.maxY), "w": Double(c.width), "h": Double(c.height)]
  }

  // MARK: - 후보 영역

  /// iOS 17+: 전경 인스턴스 마스크에서 인스턴스별 경계 상자를 계산한다(API 가 사각형을 직접 주지 않는다).
  /// 마스크 픽셀 값: 0 = 배경, 그 외 = 인스턴스 번호(allInstances). score = 인스턴스 픽셀 비율.
  @available(iOS 17.0, *)
  private func instanceRects(_ image: CIImage) throws -> [[String: Double]] {
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(ciImage: image, orientation: .up, options: [:])
    try handler.perform([request])
    guard let observation = request.results?.first else { return [] }
    let instances = observation.allInstances
    guard let maxIndex = instances.max(), maxIndex > 0 else { return [] }

    let buffer = observation.instanceMask
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }

    let width = CVPixelBufferGetWidth(buffer)
    let height = CVPixelBufferGetHeight(buffer)
    let bytesPerRow = CVPixelBufferGetBytesPerRow(buffer)
    guard width > 0, height > 0, let base = CVPixelBufferGetBaseAddress(buffer) else { return [] }

    let format = CVPixelBufferGetPixelFormatType(buffer)
    let isFloat: Bool
    switch format {
    case kCVPixelFormatType_OneComponent8:
      isFloat = false
    case kCVPixelFormatType_OneComponent32Float:
      isFloat = true
    default:
      throw VisionModuleError(message: "알 수 없는 마스크 형식: \(format)")
    }

    let count = maxIndex + 1
    var minX = [Int](repeating: Int.max, count: count)
    var minY = [Int](repeating: Int.max, count: count)
    var maxX = [Int](repeating: -1, count: count)
    var maxY = [Int](repeating: -1, count: count)
    var pixels = [Int](repeating: 0, count: count)

    for row in 0..<height {
      let rowPtr = base.advanced(by: row * bytesPerRow)
      for col in 0..<width {
        let label: Int
        if isFloat {
          // NaN·무한대·범위 밖 값은 Int 변환에서 멈추므로 먼저 거른다.
          let v = rowPtr.loadUnaligned(fromByteOffset: col * 4, as: Float32.self)
          label = (v >= 1 && v < Float32(count)) ? Int(v.rounded()) : 0
        } else {
          label = Int(rowPtr.load(fromByteOffset: col, as: UInt8.self))
        }
        if label <= 0 || label >= count { continue }
        if col < minX[label] { minX[label] = col }
        if col > maxX[label] { maxX[label] = col }
        if row < minY[label] { minY[label] = row }
        if row > maxY[label] { maxY[label] = row }
        pixels[label] += 1
      }
    }

    let total = Double(width * height)
    var rects: [[String: Double]] = []
    for index in instances where index > 0 && index < count && maxX[index] >= 0 {
      // 마스크 0행 = 이미지 맨 위 → 픽셀 좌표가 곧 왼쪽 위 원점(뒤집지 않음).
      let x = Double(minX[index]) / Double(width)
      let y = Double(minY[index]) / Double(height)
      let w = Double(maxX[index] - minX[index] + 1) / Double(width)
      let h = Double(maxY[index] - minY[index] + 1) / Double(height)
      rects.append(["x": x, "y": y, "w": w, "h": h, "score": Double(pixels[index]) / total])
    }
    // 큰 대상부터.
    rects.sort { ($0["score"] ?? 0) > ($1["score"] ?? 0) }
    return rects
  }

  /// iOS 13+: 대상 중심 주목 영역(salientObjects). score = 신뢰도.
  private func saliencyRects(_ image: CIImage) throws -> [[String: Double]] {
    let request = VNGenerateObjectnessBasedSaliencyImageRequest()
    let handler = VNImageRequestHandler(ciImage: image, orientation: .up, options: [:])
    try handler.perform([request])
    guard let observation = request.results?.first, let objects = observation.salientObjects else {
      return []
    }
    return objects.map { object in
      var dict = topLeftDict(object.boundingBox)
      dict["score"] = Double(object.confidence)
      return dict
    }
  }
}
