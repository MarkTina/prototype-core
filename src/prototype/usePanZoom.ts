import { reactive, ref, type Ref } from 'vue'

export interface UsePanZoomOptions {
  zoom?: Ref<number>
  initialZoom?: number
  initialX?: number
  initialY?: number
  minZoom?: number
  maxZoom?: number
  step?: number
  requireZoomedToPan?: boolean
  ignoreSelector?: string
  button?: number
}

export function usePanZoom(options: UsePanZoomOptions = {}) {
  const minZoom = options.minZoom ?? 0.5
  const maxZoom = options.maxZoom ?? 4
  const step = options.step ?? 0.25
  const initialZoom = options.initialZoom ?? 1
  const initialX = options.initialX ?? 0
  const initialY = options.initialY ?? 0

  const zoom = options.zoom ?? ref(initialZoom)
  const offset = reactive({ x: initialX, y: initialY })
  const drag = ref<{ pointerId?: number; x: number; y: number } | null>(null)

  function reset() {
    zoom.value = initialZoom
    offset.x = initialX
    offset.y = initialY
    drag.value = null
  }

  function clampZoom(nextZoom: number) {
    return Math.min(maxZoom, Math.max(minZoom, Number(nextZoom.toFixed(2))))
  }

  function setZoom(nextZoom: number) {
    zoom.value = clampZoom(nextZoom)
    if (options.requireZoomedToPan && zoom.value <= 1) {
      offset.x = initialX
      offset.y = initialY
    }
  }

  function changeZoom(direction: number) {
    setZoom(zoom.value + direction * step)
  }

  function zoomByStep(delta: number) {
    setZoom(zoom.value + delta)
  }

  function zoomAtPoint(nextZoomRaw: number, pointerX: number, pointerY: number) {
    const nextZoom = clampZoom(nextZoomRaw)
    if (nextZoom === zoom.value) return
    const worldX = (pointerX - offset.x) / zoom.value
    const worldY = (pointerY - offset.y) / zoom.value
    zoom.value = nextZoom
    offset.x = pointerX - worldX * nextZoom
    offset.y = pointerY - worldY * nextZoom
  }

  function zoomAtWheel(event: WheelEvent) {
    event.preventDefault()
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    zoomAtPoint(zoom.value + (event.deltaY > 0 ? -step : step), event.clientX - rect.left, event.clientY - rect.top)
  }

  function startDrag(event: MouseEvent | PointerEvent) {
    if (options.button !== undefined && 'button' in event && event.button !== options.button) return
    if (options.requireZoomedToPan && zoom.value <= 1) return
    if (options.ignoreSelector && (event.target as HTMLElement | null)?.closest(options.ignoreSelector)) return
    const pointerId = 'pointerId' in event ? event.pointerId : undefined
    drag.value = { pointerId, x: event.clientX, y: event.clientY }
    if (pointerId !== undefined) {
      ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(pointerId)
    }
  }

  function moveDrag(event: MouseEvent | PointerEvent) {
    const active = drag.value
    if (!active) return
    if (active.pointerId !== undefined && 'pointerId' in event && active.pointerId !== event.pointerId) return
    offset.x += event.clientX - active.x
    offset.y += event.clientY - active.y
    active.x = event.clientX
    active.y = event.clientY
  }

  function stopDrag() {
    drag.value = null
  }

  return { zoom, offset, drag, reset, setZoom, changeZoom, zoomByStep, zoomAtPoint, zoomAtWheel, startDrag, moveDrag, stopDrag }
}
