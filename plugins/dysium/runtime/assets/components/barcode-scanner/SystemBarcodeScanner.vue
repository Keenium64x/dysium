<script setup lang="ts">
import { BadgeCheck, Camera, CameraOff, Flashlight, ScanLine, Search, Sun, ZoomIn, ZoomOut } from "lucide-vue-next"
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const props = withDefaults(defineProps<{ open?: boolean; disabled?: boolean; label?: string; showTrigger?: boolean }>(), {
  open: false, disabled: false, label: "Scan barcode", showTrigger: true,
})
const emit = defineEmits<{ "update:open": [open: boolean]; scanned: [barcode: string]; error: [message: string] }>()
const video = ref<HTMLVideoElement | null>(null)
const state = ref<"idle" | "starting" | "scanning" | "found" | "error">("idle")
const message = ref("")
const guidance = ref<"searching" | "closer" | "farther" | "steady" | "light" | "glare" | "good" | "checking">("searching")
const torchSupported = ref(false)
const torchEnabled = ref(false)
const zoomSupported = ref(false)
const zoomValue = ref(1)
const zoomMinimum = ref(1)
const zoomMaximum = ref(1)
const checkingFrame = ref(false)
const decoderBusy = ref(false)

type BarcodeDetection = { rawValue: string; format?: string }
type BarcodeDetectorInstance = { detect: (source: CanvasImageSource) => Promise<BarcodeDetection[]> }
type BarcodeDetectorConstructor = { new (options?: { formats?: string[] }): BarcodeDetectorInstance; getSupportedFormats?: () => Promise<string[]> }
type CameraCapabilities = MediaTrackCapabilities & { focusMode?: string[]; torch?: boolean; zoom?: { min: number; max: number; step: number } }
type CameraConstraintSet = MediaTrackConstraintSet & { focusMode?: string; torch?: boolean; zoom?: number }
type FrameMetrics = { brightness: number; contrast: number; sharpness: number; motion: number; glare: number; stripeSpan: number; stripeStrength: number }
type CapturedFrame = { imageData: ImageData; metrics: FrameMetrics; score: number; number: number }
type DecodeCandidate = { imageData: ImageData; binarizer: "LocalAverage" | "GlobalHistogram" }

const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"]
const WASM_FORMATS = ["EAN13", "EAN8", "UPCA", "UPCE", "Code128"] as const
const FRAME_INTERVAL_MS = 60
const STRONG_DECODE_INTERVAL = 8
const MAX_LIVE_FRAME_WIDTH = 960
const MAX_STILL_FRAME_WIDTH = 1920
const ANALYSIS_WIDTH = 160
const ANALYSIS_HEIGHT = 90
const BEST_FRAME_MAX_AGE = 20

let cameraStream: MediaStream | null = null
let cameraTrack: MediaStreamTrack | null = null
let detector: BarcodeDetectorInstance | null = null
let frameTimer: number | null = null
let scanSession = 0
let frameNumber = 0
let canvas: HTMLCanvasElement | null = null
let wasmDecoderPromise: Promise<typeof import("zxing-wasm/reader")> | null = null
let previousThumbnail: Uint8Array | null = null
let bestFrame: CapturedFrame | null = null
let unsuccessfulFrames = 0
let pendingGuidance = ""
let pendingGuidanceFrames = 0
let pendingBarcode = ""
let pendingBarcodeAt = 0
let pendingBarcodeFrame = 0
let stillFrameRequested = false

const guidanceTitle = computed(() => {
  if (state.value === "starting") return "Starting camera"
  if (state.value === "error") return "Camera unavailable"
  return {
    searching: "Line up the barcode", closer: "Move closer", farther: "Move back slightly", steady: "Hold still",
    light: "More light needed", glare: "Reduce the glare", good: "Barcode in view", checking: "Checking this frame",
  }[guidance.value]
})
const guidanceIcon = computed(() => {
  if (state.value === "error") return CameraOff
  if (state.value === "starting") return Camera
  if (guidance.value === "light" || guidance.value === "glare") return Sun
  if (guidance.value === "good") return BadgeCheck
  if (guidance.value === "checking") return Search
  return ScanLine
})

// =============================================================================
// region SCANNER LIFECYCLE
// =============================================================================

function clearCameraCapabilities() {
  cameraTrack = null
  torchSupported.value = false
  torchEnabled.value = false
  zoomSupported.value = false
  zoomValue.value = 1
  zoomMinimum.value = 1
  zoomMaximum.value = 1
}

function stopCamera() {
  scanSession += 1
  if (frameTimer !== null) window.clearTimeout(frameTimer)
  frameTimer = null
  cameraStream?.getTracks().forEach((track) => track.stop())
  cameraStream = null
  clearCameraCapabilities()
  if (video.value) video.value.srcObject = null
  detector = null
  decoderBusy.value = false
  checkingFrame.value = false
  canvas = null
  previousThumbnail = null
  bestFrame = null
  unsuccessfulFrames = 0
  pendingGuidance = ""
  pendingGuidanceFrames = 0
  pendingBarcode = ""
  pendingBarcodeAt = 0
  pendingBarcodeFrame = 0
  stillFrameRequested = false
  if (state.value !== "error") state.value = "idle"
}

function gtinChecksumIsValid(value: string) {
  if (!/^\d+$/.test(value) || ![8, 12, 13, 14].includes(value.length)) return true
  const digits = [...value].map(Number)
  const checkDigit = digits.pop()
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0)
  return (10 - sum % 10) % 10 === checkDigit
}

function normalizeDecodedBarcode(value: string, format = "") {
  const barcode = value.trim()
  if (!barcode || barcode.length > 64 || /[\s\x00-\x1F]/.test(barcode)) return ""
  if (/EAN|UPC/i.test(format) && !gtinChecksumIsValid(barcode)) return ""
  return barcode
}

function playSuccessTone() {
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextClass) return
  try {
    const context = new AudioContextClass()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.frequency.value = 880
    gain.gain.setValueAtTime(0.0001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.11)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start()
    oscillator.stop(context.currentTime + 0.12)
    oscillator.addEventListener("ended", () => void context.close())
  } catch {
    // Vibration and visible confirmation remain available when audio is blocked.
  }
}

function acceptBarcode(value: string, format: string, session: number) {
  const barcode = normalizeDecodedBarcode(value, format)
  if (!barcode || session !== scanSession || state.value !== "scanning") return false
  const now = performance.now()
  const checksumProtected = /EAN|UPC/i.test(format) && /^\d+$/.test(barcode)
  if (!checksumProtected && (pendingBarcode !== barcode || now - pendingBarcodeAt > 1200 || pendingBarcodeFrame === frameNumber)) {
    pendingBarcode = barcode
    pendingBarcodeAt = now
    pendingBarcodeFrame = frameNumber
    guidance.value = "good"
    message.value = "Barcode detected. Hold still for confirmation."
    return false
  }
  state.value = "found"
  guidance.value = "good"
  message.value = `Barcode ${barcode} found.`
  navigator.vibrate?.(80)
  playSuccessTone()
  emit("scanned", barcode)
  emit("update:open", false)
  return true
}

function scheduleScan(session: number, delay = FRAME_INTERVAL_MS) {
  if (session !== scanSession || state.value !== "scanning") return
  if (frameTimer !== null) window.clearTimeout(frameTimer)
  frameTimer = window.setTimeout(() => { frameTimer = null; void scanFrame(session) }, delay)
}

// endregion SCANNER LIFECYCLE

// =============================================================================
// region CAMERA CAPABILITIES
// =============================================================================

async function createNativeDetector() {
  const Detector = (globalThis as typeof globalThis & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector
  if (!Detector) return null
  try {
    const supported = Detector.getSupportedFormats ? await Detector.getSupportedFormats() : NATIVE_FORMATS
    const formats = NATIVE_FORMATS.filter((format) => supported.includes(format))
    return formats.length ? new Detector({ formats }) : null
  } catch { return null }
}

async function applyCameraConstraint(constraint: CameraConstraintSet) {
  if (!cameraTrack) return false
  try {
    await cameraTrack.applyConstraints({ advanced: [constraint] as MediaTrackConstraintSet[] })
    return true
  } catch { return false }
}

async function tuneCamera(track: MediaStreamTrack) {
  cameraTrack = track
  const capabilities = track.getCapabilities?.() as CameraCapabilities | undefined
  if (!capabilities) return
  if (capabilities.focusMode?.includes("continuous")) await applyCameraConstraint({ focusMode: "continuous" })
  torchSupported.value = capabilities.torch === true
  if (capabilities.zoom && capabilities.zoom.max > capabilities.zoom.min) {
    zoomSupported.value = true
    zoomMinimum.value = capabilities.zoom.min
    zoomMaximum.value = capabilities.zoom.max
    zoomValue.value = Math.min(capabilities.zoom.max, Math.max(capabilities.zoom.min, Number(track.getSettings().zoom) || capabilities.zoom.min))
  }
}

async function toggleTorch() {
  const enabled = !torchEnabled.value
  if (await applyCameraConstraint({ torch: enabled })) {
    torchEnabled.value = enabled
    message.value = enabled ? "Torch on. Center the barcode and hold still." : "Torch off. Center the barcode and hold still."
  }
}

async function adjustZoom(direction: -1 | 1) {
  if (!zoomSupported.value) return
  const step = Math.max(0.1, (zoomMaximum.value - zoomMinimum.value) / 8)
  const next = Math.min(zoomMaximum.value, Math.max(zoomMinimum.value, zoomValue.value + direction * step))
  if (await applyCameraConstraint({ zoom: next })) zoomValue.value = Number(next.toFixed(1))
}

// endregion CAMERA CAPABILITIES

// =============================================================================
// region FRAME CAPTURE AND ANALYSIS
// =============================================================================

function captureFrame(useTargetCrop: boolean, maxWidth = MAX_LIVE_FRAME_WIDTH) {
  const source = video.value
  if (!source?.videoWidth || !source.videoHeight) return null
  canvas ??= document.createElement("canvas")
  const cropWidth = useTargetCrop ? source.videoWidth * 0.92 : source.videoWidth
  const cropHeight = useTargetCrop ? source.videoHeight * 0.58 : source.videoHeight
  const sourceX = (source.videoWidth - cropWidth) / 2
  const sourceY = (source.videoHeight - cropHeight) / 2
  const scale = Math.min(1, maxWidth / cropWidth)
  canvas.width = Math.round(cropWidth * scale)
  canvas.height = Math.round(cropHeight * scale)
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) return null
  context.drawImage(source, sourceX, sourceY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

function createThumbnail(imageData: ImageData) {
  const width = Math.min(ANALYSIS_WIDTH, imageData.width)
  const height = Math.min(ANALYSIS_HEIGHT, Math.max(1, Math.round(imageData.height * width / imageData.width)))
  const pixels = new Uint8Array(width * height)
  const source = imageData.data
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(imageData.height - 1, Math.floor(y * imageData.height / height))
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(imageData.width - 1, Math.floor(x * imageData.width / width))
      const offset = (sourceY * imageData.width + sourceX) * 4
      pixels[y * width + x] = (source[offset] * 77 + source[offset + 1] * 150 + source[offset + 2] * 29) >> 8
    }
  }
  return { pixels, width, height }
}

function assessFrame(imageData: ImageData): FrameMetrics {
  const { pixels, width, height } = createThumbnail(imageData)
  const verticalEdges = new Uint16Array(width)
  let sum = 0, sumSquares = 0, glarePixels = 0, sharpness = 0, sharpnessSamples = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      const value = pixels[index]
      sum += value
      sumSquares += value * value
      if (value >= 247) glarePixels += 1
      if (x > 0) {
        const edge = Math.abs(value - pixels[index - 1])
        sharpness += edge
        sharpnessSamples += 1
        if (edge >= 24 && y >= height * 0.15 && y <= height * 0.85) verticalEdges[x] += 1
      }
      if (y > 0) { sharpness += Math.abs(value - pixels[index - width]); sharpnessSamples += 1 }
    }
  }
  const sampleCount = pixels.length
  const brightness = sum / sampleCount
  const contrast = Math.sqrt(Math.max(0, sumSquares / sampleCount - brightness * brightness))
  const motion = previousThumbnail?.length === pixels.length
    ? pixels.reduce((total, value, index) => total + Math.abs(value - previousThumbnail![index]), 0) / sampleCount
    : 0
  previousThumbnail = pixels
  const coherentEdgeThreshold = Math.max(3, Math.floor(height * 0.24))
  let firstEdge = width, lastEdge = 0, coherentEdges = 0
  verticalEdges.forEach((count, x) => {
    if (count < coherentEdgeThreshold) return
    firstEdge = Math.min(firstEdge, x)
    lastEdge = Math.max(lastEdge, x)
    coherentEdges += 1
  })
  return {
    brightness, contrast, sharpness: sharpness / Math.max(1, sharpnessSamples), motion,
    glare: glarePixels / sampleCount,
    stripeSpan: coherentEdges ? (lastEdge - firstEdge + 1) / width : 0,
    stripeStrength: coherentEdges / width,
  }
}

function scoreFrame(metrics: FrameMetrics) {
  const exposure = 1 - Math.min(1, Math.abs(metrics.brightness - 135) / 135)
  return metrics.contrast * 0.65 + metrics.sharpness * 1.15 + metrics.stripeStrength * 80 + metrics.stripeSpan * 24
    + exposure * 18 - metrics.motion * 0.75 - Math.max(0, metrics.glare - 0.06) * 120
}

function selectBestFrame(frame: CapturedFrame) {
  const expired = bestFrame && frame.number - bestFrame.number > BEST_FRAME_MAX_AGE
  if (!bestFrame || expired || frame.score > bestFrame.score + 1.5) bestFrame = frame
}

function guidanceFor(metrics: FrameMetrics) {
  if (metrics.brightness < 52) return { kind: "light" as const, text: torchSupported.value ? "Turn on the torch or move to better light." : "Move to a brighter area." }
  if (metrics.glare > 0.16) return { kind: "glare" as const, text: "Tilt the product slightly so the label is not reflecting light." }
  if (metrics.motion > 20) return { kind: "steady" as const, text: "Keep the barcode still for a moment." }
  if (metrics.stripeStrength >= 0.03 && metrics.stripeSpan > 0 && metrics.stripeSpan < 0.3) return { kind: "closer" as const, text: "Let the barcode fill more of the frame." }
  if (metrics.stripeStrength >= 0.03 && metrics.stripeSpan > 0.94) return { kind: "farther" as const, text: "Keep the whole barcode inside the frame." }
  if (unsuccessfulFrames >= 10 && (metrics.contrast < 25 || metrics.sharpness < 11)) return { kind: "closer" as const, text: "Move closer, then wait for the camera to focus." }
  if (metrics.stripeSpan >= 0.3 && metrics.motion < 11 && metrics.contrast >= 28) return { kind: "good" as const, text: "Hold still. Scanning continuously." }
  if (unsuccessfulFrames >= 20) return { kind: "searching" as const, text: "Hold still or tap Scan this frame for a careful check." }
  return { kind: "searching" as const, text: "Center one barcode inside the frame." }
}

function updateGuidance(metrics: FrameMetrics) {
  if (checkingFrame.value) return
  const next = guidanceFor(metrics)
  if (pendingGuidance === next.text) pendingGuidanceFrames += 1
  else { pendingGuidance = next.text; pendingGuidanceFrames = 1 }
  if (pendingGuidanceFrames < 2) return
  guidance.value = next.kind
  message.value = next.text
}

function normalizeContrast(imageData: ImageData) {
  const histogram = new Uint32Array(256)
  const pixels = imageData.data
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const value = (pixels[offset] * 77 + pixels[offset + 1] * 150 + pixels[offset + 2] * 29) >> 8
    histogram[value] += 1
  }
  const samples = imageData.width * imageData.height
  const lowTarget = samples * 0.03, highTarget = samples * 0.97
  let cumulative = 0, low = 0, high = 255
  for (let value = 0; value < 256; value += 1) { cumulative += histogram[value]; if (cumulative >= lowTarget) { low = value; break } }
  cumulative = 0
  for (let value = 0; value < 256; value += 1) { cumulative += histogram[value]; if (cumulative >= highTarget) { high = value; break } }
  if (high - low < 24) return imageData
  const output = new Uint8ClampedArray(pixels.length)
  const gain = 255 / (high - low)
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const luminance = (pixels[offset] * 77 + pixels[offset + 1] * 150 + pixels[offset + 2] * 29) >> 8
    const value = Math.max(0, Math.min(255, Math.round((luminance - low) * gain)))
    output[offset] = value; output[offset + 1] = value; output[offset + 2] = value; output[offset + 3] = 255
  }
  return new ImageData(output, imageData.width, imageData.height)
}

function buildStrongDecodeCandidates(current: CapturedFrame, fullFrame?: ImageData | null): DecodeCandidate[] {
  const candidates: DecodeCandidate[] = [
    { imageData: current.imageData, binarizer: "LocalAverage" },
    { imageData: normalizeContrast(current.imageData), binarizer: "GlobalHistogram" },
  ]
  if (bestFrame && bestFrame.number !== current.number) candidates.push({ imageData: bestFrame.imageData, binarizer: "LocalAverage" })
  if (fullFrame) candidates.push({ imageData: fullFrame, binarizer: "LocalAverage" })
  return candidates
}

// endregion FRAME CAPTURE AND ANALYSIS

// =============================================================================
// region DECODER COORDINATION
// =============================================================================

function loadWasmDecoder() {
  wasmDecoderPromise ??= Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]).then(async ([decoder, wasm]) => {
    decoder.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => path.endsWith(".wasm") ? wasm.default : `${prefix}${path}` } })
    await decoder.getZXingModule()
    return decoder
  })
  return wasmDecoderPromise
}

async function detectWithNative(source: CanvasImageSource, session: number) {
  if (!detector) return false
  try {
    const [result] = await detector.detect(source)
    return result?.rawValue ? acceptBarcode(result.rawValue, result.format || "", session) : false
  } catch { detector = null; return false }
}

async function decodeCandidate(candidate: DecodeCandidate, session: number, strong: boolean) {
  try {
    const { readBarcodes } = await loadWasmDecoder()
    if (session !== scanSession) return false
    const [result] = await readBarcodes(candidate.imageData, {
      formats: [...WASM_FORMATS], tryHarder: strong, tryRotate: strong, tryInvert: strong, tryDownscale: true,
      binarizer: candidate.binarizer, maxNumberOfSymbols: 1, minLineCount: strong ? 2 : 1,
    })
    return session === scanSession && result?.text && !result.error ? acceptBarcode(result.text, result.format, session) : false
  } catch { return false }
}

async function detectFast(frame: CapturedFrame, session: number) {
  return decodeCandidate({ imageData: frame.imageData, binarizer: "GlobalHistogram" }, session, false)
}

async function detectStrong(frame: CapturedFrame, session: number, fullFrame?: ImageData | null) {
  for (const candidate of buildStrongDecodeCandidates(frame, fullFrame)) {
    if (await decodeCandidate(candidate, session, true)) return true
    if (session !== scanSession) return false
  }
  return false
}

async function scanFrame(session: number) {
  if (session !== scanSession || state.value !== "scanning") return
  if (decoderBusy.value) { scheduleScan(session); return }
  decoderBusy.value = true
  frameNumber += 1
  try {
    const foundNatively = video.value ? await detectWithNative(video.value, session) : false
    if (foundNatively || session !== scanSession) return
    const imageData = captureFrame(true)
    if (!imageData || session !== scanSession) return
    const metrics = assessFrame(imageData)
    const frame = { imageData, metrics, score: scoreFrame(metrics), number: frameNumber }
    selectBestFrame(frame)
    updateGuidance(metrics)
    const foundFast = await detectFast(frame, session)
    const shouldTryStrong = !foundFast && unsuccessfulFrames > 0 && unsuccessfulFrames % STRONG_DECODE_INTERVAL === 0
    const foundStrong = shouldTryStrong ? await detectStrong(frame, session) : false
    if (!foundFast && !foundStrong) unsuccessfulFrames += 1
  } finally {
    decoderBusy.value = false
    if (stillFrameRequested) void scanCurrentFrame()
    else scheduleScan(session)
  }
}

async function scanCurrentFrame() {
  const session = scanSession
  if (state.value !== "scanning") return
  if (decoderBusy.value) {
    stillFrameRequested = true
    checkingFrame.value = true
    guidance.value = "checking"
    message.value = "Hold still. A careful frame check is queued."
    return
  }
  stillFrameRequested = false
  decoderBusy.value = true
  checkingFrame.value = true
  guidance.value = "checking"
  message.value = "Hold still while this frame is checked more carefully."
  try {
    const targetFrame = captureFrame(true, MAX_STILL_FRAME_WIDTH)
    const fullFrame = captureFrame(false, MAX_STILL_FRAME_WIDTH)
    if (!targetFrame || session !== scanSession) return
    const metrics = assessFrame(targetFrame)
    const frame = { imageData: targetFrame, metrics, score: scoreFrame(metrics), number: ++frameNumber }
    selectBestFrame(frame)
    if (!await detectStrong(frame, session, fullFrame) && session === scanSession) {
      unsuccessfulFrames += 1
      guidance.value = "searching"
      message.value = "No barcode found in that frame. Reposition it and try again."
    }
  } finally { checkingFrame.value = false; decoderBusy.value = false; scheduleScan(session, 0) }
}

// endregion DECODER COORDINATION

async function startCamera() {
  stopCamera()
  const session = scanSession
  state.value = "starting"
  message.value = "Starting the rear camera..."
  await nextTick()
  if (!video.value || !navigator.mediaDevices?.getUserMedia) {
    state.value = "error"
    message.value = "This browser cannot access the camera. Enter the barcode manually or use another browser."
    emit("error", message.value)
    return
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
    if (session !== scanSession || !video.value) { stream.getTracks().forEach((track) => track.stop()); return }
    cameraStream = stream
    cameraTrack = stream.getVideoTracks()[0]
    video.value.srcObject = cameraStream
    void loadWasmDecoder().catch(() => null)
    await video.value.play()
    await tuneCamera(cameraTrack)
    detector = await createNativeDetector()
    if (session !== scanSession) return
    frameNumber = 0
    unsuccessfulFrames = 0
    guidance.value = "searching"
    state.value = "scanning"
    message.value = "Center one barcode inside the frame."
    scheduleScan(session, 0)
  } catch (error) {
    state.value = "error"
    message.value = error instanceof Error && error.name === "NotAllowedError"
      ? "Camera access was denied. Allow camera access or enter the barcode manually."
      : "The camera could not start. Enter the barcode manually or try another device."
    emit("error", message.value)
  }
}

watch(() => props.open, (isOpen) => isOpen ? startCamera() : stopCamera(), { immediate: true })
onBeforeUnmount(stopCamera)
</script>

<template>
  <div class="system-barcode-scanner" data-system-component="barcode-scanner" data-system-provider="native-zxing-wasm">
    <Button v-if="showTrigger" type="button" :disabled="disabled" @click="emit('update:open', true)"><Camera aria-hidden="true" />{{ label }}</Button>
    <Dialog :open="props.open" @update:open="emit('update:open', $event)">
      <DialogContent class="system-barcode-scanner__dialog">
        <DialogHeader><DialogTitle>Scan barcode</DialogTitle><DialogDescription>Use the rear camera and keep one barcode inside the frame.</DialogDescription></DialogHeader>
        <div class="system-barcode-scanner__camera" :data-state="state" :data-guidance="guidance" :data-checking="checkingFrame || undefined">
          <video ref="video" autoplay muted playsinline aria-label="Live barcode camera" />
          <div v-if="state === 'scanning'" class="system-barcode-scanner__target" aria-hidden="true"><span></span><ScanLine /></div>
          <div v-if="state !== 'scanning'" role="status"><CameraOff v-if="state === 'error'" aria-hidden="true" /><Camera v-else aria-hidden="true" /><span>{{ message }}</span></div>
        </div>
        <div class="system-barcode-scanner__guidance" :data-guidance="guidance" aria-live="polite">
          <component :is="guidanceIcon" aria-hidden="true" />
          <span><strong>{{ guidanceTitle }}</strong><small>{{ message }}</small></span>
        </div>
        <div v-if="state === 'scanning'" class="system-barcode-scanner__controls">
          <Button v-if="torchSupported" type="button" variant="outline" :aria-pressed="torchEnabled" @click="toggleTorch"><Flashlight aria-hidden="true" />{{ torchEnabled ? "Torch off" : "Torch on" }}</Button>
          <div v-if="zoomSupported" class="system-barcode-scanner__zoom" aria-label="Camera zoom">
            <Button type="button" variant="outline" size="icon" aria-label="Zoom out" :disabled="zoomValue <= zoomMinimum" @click="adjustZoom(-1)"><ZoomOut aria-hidden="true" /></Button>
            <span aria-live="polite">{{ zoomValue.toFixed(1) }}x</span>
            <Button type="button" variant="outline" size="icon" aria-label="Zoom in" :disabled="zoomValue >= zoomMaximum" @click="adjustZoom(1)"><ZoomIn aria-hidden="true" /></Button>
          </div>
          <Button type="button" variant="secondary" :disabled="checkingFrame" @click="scanCurrentFrame"><Search aria-hidden="true" />{{ checkingFrame ? "Checking..." : "Scan this frame" }}</Button>
        </div>
        <DialogFooter><Button type="button" variant="outline" @click="emit('update:open', false)">Close camera</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>

<style scoped>
.system-barcode-scanner { display: contents; }
.system-barcode-scanner button { min-height: var(--control-height-lg); gap: var(--spacing-2xs); border-radius: var(--component-radius-button); }
.system-barcode-scanner svg { width: var(--control-icon-size); height: var(--control-icon-size); }
:global(.system-barcode-scanner__dialog) { width: min(calc(100vw - var(--spacing-m)), calc(var(--control-height-lg) * 12)); border-color: var(--theme-border); border-radius: var(--component-radius-block); color: var(--theme-text); background: var(--theme-popup); }
.system-barcode-scanner__camera { position: relative; display: grid; min-height: calc(var(--control-height-lg) * 5); overflow: hidden; place-items: center; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-block); background: var(--theme-text); }
.system-barcode-scanner__camera video { position: relative; z-index: 1; display: block; width: 100%; min-height: calc(var(--control-height-lg) * 5); max-height: calc(var(--control-height-lg) * 8); object-fit: cover; background: var(--theme-text); }
.system-barcode-scanner__camera > div { position: absolute; z-index: 2; inset: 0; display: grid; gap: var(--spacing-2xs); place-content: center; padding: var(--spacing-s); text-align: center; color: var(--theme-primary-foreground); background: var(--theme-text); }
.system-barcode-scanner__camera > .system-barcode-scanner__target { z-index: 2; inset: 21% 4%; display: block; padding: 0; border: var(--border-width-2) solid var(--theme-primary-foreground); background: transparent; transition: border-color 160ms ease, box-shadow 160ms ease; }
.system-barcode-scanner__camera[data-guidance="good"] > .system-barcode-scanner__target { border-color: var(--theme-success); box-shadow: inset 0 0 0 var(--border-width-1) var(--theme-success); }
.system-barcode-scanner__camera[data-guidance="closer"] > .system-barcode-scanner__target,
.system-barcode-scanner__camera[data-guidance="farther"] > .system-barcode-scanner__target,
.system-barcode-scanner__camera[data-guidance="light"] > .system-barcode-scanner__target,
.system-barcode-scanner__camera[data-guidance="glare"] > .system-barcode-scanner__target { border-color: var(--theme-warning); }
.system-barcode-scanner__camera[data-checking] > .system-barcode-scanner__target { border-color: var(--theme-accent); }
.system-barcode-scanner__target span { position: absolute; left: 3%; right: 3%; top: 50%; height: var(--border-width-2); background: var(--theme-accent); animation: system-barcode-sweep 1s ease-in-out infinite alternate; }
.system-barcode-scanner__camera[data-checking] .system-barcode-scanner__target span { animation-duration: calc(var(--motion-duration-2) * 1s); }
.system-barcode-scanner__target svg { position: absolute; right: var(--spacing-2xs); bottom: var(--spacing-2xs); }
.system-barcode-scanner__guidance { display: grid; grid-template-columns: var(--control-height-md) minmax(0, 1fr); gap: var(--spacing-2xs); align-items: center; min-height: calc(var(--control-height-lg) * 1.4); padding: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); background: var(--theme-field); }
.system-barcode-scanner__guidance > svg { width: var(--control-height-md); height: var(--control-height-md); padding: var(--spacing-3xs); border-radius: var(--component-radius-field); color: var(--theme-primary); background: var(--theme-accent-soft); }
.system-barcode-scanner__guidance > span { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-barcode-scanner__guidance strong { line-height: var(--font-line-height-3); }
.system-barcode-scanner__guidance small { color: var(--theme-text-muted); line-height: var(--font-line-height-3); }
.system-barcode-scanner__controls { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); align-items: center; }
.system-barcode-scanner__controls > button:last-child { margin-left: auto; }
.system-barcode-scanner__zoom { display: grid; grid-template-columns: var(--control-height-lg) 3rem var(--control-height-lg); align-items: center; text-align: center; }
.system-barcode-scanner__zoom button { width: var(--control-height-lg); padding: 0; }
.system-barcode-scanner__zoom span { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
@keyframes system-barcode-sweep { from { transform: translateY(calc(var(--control-height-lg) * -1.25)); } to { transform: translateY(calc(var(--control-height-lg) * 1.25)); } }
@media (max-width: 36rem) {
  .system-barcode-scanner__controls { display: grid; grid-template-columns: minmax(0, 1fr); }
  .system-barcode-scanner__controls > button, .system-barcode-scanner__controls > button:last-child { width: 100%; margin-left: 0; }
  .system-barcode-scanner__zoom { justify-content: center; }
}
@media (prefers-reduced-motion: reduce) { .system-barcode-scanner__target span { animation: none; } }
</style>
