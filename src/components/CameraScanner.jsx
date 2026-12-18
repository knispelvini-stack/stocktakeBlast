import { useEffect, useRef, useState } from 'react'
import Icon from './ui/Icon.jsx'
import { createCameraDeduper, getDetector } from '../lib/cameraScan.js'
import { normalizeCode } from '../lib/scanDetector.js'

// Live camera panel. Shown inline (not a modal) so the scan screen's own
// feedback — the big flash and the list — stays visible under it.
// `once`: close after the first code (searches); otherwise keep scanning.
export default function CameraScanner({ onScan, onClose, once = false }) {
  const video = useRef(null)
  const [state, setState] = useState('starting') // starting | live | error
  const [error, setError] = useState('')
  const [last, setLast] = useState('')
  const [torch, setTorch] = useState(null) // null = not supported
  const cb = useRef(onScan)
  cb.current = onScan
  const trackRef = useRef(null)
  const panel = useRef(null)
  // On a phone the panel opens below the fold: bring it into view to aim.
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [])

  useEffect(() => {
    let stopped = false
    let stream = null
    let timer = null
    const dedupe = createCameraDeduper()

    async function start() {
      try {
        const [s, detector] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          }),
          getDetector(),
        ])
        stream = s
        if (stopped) return s.getTracks().forEach(t => t.stop())
        const track = s.getVideoTracks()[0]
        trackRef.current = track
        try {
          if (track.getCapabilities?.().torch) setTorch(false)
        } catch {
          /* no torch info */
        }
        video.current.srcObject = s
        await video.current.play()
        setState('live')
        const tick = async () => {
          if (stopped) return
          try {
            if (video.current.readyState >= 2) {
              const found = await detector.detect(video.current)
              const now = performance.now()
              for (const b of found) {
                const code = normalizeCode(b.rawValue || '')
                if (code.length < 3 || !dedupe.accept(code, now)) continue
                setLast(code)
                cb.current(code)
                if (once) return onClose()
              }
            }
          } catch {
            /* a bad frame: keep going */
          }
          timer = setTimeout(tick, 120)
        }
        tick()
      } catch (e) {
        if (stopped) return
        setState('error')
        setError(
          e?.name === 'NotAllowedError'
            ? 'Camera permission was refused. Allow the camera for this site in the browser settings, then try again.'
            : e?.name === 'NotFoundError'
              ? 'No camera found on this device.'
              : 'The camera could not start. Use a scanner or type the code.',
        )
      }
    }
    start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach(t => t.stop())
    }
  }, [once, onClose])

  async function toggleTorch() {
    try {
      await trackRef.current.applyConstraints({ advanced: [{ torch: !torch }] })
      setTorch(!torch)
    } catch {
      setTorch(null)
    }
  }

  return (
    <div className="camera-panel" data-testid="camera-panel" ref={panel}>
      <div className="camera-view">
        <video ref={video} playsInline muted />
        {state === 'live' && <div className="camera-aim" aria-hidden="true" />}
        {state === 'starting' && <p className="camera-msg">Starting camera…</p>}
        {state === 'error' && <p className="camera-msg">{error}</p>}
      </div>
      <div className="camera-bar">
        <span className="small">
          {state === 'live' ? (last ? <>Last read <span className="mono">{last}</span></> : 'Point at a label, about a hand away') : ''}
        </span>
        <span className="row" style={{ gap: 8 }}>
          {torch !== null && (
            <button type="button" className="secondary btn-sm" onClick={toggleTorch} aria-pressed={torch}>
              <Icon name="flash" size={16} /> {torch ? 'Light off' : 'Light'}
            </button>
          )}
          <button type="button" className="secondary btn-sm" onClick={onClose} data-testid="camera-close">
            <Icon name="x" size={16} /> Close camera
          </button>
        </span>
      </div>
    </div>
  )
}
