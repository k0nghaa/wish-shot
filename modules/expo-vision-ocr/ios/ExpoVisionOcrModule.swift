import CoreImage
import CoreVideo
import ExpoModulesCore
import ImageIO
import Vision

// 제품 영역 후보·얼굴 가리기(detectSubjects·detectFaces·cropAndMaskFaces) 공통 좌표 규칙:
// 1) 기준 이미지는 하나다 — 원본을 EXIF 방향대로 바로 세운 CIImage(applyOrientationProperty)를 쓰고
//    원점을 (0,0)으로 옮긴다. RN Image.getSize 도 방향을 적용한 크기를 주므로 시트의 박스 비율과 같은 기준이다.
// 2) Vision boundingBox·CoreImage 는 왼쪽 아래 원점, JS 는 왼쪽 위 원점이다(둘 다 0~1 정규화).
//    정규화 사각형 변환: x·w·h 는 그대로, y_js = 1 - y - h. (JS → 네이티브도 같은 식으로 되돌린다.)
// 3) 인스턴스 마스크(CVPixelBuffer)는 0행이 이미지 맨 위라 픽셀 좌표가 곧 왼쪽 위 원점이다(뒤집지 않는다).
// 기존 recognizeText 는 이 규칙을 쓰지 않는다(방향 정보 없이 Vision 에 넘김 — 스크린샷은 영향 없음).

private struct VisionModuleError: LocalizedError {
  let message: String
  var errorDescription: String? { message }
}

public class ExpoVisionOcrModule: Module {
  // CIContext 는 만들기 비싸고 스레드 안전하므로 하나를 재사용한다.
  private let ciContext = CIContext(options: nil)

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
    // 결과: { method: "instance" | "saliency" | "none", rects: [{x, y, w, h, score}] } — 왼쪽 위 원점 정규화.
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

    // 얼굴 사각형(기기 안에서만, 개발용 시험 화면 표시용). 결과: [{x, y, w, h}] — 왼쪽 위 원점 정규화.
    AsyncFunction("detectFaces") { (uri: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        guard let image = self.loadUprightImage(uri) else {
          promise.reject("E_IMAGE", "이미지를 읽지 못했습니다.")
          return
        }
        do {
          let faces = try self.faceRects(image).map { self.topLeftDict($0) }
          promise.resolve(faces)
        } catch {
          promise.reject("E_FACE", error.localizedDescription)
        }
      }
    }

    // 사용자가 고른 영역(왼쪽 위 원점 정규화 x,y,w,h)을 크롭하고, 그 안의 얼굴을 모자이크한 뒤
    // 긴 변 maxEdge 이하로 줄여 JPEG(quality) base64 로 돌려준다. 얼굴은 원본 전체와 크롭 양쪽에서 찾아 합친다
    // (크롭 경계에 걸친 반쪽 얼굴은 원본에서, 원본에서 너무 작아 놓친 얼굴은 크롭에서 잡는다).
    // 얼굴 찾기가 실패하면 reject — 호출 측은 전송하지 않는다.
    // 결과: { base64, width, height, faceCount }
    AsyncFunction("cropAndMaskFaces") {
      (uri: String, rx: Double, ry: Double, rw: Double, rh: Double, maxEdge: Int, quality: Double, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        guard let image = self.loadUprightImage(uri) else {
          promise.reject("E_IMAGE", "이미지를 읽지 못했습니다.")
          return
        }
        do {
          let result = try self.cropAndMask(
            image: image, rx: rx, ry: ry, rw: rw, rh: rh, maxEdge: maxEdge, quality: quality
          )
          promise.resolve(result)
        } catch {
          promise.reject("E_MASK", error.localizedDescription)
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
    // 메타데이터(EXIF·GPS·방향 태그)를 비운다: 전송용 JPEG 에 위치가 실리지 않게 하고,
    // 이미 바로 세운 픽셀이 받는 쪽에서 방향 태그로 한 번 더 돌지 않게 한다.
    return image.transformed(by: CGAffineTransform(translationX: -extent.origin.x, y: -extent.origin.y))
      .settingProperties([:])
  }

  // MARK: - 좌표 변환

  /// Vision 정규화 사각형(왼쪽 아래 원점) → JS 사전(왼쪽 위 원점), 0~1 로 자른다.
  /// 이미지 밖으로 넘친 부분은 잘라 낸다(가장자리 얼굴 상자는 0~1 을 넘기 쉽다).
  private func topLeftDict(_ r: CGRect) -> [String: Double] {
    let c = r.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
    if c.isNull || c.isEmpty { return ["x": 0, "y": 0, "w": 0, "h": 0] }
    return ["x": Double(c.minX), "y": Double(1 - c.maxY), "w": Double(c.width), "h": Double(c.height)]
  }

  private func clamp01(_ v: Double) -> Double {
    return min(max(v, 0), 1)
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

  // MARK: - 얼굴

  /// 얼굴 사각형(Vision 정규화, 왼쪽 아래 원점). 이미지 extent 원점은 (0,0)이어야 한다.
  private func faceRects(_ image: CIImage) throws -> [CGRect] {
    let request = VNDetectFaceRectanglesRequest()
    let handler = VNImageRequestHandler(ciImage: image, orientation: .up, options: [:])
    try handler.perform([request])
    return (request.results ?? []).map { $0.boundingBox }
  }

  /// 얼굴 사각형을 사방으로 넓힌다(머리카락·턱까지 가리기 위해).
  private func expandFace(_ r: CGRect) -> CGRect {
    return r.insetBy(dx: -r.width * 0.25, dy: -r.height * 0.25)
  }

  private func overlapRatio(_ a: CGRect, _ b: CGRect) -> CGFloat {
    let inter = a.intersection(b)
    if inter.isNull || inter.isEmpty { return 0 }
    let smaller = min(a.width * a.height, b.width * b.height)
    return smaller > 0 ? (inter.width * inter.height) / smaller : 0
  }

  // MARK: - 크롭 + 얼굴 가리기

  private func cropAndMask(
    image: CIImage, rx: Double, ry: Double, rw: Double, rh: Double, maxEdge: Int, quality: Double
  ) throws -> [String: Any] {
    let fullW = image.extent.width
    let fullH = image.extent.height

    // JS 영역(왼쪽 위 원점 비율) → CoreImage 픽셀 사각형(왼쪽 아래 원점).
    let x = CGFloat(clamp01(rx)) * fullW
    let yTop = CGFloat(clamp01(ry)) * fullH
    let w = min(CGFloat(clamp01(rw)) * fullW, fullW - x)
    let h = min(CGFloat(clamp01(rh)) * fullH, fullH - yTop)
    let cropRect = CGRect(x: x, y: fullH - yTop - h, width: w, height: h)
      .integral
      .intersection(image.extent)
    guard !cropRect.isNull, cropRect.width >= 1, cropRect.height >= 1 else {
      throw VisionModuleError(message: "영역이 너무 작습니다.")
    }

    // 크롭 이미지(원점 0,0 — Vision 정규화 기준을 크롭으로 맞춘다).
    let crop = image.cropped(to: cropRect)
      .transformed(by: CGAffineTransform(translationX: -cropRect.minX, y: -cropRect.minY))
    let cropExtent = CGRect(x: 0, y: 0, width: cropRect.width, height: cropRect.height)

    // 1) 원본 전체에서 찾은 얼굴 → 크롭 좌표. 크롭과 겹치는 것만.
    var maskRects: [CGRect] = []
    var countedFaces: [CGRect] = []
    for face in try faceRects(image) {
      let px = CGRect(x: face.minX * fullW, y: face.minY * fullH, width: face.width * fullW, height: face.height * fullH)
      let core = px.intersection(cropRect)
      if core.isNull || core.isEmpty { continue }
      countedFaces.append(core.offsetBy(dx: -cropRect.minX, dy: -cropRect.minY))
      let expanded = expandFace(px).intersection(cropRect)
      if !expanded.isNull && !expanded.isEmpty {
        maskRects.append(expanded.offsetBy(dx: -cropRect.minX, dy: -cropRect.minY))
      }
    }
    // 2) 크롭에서 찾은 얼굴. 원본에서 이미 센 얼굴과 많이 겹치면 개수에서 뺀다(가리기는 모두).
    var faceCount = countedFaces.count
    for face in try faceRects(crop) {
      let px = CGRect(
        x: face.minX * cropExtent.width, y: face.minY * cropExtent.height,
        width: face.width * cropExtent.width, height: face.height * cropExtent.height
      )
      let expanded = expandFace(px).intersection(cropExtent)
      if !expanded.isNull && !expanded.isEmpty { maskRects.append(expanded) }
      if !countedFaces.contains(where: { overlapRatio($0, px) > 0.3 }) { faceCount += 1 }
    }

    // 3) 얼굴 영역만 모자이크(얼굴 하나에 블록 6개 안팎, 최소 8px).
    var output = crop
    let clamped = crop.clampedToExtent()
    for raw in maskRects {
      // 정수 픽셀로 바깥쪽 맞춤 — 가장자리 반 픽셀이 원본과 섞여 남지 않게.
      let rect = raw.integral.intersection(cropExtent)
      if rect.isNull || rect.width < 1 || rect.height < 1 { continue }
      let block = max(8, max(rect.width, rect.height) / 6)
      let pixellated = clamped
        .applyingFilter("CIPixellate", parameters: [
          "inputScale": block,
          "inputCenter": CIVector(x: rect.minX, y: rect.minY),
        ])
        .cropped(to: rect)
      output = pixellated.composited(over: output)
    }

    // 4) 긴 변 maxEdge 이하로 축소(Lanczos) 후 정수 크기로 자른다.
    let longEdge = max(cropExtent.width, cropExtent.height)
    var outImage = output.cropped(to: cropExtent)
    if maxEdge > 0 && longEdge > CGFloat(maxEdge) {
      let scale = CGFloat(maxEdge) / longEdge
      let outW = max(1, (cropExtent.width * scale).rounded())
      let outH = max(1, (cropExtent.height * scale).rounded())
      outImage = output.clampedToExtent()
        .applyingFilter("CILanczosScaleTransform", parameters: [
          "inputScale": scale,
          "inputAspectRatio": 1.0,
        ])
        .cropped(to: CGRect(x: 0, y: 0, width: outW, height: outH))
    }

    // 5) JPEG + base64.
    guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) else {
      throw VisionModuleError(message: "색 공간을 만들지 못했습니다.")
    }
    let qualityKey = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
    guard let data = ciContext.jpegRepresentation(
      // 메타데이터는 로드할 때 비웠지만, 인코딩 직전에 한 번 더 비운다(위치 정보가 실리지 않게).
      of: outImage.settingProperties([:]), colorSpace: colorSpace, options: [qualityKey: clamp01(quality)]
    ) else {
      throw VisionModuleError(message: "이미지를 인코딩하지 못했습니다.")
    }

    return [
      "base64": data.base64EncodedString(),
      "width": Int(outImage.extent.width),
      "height": Int(outImage.extent.height),
      "faceCount": faceCount,
    ]
  }
}
