// A message of Claude's that the person tapped: its first words, the tapback on it now,
// and the one Claude was last told about. The two differ until Claude hears of the change.
// `isSummary`: the app showed a summary of the message, so the words are not Claude's own.
export type Tap = { id: string; quote: string; now: string | null; told: string | null; isSummary?: boolean }

// A message delivered while Claude worked: its row's id, and the text Claude was handed.
export type Queued = { id: string; text: string; isPerson: boolean }

declare module 'claude-code' {
  interface PluginState {
    tapbacks: {
      // One member per message, so a tap redraws that message alone.
      onReply: StateFamily<string | null>
      onPrompt: StateFamily<string | null>
      onSeen: StateFamily<boolean | null>
      taps: Tap[]
      lastPrompt: string | null
      // Messages that reached Claude mid-task since then, newest last.
      queued: Queued[]
    }
  }
}
