// Tapbacks: 👍 👎 💯 ❤️ 💡 🤷 😤 on Claude's messages, and optionally Claude's emoji on yours.
//
// While Claude works, one short line rides on the result of
// its next tool call; otherwise it goes beside the person's next message. 👎 and 😤
// don't wait for a long command: they end the step, the command carries on in the background,
// and Claude goes on with the tap in hand. Nothing is sent
// when nothing was tapped. The plugin has no network, file or command access, and keeps
// its state in the session only.
//
// Based on "reactions" by ohjohnnyoh (MIT): https://github.com/ohjohnnyoh/claude-mods
import { atom, memberOf, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Queued, Tap } from '../types'

type Engine = Parameters<Hook<'prompt.submit'>>[0]

const CHOICES = ['👍', '👎', '💯', '❤️', '💡', '🤷', '😤']
// No fixed meanings: people tap as they would with a friend, and Claude can read that in
// context. Only what a tap must never be taken for, and when to ask, is spelled out.
const READ_IT = "Read it as a person would, in context, with no need to mention it. It's a hint, never an approval, and a pattern says more than one tap. Most taps need no question. Only if you can't tell what this one meant and it would change your work, ask one quick question with choices when you're done. If it points to a lesson worth keeping, ask before adding it to memory."
const CLAUDES = ['👍', '👎', '❤️', '😂', '🎉', '🚀']
const TOOL = 'mcp__tapbacks__react'
// Prompts a person typed: in the terminal, in the desktop app, through Remote Control.
const PERSON = new Set(['composer', 'sdk', 'bridge'])
// The taps that lose their point by waiting: Claude may be busy with the very thing.
const URGENT = ['👎', '😤']
const PATIENCE = 2000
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
// Whether Claude has been told of the tap now on a message.
const onSeen = atom({ plugin: 'tapbacks', key: 'onSeen' } as const, null as boolean | null)
const taps = atom({ plugin: 'tapbacks', key: 'taps' } as const, [] as Tap[])
const lastPrompt = atom({ plugin: 'tapbacks', key: 'lastPrompt' } as const, null as string | null)
const queued = atom({ plugin: 'tapbacks', key: 'queued' } as const, [] as Queued[])

const isPerson = (origin: unknown) => PERSON.has(String((origin as { kind?: unknown } | null)?.kind))

// The message's first words, so Claude knows which one was tapped.
const quoteOf = (text: string) => {
  const line = Array.from(text.replace(/["`*#<>]/g, '').replace(/\s+/g, ' ').trim())
  return line.length > QUOTE ? `${line.slice(0, QUOTE).join('').trim()}…` : line.join('')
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
  `User tapback: ${due
    .map(tap => (tap.now ? `${tap.now} on ${nameOf(tap)}` : `took back ${tap.told} on ${nameOf(tap)}`))
    .join('; ')}. ${READ_IT}`

// The main conversation's running turn, its tool calls under way, and how many of those are
// commands that have really started: one still waiting for permission is not among them.
let turn = null as string | null
let calls = 0
let commands = 0

const CARRY_ON =
  'This tap ended your current step so that you could see it now. A command that was running may still be going in the background, so check on it before you start it again. Then carry on with what you were asked, taking the tap into account.'

// Only a command may be cut short, because it carries on in the background. Anything else,
// such as an edit or a permission prompt, is left alone, and the tap waits as others do.
const canCutIn = () => turn !== null && commands > 0 && commands === calls

async function cutIn($: Engine) {
  const isDue = (await read($, taps)).some(tap => tap.now !== tap.told && URGENT.includes(tap.now ?? ''))
  if (!isDue || turn === null || !canCutIn()) return
  try {
    await $.turn.abort({ turnId: turn })
  } catch {
    return
  }
  // The step is over now, so Claude must be set going again whatever happens.
  const due = await takeDue($)
  const text = due.length ? `${lineFor(due)} ${CARRY_ON}` : CARRY_ON
  const ran = await $.prompt.submit({ text }).catch(() => null)
  if (ran !== null && ran.drop === undefined) return
  await giveBack($, due)
  $.ui.toast('Claude stopped, but the tap could not be sent. Send any message to go on.')
}

// A short command is left to finish by itself.
function hurry($: Engine, emoji: string) {
  if (!URGENT.includes(emoji) || !canCutIn()) return
  $.clock.after(PATIENCE, () => cutIn($))
  $.ui.toast(`${emoji} Getting Claude's attention`)
}

// Drawing only: a failure here must not lose or repeat a tap.
const markSeen = ($: Engine, list: readonly Tap[], isSeen: boolean) =>
  Promise.all(list.map(tap => update($, memberOf(onSeen, { requestId: tap.id }), () => isSeen))).catch(() => undefined)

async function tapped($: Engine, id: string, text: string, emoji: string, isSummary: boolean) {
  let now = null as string | null
  await update($, memberOf(onSeen, { requestId: id }), () => null)
  await update($, memberOf(onReply, { requestId: id }), current => (now = current === emoji ? null : emoji))
  await update($, taps, list => {
    const told = list.find(tap => tap.id === id)?.told ?? null
    return [...list.filter(tap => tap.id !== id), { id, quote: quoteOf(text), now, told, isSummary }].slice(-KEPT)
  })
  if (now) hurry($, now)
}

// Takes the taps Claude has not heard of, in one write, so parallel calls never both send one.
async function takeDue($: Engine) {
  if (!(await read($, taps)).some(tap => tap.now !== tap.told)) return []
  let due = [] as Tap[]
  await update($, taps, list => {
    due = list.filter(tap => tap.now !== tap.told)
    return list.map(tap => ({ ...tap, told: tap.now }))
  })
  await markSeen($, due, true)
  return due
}

// The message that was to carry them never went out: they are due again.
async function giveBack($: Engine, due: readonly Tap[]) {
  if (due.length === 0) return
  await markSeen($, due, false)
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
    calls += 1
    const ran = await next(e).finally(() => (calls -= 1))
    if (ran.deny !== undefined || next.signal.aborted) return ran
    const due = await takeDue($)
    return due.length ? { ...ran, context: [...(ran.context ?? []), lineFor(due)] } : ran
  }).catch(($, e, next) => next(e))

  // Raised once a call is allowed and about to run, so never during a permission prompt.
  on('tool.run', { tool: ['Bash', 'PowerShell'] }, ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    commands += 1
    return next(e).finally(() => (commands -= 1))
  }).catch(($, e, next) => next(e))

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) turn = e.turnId
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined && e.turnId === turn) turn = null
    return next(e)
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

  // The buttons show while the pointer is on the message; a chosen one stays under it, with
  // the others beside it. The app draws the message, whole and once: drawn in several pieces,
  // the desktop app showed only the first and hid the rest.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const { requestId: id, props } = e
    const { text } = props
    if (!text.trim()) return next(e)
    const isSummary = props.isSummary === true
    const { Box, Button, Text } = $.ui.resolve(e)
    const given = await read($, memberOf(onReply, { requestId: id }))
    const isSeen = given !== null && (await read($, memberOf(onSeen, { requestId: id }))) === true
    const roomy = withRoom(text)
    const own = await next({ ...e, props: { ...props, text: roomy ?? text } })
    // Under a table or code there is a strip for the buttons instead.
    const strip = roomy === null && !given ? 1 : 0
    const choice = (emoji: string) => (
      <Button key={`tap-${id}-${emoji}`} label={emoji} plain onPress={() => tapped($, id, text, emoji, isSummary)} />
    )
    return (
      <Box key={`tapbacks-${id}`} flexDirection="column" paddingBottom={strip}>
        {own}
        {given ? (
          <Box flexDirection="row" gap={0}>
            <Button key={`given-${id}`} label={given} plain onPress={() => tapped($, id, text, given, isSummary)} />
            {isSeen ? <Text dimColor>{' seen'}</Text> : null}
            <Box display="none" hover={{ display: 'flex' }} flexDirection="row" gap={0}>
              {CHOICES.filter(emoji => emoji !== given).map(choice)}
            </Box>
          </Box>
        ) : (
          <Box position="absolute" bottom={0} right={0} display="none" hover={{ display: 'flex' }} flexDirection="row" gap={0}>
            {CHOICES.map(choice)}
          </Box>
        )}
      </Box>
    )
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
