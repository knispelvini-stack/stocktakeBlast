// Phone-camera scanning. The decision logic (which reads to accept) is pure and
// unit-tested; CameraScanner.jsx only wires it to the camera.

// A camera sees the same label many times a second. Accept a code once, then
// ignore it until it has been out of view for `repeatMs` (so holding a label in
// front of the camera never double-scans, but scanning it again later works).
export function createCameraDeduper({ repeatMs = 2500 } = {}) {
  const lastSeen = new Map() // code -> last time it was in view
  return {
    accept(code, now) {
      const prev = lastSeen.get(code)
      lastSeen.set(code, now)
      return prev === undefined || now - prev > repeatMs
    },
    reset() {
      lastSeen.clear()
    },
  }
}

// Labels are Code 128 (Labels.jsx); also allow common 1D/2D formats so
// manufacturer barcodes and QR codes work.
export const CAMERA_FORMATS = ['code_128', 'code_39', 'ean_13', 'qr_code']

let detectorPromise = null

// Native BarcodeDetector where it exists (Android Chrome), otherwise the
// ZXing WebAssembly ponyfill (iPhone Safari), served from our own origin.
export function getDetector() {
  detectorPromise ??= (async () => {
    const Native = globalThis.BarcodeDetector
    if (Native) {
      try {
        const supported = await Native.getSupportedFormats()
        if (supported.includes('code_128')) return new Native({ formats: CAMERA_FORMATS.filter(f => supported.includes(f)) })
      } catch {
        /* fall through to the ponyfill */
      }
    }
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ])
    prepareZXingModule({
      overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    })
    return new BarcodeDetector({ formats: CAMERA_FORMATS })
  })()
  detectorPromise.catch(() => {
    detectorPromise = null
  })
  return detectorPromise
}

export const cameraAvailable = () => !!globalThis.navigator?.mediaDevices?.getUserMedia
