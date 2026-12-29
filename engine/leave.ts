import type { WebGLRenderer } from 'three'

/**
 * Hands the graphics memory back as soon as the page is left. Browsers keep old pages around for the
 * back button, and two or three of these games at once would fill a small card.
 */
export function leaveCleanly(renderer: WebGLRenderer) {
  addEventListener('pagehide', () => renderer.forceContextLoss())
  addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
}
