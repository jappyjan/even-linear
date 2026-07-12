// Pluggable speech-to-text interface. Providers receive raw PCM from the
// glasses mic (s16le, 16 kHz, mono) and emit full-transcript snapshots.

export interface SttSnapshot {
  /** Text the provider is confident about. */
  finalText: string
  /** Unstable tail that may still change. */
  interimText: string
}

export interface SttSession {
  sendPcm(chunk: Uint8Array): void
  /** Finish the stream and resolve with the final transcript. */
  stop(): Promise<string>
  /** Tear down immediately, discarding results. */
  abort(): void
}

export interface SttEngine {
  start(
    onSnapshot: (snap: SttSnapshot) => void,
    onError: (err: unknown) => void,
  ): Promise<SttSession>
}
