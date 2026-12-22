import type { On, RenderElement } from 'claude-code'
import { expect, test } from 'claude-code/testing'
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
    expect(await step.findAll({ type: 'Button' })).toHaveLength(6)
    expect(await step.find({ key: 'given-m1' })).toBeUndefined()

    await step.press({ key: 'tap-m1-👎' })
    expect((await step.find({ key: 'given-m1' }))?.text).toBe('👎')
    expect(await work($)).toBe(
      'User tapback, don\'t mention it: 👎 on "I will rewrite the whole file now.": reconsider and adjust.',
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
  expect(await step.findAll({ type: 'Button' })).toHaveLength(6)
  await step.press({ key: 'tap-s1-👍' })
  expect(await work($)).toBe(
    'User tapback, don\'t mention it: 👍 on the summary of your update "Rebuilding the test page.": keep going this way (not an approval).',
  )
})

test('each paragraph of a long message takes its own tap', async ($, on) => {
  engine(on)
  const text = ['Intro.', '## Plan\n\nRewrite it.', '1. One\n\n2. Two\n\n   More on two', '```js\na\n\nb\n```', 'The end.'].join('\n\n')
  const step = await reply($, 'm1', text)
  expect(await step.findAll({ type: 'Button' })).toHaveLength(30)
  const shown = (await step.findAll({ type: 'Text' })).map(one => one.text.replace(/[\u00a0\u2060]+$/, ''))
  expect(shown).toEqual(['Intro.', '## Plan\n\nRewrite it.', '1. One\n\n2. Two\n\n   More on two', '```js\na\n\nb\n```', 'The end.'])
  await step.press({ key: 'tap-m1-👍' })
  await step.press({ key: 'tap-m1#1-👎' })
  expect((await step.find({ key: 'given-m1#1' }))?.text).toBe('👎')
  expect(await step.find({ key: 'given-m1#4' })).toBeUndefined()
  expect(await work($)).toBe(
    'User tapback, don\'t mention it: 👍 on "Intro.": keep going this way (not an approval); 👎 on "Plan Rewrite it.": reconsider and adjust.',
  )
})

test('the last line leaves room for the buttons, except in code and tables', async ($, on) => {
  engine(on)
  const blank = /\S\u00a0{54}\u2060$/
  const parts = ['It calls it **fixed.**', '| a |\n| - |\n| b |', '- x\n- y', '```js\na\n```']
  const step = await reply($, 'm1', parts.join('\n\n'))
  const shown = (await step.findAll({ type: 'Text' })).map(one => blank.test(one.text))
  expect(shown).toEqual([true, false, true, false])
  await step.press({ key: 'tap-m1-👍' })
  expect(await work($)).toContain('on "It calls it fixed."')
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

test('a message whose links reach across paragraphs stays whole', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', 'See [the page][1].\n\nMore.\n\n[1]: https://example.com')
  expect(await step.findAll({ type: 'Button' })).toHaveLength(6)
  expect(await step.find({ key: 'engine-m1' })).toBeDefined()
})

test('each tapback has its own meaning, and only one stays', async ($, on) => {
  engine(on)
  const step = await reply($, 'm1', 'Hello.')
  const meanings = { '💯': 'exactly right', '💡': 'great idea', '🤷': 'more simply', '😤': 'change approach' }
  for (const [emoji, meaning] of Object.entries(meanings)) {
    await step.press({ key: `tap-m1-${emoji}` })
    expect((await step.find({ key: 'given-m1' }))?.text).toBe(emoji)
    expect(await step.findAll({ type: 'Button' })).toHaveLength(6)
    expect(await work($)).toContain(`${emoji} on "Hello.": `)
    await step.press({ key: 'given-m1' })
    await work($)
    await step.press({ key: `tap-m1-${emoji}` })
    expect(await work($)).toContain(meaning)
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
  expect(heard).toEqual(['User tapback, don\'t mention it: 👍 on "Done.": keep going this way (not an approval).', ''])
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
