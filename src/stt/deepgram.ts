// Deepgram live-streaming STT over WebSocket.
//
// Browser WebSockets cannot set an Authorization header; Deepgram supports
// passing the API key via the WebSocket subprotocol: ['token', <key>].
// The glasses PCM (s16le/16kHz/mono) is forwarded raw — no resampling.

import type { SttEngine, SttSession, SttSnapshot } from './engine'

const DG_URL =
  'wss://api.deepgram.com/v1/listen' +
  '?encoding=linear16&sample_rate=16000&channels=1' +
  '&model=nova-3&interim_results=true&punctuate=true&smart_format=true'

interface DeepgramMessage {
  type?: string
  is_final?: boolean
  channel?: { alternatives?: Array<{ transcript?: string }> }
}

export function createDeepgramEngine(apiKey: string): SttEngine {
  return {
    start(onSnapshot, onError): Promise<SttSession> {
      return new Promise((resolve, reject) => {
        if (!apiKey) {
          reject(new Error('Deepgram API key not configured'))
          return
        }
        const ws = new WebSocket(DG_URL, ['token', apiKey])
        ws.binaryType = 'arraybuffer'

        let finalText = ''
        let interimText = ''
        let closedByUs = false
        let stopResolve: ((transcript: string) => void) | null = null
        const pending: Uint8Array[] = []

        const emit = () => onSnapshot({ finalText, interimText } satisfies SttSnapshot)

        ws.onopen = () => {
          for (const chunk of pending) ws.send(chunk)
          pending.length = 0
          resolve(session)
        }

        ws.onmessage = ev => {
          if (typeof ev.data !== 'string') return
          let msg: DeepgramMessage
          try {
            msg = JSON.parse(ev.data)
          } catch {
            return
          }
          if (msg.type === 'Results') {
            const transcript = msg.channel?.alternatives?.[0]?.transcript ?? ''
            if (msg.is_final) {
              if (transcript) finalText = (finalText + ' ' + transcript).trim()
              interimText = ''
            } else {
              interimText = transcript
            }
            emit()
          }
        }

        ws.onerror = () => {
          if (!closedByUs) onError(new Error('Deepgram WebSocket error'))
          if (ws.readyState === WebSocket.CONNECTING) {
            reject(new Error('Deepgram connection failed'))
          }
        }

        ws.onclose = () => {
          if (stopResolve) {
            stopResolve((finalText + ' ' + interimText).trim())
            stopResolve = null
          } else if (!closedByUs) {
            onError(new Error('Deepgram connection closed unexpectedly'))
          }
        }

        const session: SttSession = {
          sendPcm(chunk) {
            if (ws.readyState === WebSocket.OPEN) ws.send(chunk)
            else if (ws.readyState === WebSocket.CONNECTING) pending.push(chunk)
          },
          stop() {
            return new Promise<string>(res => {
              closedByUs = true
              stopResolve = res
              if (ws.readyState === WebSocket.OPEN) {
                // CloseStream tells Deepgram to flush remaining final results,
                // then it closes the socket.
                ws.send(JSON.stringify({ type: 'CloseStream' }))
                // Safety net if the server never closes.
                setTimeout(() => {
                  if (stopResolve) {
                    stopResolve((finalText + ' ' + interimText).trim())
                    stopResolve = null
                    try {
                      ws.close()
                    } catch {
                      /* already closed */
                    }
                  }
                }, 3000)
              } else {
                res((finalText + ' ' + interimText).trim())
                stopResolve = null
              }
            })
          },
          abort() {
            closedByUs = true
            stopResolve = null
            try {
              ws.close()
            } catch {
              /* already closed */
            }
          },
        }
      })
    },
  }
}
