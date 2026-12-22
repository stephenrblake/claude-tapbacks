// Tapbacks: 👍 👎 💯 💡 🤷 😤 on Claude's messages, and optionally Claude's emoji on yours.
//
// A tap never interrupts Claude. While Claude works, one short line rides on the result of
// its next tool call; otherwise it goes beside the person's next message. Nothing is sent
// when nothing was tapped. The plugin has no network, file or command access, and keeps
// its state in the session only.
//
// Based on "reactions" by ohjohnnyoh (MIT): https://github.com/ohjohnnyoh/claude-mods
import { atom, memberOf, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Queued, Tap } from '../types'

type Engine = Parameters<Hook<'prompt.submit'>>[0]

const CHOICES = ['👍', '👎', '💯', '💡', '🤷', '😤']
const MEANING: Record<string, string> = {
  '👍': 'keep going this way (not an approval)',
  '👎': 'reconsider and adjust',
  '💯': 'exactly right, do more like this (not an approval)',
  '💡': 'great idea, build on it (not an approval)',
  '🤷': 'it confused them, explain it more simply',
  '😤': 'they are frustrated, stop repeating what is not working and change approach',
}
const CLAUDES = ['👍', '👎', '❤️', '😂', '🎉', '🚀']
const TOOL = 'mcp__tapbacks__react'
// Prompts a person typed: in the terminal, in the desktop app, through Remote Control.
const PERSON = new Set(['composer', 'sdk', 'bridge'])
const KEPT = 50
const QUOTE = 40

// The desktop app rewords longer notes between steps into summaries, which no plugin can draw
// on. About 200 characters was the limit when measured, so this asks for a little less.
const SHORT_NOTES = {
  id: 'tapbacks:short-notes',
  text: 'Keep each note you write between tool calls to one or two plain sentences, under 180 characters in total. Put longer explanations in your final reply, which has no such limit.',
  scope: 'session',
} as const

const onReply = atom({ plugin: 'tapbacks', key: 'onReply' } as const, null as string | null)
const onPrompt = atom({ plugin: 'tapbacks', key: 'onPrompt' } as const, null as string | null)
const taps = atom({ plugin: 'tapbacks', key: 'taps' } as const, [] as Tap[])
const lastPrompt = atom({ plugin: 'tapbacks', key: 'lastPrompt' } as const, null as string | null)
const queued = atom({ plugin: 'tapbacks', key: 'queued' } as const, [] as Queued[])

const isPerson = (origin: unknown) => PERSON.has(String((origin as { kind?: unknown } | null)?.kind))

// The message's first words, so Claude knows which one was tapped.
const quoteOf = (text: string) => {
  const line = Array.from(text.replace(/["`*#<>]/g, '').replace(/\s+/g, ' ').trim())
  return line.length > QUOTE ? `${line.slice(0, QUOTE).join('').trim()}…` : line.join('')
}

const LIST = /^\s*(?:[-*+]|\d+[.)])\s/
const HEADING = /^(?:#{1,6} .*|-{3,}|\*{3,})$/

// The message's paragraphs. A list, a table or a code block stays whole, and a heading goes
// with what follows it. Links and tags that reach across paragraphs keep the message whole.
export function partsOf(text: string): string[] {
  if (/^ {0,3}(?:\[[^\]]+\]:|<)/m.test(text)) return [text]
  const blocks: string[] = []
  let fence = ''
  let isNew = true
  for (const line of text.trim().split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? ''
    if (!fence && !line.trim()) {
      isNew = true
      continue
    }
    const last = blocks.at(-1)
    const isJoined =
      last !== undefined &&
      (!isNew || /^(?: {2,}|\t)/.test(line) || HEADING.test(last) || (LIST.test(line) && LIST.test(last)))
    if (isJoined) blocks[blocks.length - 1] = `${last}${isNew ? '\n\n' : '\n'}${line}`
    else blocks.push(line)
    isNew = false
    if (!fence) fence = mark
    else if (mark.startsWith(fence) && line.trim() === mark) fence = ''
  }
  return blocks.length ? blocks : [text]
}

// Room for the buttons after the last word: blanks that never break, so a full last line
// wraps its last word instead of having it covered. The joiner keeps them from being trimmed.
const ROOM = `${'\u00a0'.repeat(CHOICES.length * 9)}\u2060`

// Null where blanks would not be plain text: a table, code, math, a rule, HTML or a link's address.
export function withRoom(text: string): string | null {
  const body = text.trimEnd()
  const last = body.split('\n').pop() ?? ''
  const fences = body.match(/^\s*(?:`{3,}|~{3,})/gm)?.length ?? 0
  if (fences % 2 === 1 || /^\s*(?:\||`{3,}|~{3,}|\$\$|<|\[[^\]]+\]:|[-*_=]{3,}\s*$)|\|\s*$/.test(last)) return null
  return `${body}${ROOM}`
}

const nameOf = (tap: Tap) => `${tap.isSummary ? 'the summary of your update ' : ''}"${tap.quote}"`

const lineFor = (due: readonly Tap[]) =>
  `User tapback, don't mention it: ${due
    .map(tap => (tap.now ? `${tap.now} on ${nameOf(tap)}: ${MEANING[tap.now]}` : `took back ${tap.told} on ${nameOf(tap)}`))
    .join('; ')}.`

async function tapped($: Engine, id: string, text: string, emoji: string, isSummary: boolean) {
  let now = null as string | null
  await update($, memberOf(onReply, { requestId: id }), current => (now = current === emoji ? null : emoji))
  await update($, taps, list => {
    const told = list.find(tap => tap.id === id)?.told ?? null
    return [...list.filter(tap => tap.id !== id), { id, quote: quoteOf(text), now, told, isSummary }].slice(-KEPT)
  })
}

// Takes the taps Claude has not heard of, in one write, so parallel calls never both send one.
async function takeDue($: Engine) {
  if (!(await read($, taps)).some(tap => tap.now !== tap.told)) return []
  let due = [] as Tap[]
  await update($, taps, list => {
    due = list.filter(tap => tap.now !== tap.told)
    return list.map(tap => ({ ...tap, told: tap.now }))
  })
  return due
}

// The message that was to carry them never went out: they are due again.
async function giveBack($: Engine, due: readonly Tap[]) {
  if (due.length === 0) return
  await update($, taps, list => list.map(tap => ({ ...tap, told: (due.find(one => one.id === tap.id) ?? tap).told })))
}

// The person's messages on screen, by row, oldest drawn first. Redrawing fills it again.
const drawn = new Map<string, string>()
const typed = new Set<string>()

// The row of the person's latest message. One sent mid-task is drawn under an id the plugin
// is never told, so it is found by its text, leaving out rows known to be other messages.
async function latestRow($: Engine) {
  for (const one of [...(await read($, queued))].reverse()) {
    if (drawn.has(one.id)) return one.id
    const row = [...drawn].reverse().find(([id, text]) => !typed.has(id) && `\n${one.text}\n`.includes(`\n${text}\n`))
    if (row) return row[0]
    if (one.isPerson) return null
  }
  return read($, lastPrompt)
}

// Puts Claude's emoji on the person's latest message.
async function place($: Engine, e: { agentId?: string }): Promise<{ deny: string } | { result: string }> {
  const emoji = (e as { emoji?: unknown }).emoji
  if (e.agentId !== undefined || typeof emoji !== 'string' || !CLAUDES.includes(emoji)) return { deny: 'Not available.' }
  const row = await latestRow($)
  if (!row) return { deny: 'Not shown: could not find that message on screen.' }
  await update($, memberOf(onPrompt, { requestId: row }), () => emoji)
  return { result: 'ok' }
}

const isWholeReply = (e: unknown) => (e as { only?: unknown }).only === true

export const register: Register = (on, options) => {
  // While Claude works. Only the main conversation's own calls carry a tapback: a
  // subagent's, or another plugin's, would tell someone else.
  on('tool.call', async ($, e, next) => {
    if (e.tool === TOOL || e.agentId !== undefined || next.origin.plugin !== 'engine') return next(e)
    const ran = await next(e)
    if (ran.deny !== undefined || next.signal.aborted) return ran
    const due = await takeDue($)
    return due.length ? { ...ran, context: [...(ran.context ?? []), lineFor(due)] } : ran
  }).catch(($, e, next) => next(e))

  // Between turns. A failure here must never hold the person's message back.
  on('prompt.submit', async ($, e, next) => {
    if (!isPerson(e.origin) || e.turnId !== undefined || e.command !== undefined) return next(e)
    const due = await takeDue($)
    if (due.length === 0) return next(e)
    const ran = await next({ ...e, context: [...(e.context ?? []), lineFor(due)] })
    if (ran.drop !== undefined || next.signal.aborted) await giveBack($, due)
    return ran
  }).catch(($, e, next) => next(e))

  // The buttons show while the pointer is on a paragraph; a chosen one stays under it,
  // with the others beside it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const { requestId, props } = e
    if (!props.text.trim()) return next(e)
    const isSummary = props.isSummary === true
    const { Box, Button } = $.ui.resolve(e)
    const parts = isSummary ? [props.text] : partsOf(props.text)
    const drawnParts = []
    for (const [at, text] of parts.entries()) {
      // The first keeps the message's own id, so a tap holds while the message grows.
      const id = at === 0 ? requestId : `${requestId}#${at}`
      const given = await read($, memberOf(onReply, { requestId: id }))
      // The app draws each part itself, so its font and links are the app's own.
      const roomy = withRoom(text)
      const own = await next({ ...e, props: { ...props, text: roomy ?? text } })
      // Under a table or code there is a strip for the buttons instead.
      const strip = roomy === null && !given ? 1 : 0
      // The app's own spacing: half a line between paragraphs, a line after a list or before a heading.
      const isWide = e.surface === 'desktop' && (/^#{1,6} /.test(text) || LIST.test(parts[at - 1]?.split('\n').pop() ?? ''))
      const choice = (emoji: string) => (
        <Button key={`tap-${id}-${emoji}`} label={emoji} plain onPress={() => tapped($, id, text, emoji, isSummary)} />
      )
      drawnParts.push(
        <Box key={`tapbacks-${id}`} flexDirection="column" marginTop={at === 0 ? 0 : isWide ? 2 : 1} paddingBottom={strip}>
          {own}
          {given ? (
            <Box flexDirection="row" gap={0}>
              <Button key={`given-${id}`} label={given} plain onPress={() => tapped($, id, text, given, isSummary)} />
              <Box display="none" hover={{ display: 'flex' }} flexDirection="row" gap={0}>
                {CHOICES.filter(emoji => emoji !== given).map(choice)}
              </Box>
            </Box>
          ) : (
            <Box position="absolute" bottom={0} right={0} display="none" hover={{ display: 'flex' }} flexDirection="row" gap={0}>
              {CHOICES.map(choice)}
            </Box>
          )}
        </Box>,
      )
    }
    return drawnParts.length === 1 ? drawnParts[0]! : <Box flexDirection="column">{drawnParts}</Box>
  })

  // Asks Claude for notes short enough to be shown as written, and so to take a tap.
  if (options.shortNotes === true) {
    on('prompt.compose', async ($, e, next) => {
      const made = await next(e)
      if (e.surfaces.includes('terminal') || e.traits.includes('bare') || e.traits.includes('teammate')) return made
      return { ...made, sections: [...made.sections, SHORT_NOTES] }
    }).catch(($, e, next) => next(e))
  }

  // Everything below is Claude's side, and none of it exists while the option is off.
  if (options.claudeReacts !== true) return

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'react',
      description: "Put one emoji on the user's latest message, like a tapback. If it says all you would say (you agree, got it, thanks, funny), send it instead of a reply, with only: true, and call no other tool with it. It can also go alongside a reply, for one part of a message. Never let it stand in for an answer, a result, a problem or a question.",
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          emoji: { type: 'string', enum: CLAUDES },
          only: { type: 'boolean', description: 'The emoji is your whole reply. Ends your turn.' },
        },
        required: ['emoji'],
        additionalProperties: false,
      },
    })
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: TOOL }, async ($, e, next) => (isWholeReply(e) ? next(e) : place($, e))).catch(() => ({ deny: 'Not available.' }))

  // Only an answer given here can end the turn. Without that, a turn with an emoji and no
  // words gets Claude asked for a visible reply. If the emoji can't be shown, the turn goes on.
  on('tool.run', { tool: TOOL }, async ($, e) => {
    const done = await place($, e)
    return 'result' in done && isWholeReply(e) ? { ...done, isEnd: true } : done
  }).catch(() => ({ deny: 'Not available.' }))

  // Which row holds the person's latest message, typed while idle or mid-task.
  on('session.append', async ($, e, next) => {
    const kept = await next(e)
    if (kept.deny !== undefined || e.agentId !== undefined) return kept
    const isTyped = e.door === 'prompt' && e.message.type === 'user' && isPerson(e.origin)
    const isQueued = e.message.type === 'attachment' && e.message.name === 'queued_command'
    if (isTyped) {
      typed.add(e.uuid)
      await update($, lastPrompt, () => e.uuid)
      await update($, queued, () => [])
    } else if (isQueued) {
      const text = e.message.content.map(block => ('text' in block ? String(block.text) : '')).join('\n')
      await update($, queued, list => [...list, { id: e.uuid, text, isPerson: isPerson(e.origin) }].slice(-5))
    }
    return kept
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const own = await next(e)
    const text = e.props.text.trim()
    if (text && !e.props.task && !e.props.from && !drawn.has(e.requestId)) {
      drawn.set(e.requestId, text)
      if (drawn.size > 200) drawn.delete([...drawn.keys()][0]!)
    }
    const emoji = await read($, memberOf(onPrompt, e))
    if (!emoji) return own
    const { Box, Text } = $.ui.resolve(e)
    // On the desktop it hangs over the bubble's bottom right corner: below the bubble the
    // app keeps a row for its own buttons, about one and a half lines tall. The terminal
    // has no such row, so there it goes on a line of its own.
    const spot = e.surface === 'desktop' ? ({ position: 'absolute', bottom: 1, right: 0.5 } as const) : ({ alignSelf: 'flex-end' } as const)
    return (
      <Box key={`tapbacks-${e.requestId}`} flexDirection="column">
        {own}
        <Box {...spot}>
          <Text>{emoji}</Text>
        </Box>
      </Box>
    )
  })
}
