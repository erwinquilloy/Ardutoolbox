// Hands a downloaded onboard log to the Log Analyzer (the tools site) without a file picker.
//
// The Analyzer cannot be given a file by URL, so this opens it and posts the bytes to it once it
// says it is ready ('log-analyzer-ready', sent by the Analyzer to its opener). An Analyzer that
// does not know the handshake never answers; the caller then saves the file instead and tells
// the operator to drop it into the Analyzer.

export const LOG_ANALYZER_URL = 'https://erwinquilloy.github.io/ardupilot-tools/log-analyzer.html'
const ANALYZER_ORIGIN = new URL(LOG_ANALYZER_URL).origin
/** How long to wait for the Analyzer after the bytes are in hand. */
const READY_WAIT_MS = 6000

export interface LogAnalyzerHandoff {
  /** False when the browser blocked the new tab. */
  opened: boolean
  /** 'sent' when the Analyzer took the log; 'manual' when it did not answer in time. */
  deliver: (filename: string, bytes: Uint8Array) => Promise<'sent' | 'manual'>
  dispose: () => void
}

/** Call straight from a click handler: the new tab must be opened inside the user gesture. */
export function startLogAnalyzerHandoff(): LogAnalyzerHandoff {
  const target = window.open(LOG_ANALYZER_URL, '_blank')
  let resolveReady: () => void = () => undefined
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })
  const onMessage = (event: MessageEvent): void => {
    const data = event.data as { type?: string } | null
    if (event.origin === ANALYZER_ORIGIN && event.source === target && data?.type === 'log-analyzer-ready') {
      resolveReady()
    }
  }
  window.addEventListener('message', onMessage)
  const dispose = (): void => window.removeEventListener('message', onMessage)

  return {
    opened: target !== null,
    dispose,
    deliver: async (filename, bytes) => {
      try {
        if (!target) return 'manual'
        const answered = await Promise.race([
          ready.then(() => true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), READY_WAIT_MS))
        ])
        if (!answered) return 'manual'
        // A copy: the transfer below detaches its buffer, and the caller may still save the bytes.
        const buffer = bytes.slice().buffer
        target.postMessage({ type: 'ardutoolbox-log', name: filename, buffer }, ANALYZER_ORIGIN, [buffer])
        return 'sent'
      } finally {
        dispose()
      }
    }
  }
}
