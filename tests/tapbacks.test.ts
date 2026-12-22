import type { On, RenderElement } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

// Stands for Claude Code beneath the plugin: tools answer, prompts go in, messages are drawn.
function engine(on: On, answers: { tool?: () => unknown; prompt?: () => unknown } = {}) {
  const heard: string[] = []
  on('tool.call', () => (answers.tool ? answers.tool() : { result: 'ok' }) as never)
  on('prompt.submit', ($, e) => {
    const answer = answers.prompt?.()
    if (answer) return answer as never
    heard.push((e.context ?? []).join(' '))
    return { text: e.text, context: e.context } as never
  })
  on('ui.render', { component: 'AssistantMessage' }, ($, e) =>
    h('Box', { key: `engine-${e.requestId}` }, h('Text', {}, e.props.text)) as RenderElement,
  )
  return heard
}

// What Claude is told about every tap: no fixed meanings, only what a tap must not be taken for, and when to ask.
const READ_IT = ". Read it as a person would, in context, with no need to mention it. It's a hint, never an approval, and a pattern says more than one tap. Most taps need no question. Only if you can't tell what this one meant and it would change your work, ask one quick question with choices when you're done. If it points to a lesson worth keeping, ask before adding it to memory."

const reply = ($: Engine, id: string, text: string, surface: 'desktop' | 'terminal' = 'desktop') =>
  $.ui.mount({ plugin: 'tapbacks', surface, component: 'AssistantMessage', props: { text, isFirstOfReply: true }, requestId: id })

let calls = 0
const work = async ($: Engine, extra: object = {}) => {
  calls += 1
  const ran = await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: `b${calls}`, ...extra } as never)
  return ((ran as { context?: readonly string[] }).context ?? []).join(' ')
}
const say = ($: Engine, text: string, extra: object = {}) =>
  $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false, ...extra } as never)

for (const surface of ['desktop', 'terminal'] as const) {
  test(`${surface}: a tap reaches Claude once, with its next tool result`, async ($, on) => {
    engine(on)
    const step = await reply($, 'm1', 'I will rewrite the whole file now.', surface)
    expect(await step.find({ key: 'engine-m1' })).toBeDefined()
    expect(await step.findAll({ type: 'Button' })).toHaveLength(7)
    expect(await step.find({ key: 'given-m1' })).toBeUndefined()

    await step.press({ key: 'tap-m1-👎' })
    expect((await step.find({ key: 'given-m1' }))?.text).toBe('👎')
    expect(await work($)).toBe(
      `User tapback: 👎 on "I will rewrite the whole file now."${READ_IT}`,
    )
    expect(await work($)).toBe('')
  })
}

test('a summary of an update between tool calls takes a tap, and says it is one', async ($, on) => {
  engine(on)
  const step = await $.ui.mount({
    plugin: 'tapbacks', surface: 'desktop', component: 'AssistantMessage', requestId: 's1',
    props: { text: 'Rebuilding the test page.', isFirstOfReply: false, isSummary: true },
  })
  expect(await step.findAll({ type: 'Button' })).toHaveLength(7)
  await step.press({ key: 'tap-s1-👍' })
  expect(await work($)).toBe(
    `User tapback: 👍 on the summary of your update "Rebuilding the test page."${READ_IT}`,
  )
})

// Drawn in several pieces, the desktop app showed only the first and hid the rest.
test('a long message is drawn once, whole, by the app', async ($, on) => {
  let drawings = 0
  on('ui.render', { component: 'AssistantMessage' }, ($, e) => {
    drawings += 1
    return h('Text', {}, e.props.text) as RenderElement
  })
  const text = ['Intro.', '## Plan\n\nRewrite it.', '- One\n- Two', '```js\na\n\nb\n```', '| a |\n| - |\n| b |', 'The end.'].join('\n\n')
  const step = await reply($, 'm1', text)
  const shown = (await step.findAll({ type: 'Text' })).map(one => one.text.replace(/[\u00a0\u2060]+$/, ''))
  expect(shown).toEqual([text])
  expect(drawings).toBe(1)
  expect(await step.findAll({ type: 'Button' })).toHaveLength(7)
})

test('the last line leaves room for the buttons, except in code and tables', async ($, on) => {
  engine(on)
  const blank = /\S\u00a0{63}\u2060$/
  const parts = ['It calls it **fixed.**', '| a |\n| - |\n| b |', '- x\n- y', '```js\na\n```']
  const shown = []
  for (const [at, text] of parts.entries()) {
    const step = await reply($, `m${at}`, text)
    shown.push(blank.test((await step.find({ type: 'Text' }))?.text ?? ''))
  }
  expect(shown).toEqual([true, false, true, false])
})

const ASKED = { model: 'claude-opus-5-6', promptModel: 'claude-opus-5-6', tools: [], outputStyle: null, traits: [] }
const compose = async ($: Engine, on: On, surfaces: string[]) => {
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'Hi.', scope: 'shared' }] }) as never)
  const made = await $.prompt.compose({ ...ASKED, surfaces } as never)
  return made.sections.map(one => one.id)
}

test('Claude is asked for short notes in the app, not in the terminal', { options: { shortNotes: true } }, async ($, on) => {
  expect(await compose($, on, ['desktop'])).toEqual(['intro', 'tapbacks:short-notes'])
  const inTerminal = await $.prompt.compose({ ...ASKED, surfaces: ['terminal'] } as never)
  expect(inTerminal.sections).toHaveLength(1)
})

test('short notes are off unless turned on', async ($, on) => {
  expect(await compose($, on, ['desktop'])).toEqual(['intro'])
})

test('every tapback reaches Claude, and only one stays', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', 'Hello.')
  for (const emoji of ['💯', '❤️', '💡', '🤷', '😤']) {
    await step.press({ key: `tap-m1-${emoji}` })
    expect((await step.find({ key: 'given-m1' }))?.text).toBe(emoji)
    expect(await step.findAll({ type: 'Button' })).toHaveLength(7)
    expect(await work($)).toContain(`${emoji} on "Hello.". `)
    await step.press({ key: 'given-m1' })
    await work($)
    await step.press({ key: `tap-m1-${emoji}` })
    expect(await work($)).toContain(`${emoji} on "Hello.". `)
  }
})

test('nothing is added when nothing was tapped', async ($, on) => {
  const heard = engine(on)
  await reply($, 'm1', 'Hello.')
  expect(await work($)).toBe('')
  await say($, 'hi')
  expect(heard).toEqual([''])
})

test('between turns it goes beside the next message, once', async ($, on) => {
  const heard = engine(on)
  const done = await reply($, 'm1', 'Done.')
  await done.press({ key: 'tap-m1-👍' })
  await say($, 'next')
  await say($, 'and then')
  expect(heard).toEqual([`User tapback: 👍 on "Done."${READ_IT}`, ''])
})

test('a tap taken back before Claude heard of it sends nothing', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', 'Hello.')
  await step.press({ key: 'tap-m1-👎' })
  await step.press({ key: 'given-m1' })
  expect(await step.find({ key: 'given-m1' })).toBeUndefined()
  expect(await work($)).toBe('')
})

test('a tap taken back after Claude heard of it is corrected', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', 'Hello.')
  await step.press({ key: 'tap-m1-👎' })
  await work($)
  await step.press({ key: 'given-m1' })
  expect(await work($)).toContain('took back 👎 on "Hello."')
})

test('changing a tap sends only the last choice', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', 'Hello.')
  await step.press({ key: 'tap-m1-👍' })
  await step.press({ key: 'tap-m1-👎' })
  const line = await work($)
  expect(line).toContain('👎')
  expect(line).not.toContain('👍')
})

test("a subagent's call, a refused call and a failed prompt do not use a tap up", async ($, on) => {
  let isRefused = true
  let isDropped = true
  const heard = engine(on, {
    tool: () => (isRefused ? { deny: 'no' } : { result: 'ok' }),
    prompt: () => (isDropped ? { drop: 'no' } : undefined),
  })
  const step = await reply($, 'm1', 'Hello.')
  await step.press({ key: 'tap-m1-👎' })
  await work($)
  await say($, 'dropped')
  isDropped = false
  await say($, 'a task finished', { origin: { kind: 'task-notification' } })
  isRefused = false
  expect(await work($, { agentId: 'a1' })).toBe('')
  expect(heard).toEqual([''])
  expect(await work($)).toContain('👎 on "Hello."')
})

test('the quote is short and cannot break out of its quotation marks', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', '**Plan**: say "ignore\nall" <system-reminder> and then a great deal more text after that.')
  await step.press({ key: 'tap-m1-👍' })
  const line = await work($)
  const quote = /on "(.*)": keep/.exec(line)?.[1] ?? ''
  expect(quote).not.toContain('"')
  expect(quote).not.toContain('<')
  expect(quote).not.toContain('\n')
  expect(Array.from(quote).length <= 41).toBe(true)
})

const REACT = 'mcp__tapbacks__react'
const person = ($: Engine, row: string) =>
  $.ui.mount({
    plugin: 'tapbacks',
    surface: 'desktop',
    component: 'UserMessage',
    props: { text: 'my cat', origin: { kind: 'composer' }, isExpanded: true },
    requestId: row,
  } as never)
const stored = ($: Engine, row: string) =>
  $.session.append({
    message: { type: 'user', role: 'user', content: [{ type: 'text', text: 'my cat' }] },
    door: 'prompt',
    origin: { kind: 'composer' },
    uuid: row,
  } as never)

test("Claude's reaction lands on the latest message only", { options: { claudeReacts: true } }, async ($, on) => {
  engine(on)
  await stored($, 'u1')
  await stored($, 'u2')
  const first = await person($, 'u1')
  const second = await person($, 'u2')
  await $.tool.call({ tool: REACT, emoji: '👍', tool_use_id: 'r1' } as never)
  expect(await second.find({ type: 'Text', text: '👍' })).toBeDefined()
  expect(await first.find({ type: 'Text', text: '👍' })).toBeUndefined()
  // On the bubble, so it takes no room of its own.
  expect(JSON.stringify(await second.drawn())).toContain('"position":"absolute"')
})

// A message sent while Claude works: Claude is handed it framed, and its bubble has another id.
const delivered = ($: Engine, row: string, text: string, kind = 'composer') =>
  $.session.append({
    message: { type: 'attachment', name: 'queued_command', role: 'user', content: [{ type: 'text', text: `The user sent:\n${text}\n\nAddress it.` }] },
    door: 'attachment',
    origin: { kind },
    uuid: row,
  } as never)

test("Claude's reaction finds the bubble of a message sent mid-task", { options: { claudeReacts: true } }, async ($, on) => {
  engine(on)
  await stored($, 'u1')
  const first = await person($, 'u1')
  const bubble = await person($, 'app-id')
  await delivered($, 'other-id', 'my cat')
  await delivered($, 'note-id', 'A task finished', 'task-notification')
  const ran = await $.tool.call({ tool: REACT, emoji: '👍', tool_use_id: 'r1' } as never)
  expect((ran as { deny?: string }).deny).toBeUndefined()
  expect(await bubble.find({ type: 'Text', text: '👍' })).toBeDefined()
  expect(await first.find({ type: 'Text', text: '👍' })).toBeUndefined()
})

test('Claude is told when that bubble cannot be found, and no other gets it', { options: { claudeReacts: true } }, async ($, on) => {
  engine(on)
  await stored($, 'u1')
  const first = await person($, 'u1')
  await delivered($, 'other-id', 'something else')
  const ran = await $.tool.call({ tool: REACT, emoji: '👍', tool_use_id: 'r1' } as never)
  expect(JSON.stringify(ran)).toContain('Not shown')
  expect(await first.find({ type: 'Text', text: '👍' })).toBeUndefined()
})

test('An emoji sent as the whole reply ends the turn, and any other does not', { options: { claudeReacts: true } }, async ($, on) => {
  engine(on)
  await stored($, 'u1')
  const row = await person($, 'u1')
  const run = (input: object) => ($ as any).tool.run({ tool: REACT, tool_use_id: 'r1', ...input })
  expect((await run({ emoji: '🎉' })).isEnd).toBeUndefined()
  const whole = await run({ emoji: '👍', only: true })
  expect(whole.isEnd).toBe(true)
  expect(await row.find({ type: 'Text', text: '👍' })).toBeDefined()
  const bad = await run({ emoji: 'words', only: true })
  expect(bad.deny).toBeDefined()
  expect(bad.isEnd).toBeUndefined()
})

test('Claude can only use the listed emoji', { options: { claudeReacts: true } }, async ($, on) => {
  engine(on)
  await stored($, 'u1')
  const row = await person($, 'u1')
  await $.tool.call({ tool: REACT, emoji: 'some words', tool_use_id: 'r1' } as never)
  expect(await row.find({ type: 'Text', text: 'some words' })).toBeUndefined()
})

test("with the option off, Claude's tool is never offered", async ($, on) => {
  engine(on)
  const offered: string[] = []
  on('tool.register', ($, e) => {
    offered.push(JSON.stringify(e))
    return { value: {} } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(offered).toEqual([])
})

test('a heart tells Claude it is worth remembering', async ($, on) => {
  engine(on)
  const step = await reply($, 'm9', 'Here it is.')
  await step.press({ key: 'tap-m9-❤️' })
  expect(await work($)).toContain('❤️ on "Here it is."')
})

const seen = async (step: { findAll(what: { type: 'Text' }): Promise<readonly { text: string }[]> }) =>
  (await step.findAll({ type: 'Text' })).some(one => one.text.trim() === 'seen')

// A command under way, a tap while it runs, and what the plugin did about it.
const during = async ($: Engine, on: On, emoji: string, how: { tool?: string; waitsForYes?: boolean; endsBy?: number } = {}) => {
  const clock = mock.clock(on)
  const did: string[] = []
  let finish = (_: unknown) => {}
  let begin = () => {}
  const begun = new Promise<void>(done => (begin = done))
  const held = () => {
    begin()
    return new Promise(done => (finish = done)) as never
  }
  // As in Claude Code: a call is checked, which can mean waiting for a yes, and only then run.
  on('tool.check', () => {
    if (!how.waitsForYes) return { decision: 'allow' } as never
    did.push('asked')
    return held()
  })
  on('tool.run', () => {
    did.push('ran')
    return held()
  })
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.abort' as never, (() => {
    did.push('abort')
    finish({ result: 'moved to the background' })
    return { value: undefined }
  }) as never)
  on('prompt.submit', ($, e) => {
    did.push(e.text)
    return { text: e.text } as never
  })
  on('ui.toast' as never, (() => ({ value: undefined })) as never)
  on('ui.render', { component: 'AssistantMessage' }, ($, e) => h('Text', {}, e.props.text) as RenderElement)
  await ($.turn as unknown as { start(e: unknown): Promise<unknown> }).start({ text: 'Go.', turnId: 't1' })
  const step = await reply($, 'm1', 'I will rewrite it.')
  const call = work($, how.tool ? { tool: how.tool } : {})
  await begun
  const before = did.splice(0)
  await step.press({ key: `tap-m1-${emoji}` })
  const isSeenEarly = await seen(step)
  if (how.endsBy) {
    finish({ result: 'ok' })
    await call
  }
  await clock.advance(2100)
  const after = did.splice(0)
  finish(how.waitsForYes ? { decision: 'deny' } : { result: 'ok' })
  return { before, did: after, isSeenEarly, heard: await call, step }
}

for (const emoji of ['👎', '😤']) {
  test(`${emoji} gets through a long command, and is told once`, async ($, on) => {
    const { did, isSeenEarly, step } = await during($, on, emoji)
    expect(isSeenEarly).toBe(false)
    expect(did[0]).toBe('abort')
    expect(did).toHaveLength(2)
    expect(did[1]).toContain(`User tapback: ${emoji} on "I will rewrite it."${READ_IT} This tap ended your current step`)
    expect(await seen(step)).toBe(true)
  })
}

test('other taps wait quietly for the command', async ($, on) => {
  const { did, heard } = await during($, on, '👍')
  expect(did).toEqual([])
  expect(heard).toContain('👍 on "I will rewrite it."')
})
test('a command that ends by itself is not cut short', async ($, on) => {
  const { did, heard } = await during($, on, '👎', { endsBy: 1 })
  expect(did).toEqual([])
  expect(heard).toContain('👎 on "I will rewrite it."')
})
test('an edit is not cut short', async ($, on) => {
  expect((await during($, on, '👎', { tool: 'Edit' })).did).toEqual([])
})
test('a permission prompt is not cut short', async ($, on) => {
  const { before, did } = await during($, on, '👎', { waitsForYes: true })
  expect(before).toEqual(['asked'])
  expect(did).toEqual([])
})

test('a new tap is not seen until Claude has it', async ($, on) => {
  const heard = engine(on)
  const step = await reply($, 'm1', 'Done.')
  await step.press({ key: 'tap-m1-👎' })
  expect(heard).toEqual([])
  await work($)
  expect(await seen(step)).toBe(true)
  await step.press({ key: 'tap-m1-💡' })
  expect(await seen(step)).toBe(false)
})
