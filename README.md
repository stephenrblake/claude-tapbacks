# Tapbacks

A more natural, efficient and fun way to work with Claude, with fewer words on both sides. React to its messages as intuitively as you would when texting a friend, or messaging your coworkers in Slack or Teams. Point at a message, tap an emoji, and Claude takes the hint, even in the middle of a task.

👍 👎 💯 ❤️ 💡 🤷 😤

An experimental Claude Code plugin.

## Why

Say Claude is halfway through a task and you like what it's doing, or you spot something that's off. Normally you'd have to type a message to tell it. With Tapbacks, you tap 👍 or 👎 and Claude keeps working.

- **You already know how.** It works like reactions in any chat app.
- **It's faster than typing.** Most of the time, "yes, like that" or "not that" is all you wanted to say.
- **Claude keeps working.** It sees your tap at its next step and carries on from there.
- **Claude knows what you tapped.** It's told which message you meant.
- **Claude can do it too.** Turn on [its reactions](#options), and it can send you a 👍 instead of a paragraph that says "agreed".

## Install

In Claude Code, type this in the message box:

```
/plugin install tapbacks --marketplace stephenrblake/claude-tapbacks
```

Or in a terminal:

```
claude plugin install tapbacks --marketplace stephenrblake/claude-tapbacks
```

Then start a new chat, or type `/reload-plugins`. To turn it off or remove it, use the plugin manager in Claude Code. Nothing else depends on it.

It has been tested in the desktop app on Windows.

## How to use them

However comes naturally. There's nothing to learn: tap what you'd send a friend, and Claude works out what you meant from the message and the moment. The same 🤷 can say "you lost me" after a long explanation and "either is fine" after a choice.

If you'd like some ideas:

| Tap | A moment for it |
| --- | --- |
| 👍 | Claude says "I'll fix the test first, then the bug." That's the order you wanted. |
| 👎 | Claude says "I'll rewrite the whole file." You only wanted one function changed. |
| 💯 | After three long answers, Claude gives you two clear sentences. |
| ❤️ | The design finally looks the way you pictured it. |
| 💡 | Claude mentions in passing that the same fix could cover two other pages. |
| 🤷 | Claude explains a caching problem, and you're lost by the second line. |
| 😤 | Claude tries the same fix for the third time. |

Two things help:

- **Tap early.** A 👎 on a plan saves more time than a 👎 on the finished work.
- **Use words when the reason matters.** 👎 says something is off, but not what.

A tap is never a yes: it doesn't approve anything or answer a permission prompt.

## How Claude uses them

Claude can use a tap in three ways:

- **Right away.** It adjusts what it's doing. After a 👎 on a plan, it can rethink the plan before building it.
- **For the rest of the chat.** A few taps start to show what you like. If the short answers keep getting 💯, Claude has a reason to stay short. One tap is only a hint, so a stray one shouldn't change much.
- **In later chats, if you say yes.** Sometimes a tap points to something worth keeping. Claude may then ask, "May I add 'prefers short answers with the result first' to my notes?" It's told to ask before saving, so you can see what it understood and correct it. This needs a Claude that has memory turned on.

### When Claude asks what you meant

Most taps get no question. Claude is told to ask only when it can't tell what you meant **and** the answer would change its work. It should be one quick question with choices, after it finishes what it's doing.

- **Worth asking:** Claude's message offered two designs and you tapped 👍. "Which one did you like: A, B or both?"
- **Not worth asking:** a 👍 on "Tests pass", a ❤️ on a joke, or a tap that's clearly just for fun.

These are instructions, not guarantees. Claude may sometimes ask when it didn't need to, or guess when it should have asked.

## How it works

- **While Claude works,** one short line is added to the result of its next tool call.
- **During a long command,** 👎 and 😤 don't wait for it to finish. If it's still running two seconds after your tap, the plugin ends Claude's current step, the command carries on in the background, and Claude reads your tap and continues. This only happens when a command is all that's running, never during an edit or a permission prompt. The other emojis wait their turn.
- **Once Claude has your tap,** a small "seen" appears next to it.
- **While Claude is idle,** the line goes along with your next message. A tap by itself doesn't start Claude.
- **Each message** takes one tap. Claude's updates between steps count as messages of their own.
- **Tap again** to take it back. If Claude already heard about it, it's told that you took it back.

This is what Claude reads:

> User tapback: 👎 on "I will rewrite the whole file now.". Read it as a person would, in context, with no need to mention it. It's a hint, never an approval, and a pattern says more than one tap. Most taps need no question. Only if you can't tell what this one meant and it would change your work, ask one quick question with choices when you're done. If it points to a lesson worth keeping, ask before adding it to memory.

The plugin itself doesn't save anything to Claude's memory.

## Options

Both are off by default. Each adds a little text to every request, so it uses a few tokens.

- **Keep Claude's notes short enough to tap.** The desktop app replaces longer notes between Claude's steps with summaries that don't show the buttons. This asks Claude to keep each note under 180 characters and save longer explanations for its final reply. Claude may not always stick to it. It isn't used in the terminal.
- **Let Claude react to your messages.** Claude gets a small tool for putting 👍, 👎, ❤️, 😂, 🎉 or 🚀 on your latest message. It's asked to send one instead of a reply when that says it all, and it can also send one alongside a reply.

## Privacy and security

- The plugin makes no network connections, opens no files and runs no commands.
- The line above, with up to 40 characters of Claude's own message, becomes part of the conversation. It's sent to Claude and saved in the transcript like your messages.
- It isn't sent to Anthropic as thumbs up or thumbs down feedback.
- To deliver a tap, the plugin runs whenever Claude uses a tool or you send a message. It adds its line, and a 👎 or 😤 can end the current step as described above. It changes nothing else. The short notes option, when it's on, also adds one instruction for Claude.
- All the code is in [hooks/register.tsx](hooks/register.tsx).

## Limits

- Works in local Claude Code sessions: the Code tab of the desktop app, and the terminal. Not in regular chats or cloud sessions.
- The desktop app doesn't let plugins put buttons on the short summaries it shows between Claude's steps.
- Marks last for the session and aren't saved to disk by the plugin.

## Credit

Based on [reactions](https://github.com/ohjohnnyoh/claude-mods) by ohjohnnyoh. MIT license, see [LICENSE](LICENSE).
