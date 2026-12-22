# Tapbacks

An experimental Claude Code plugin. Point at a paragraph of Claude's and tap 👍, 👎, 💯, 💡, 🤷 or 😤. Claude gets it with its next step, without being interrupted.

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

## What a tap does

- **While Claude works:** one short line is added to the result of its next tool call.
- **While Claude is idle:** the line goes along with your next message.
- **👍** tells Claude to keep going this way. The line says it isn't an approval, and it never answers a permission prompt.
- **👎** tells Claude to reconsider and adjust.
- **💯** tells Claude that was exactly right, so do more like it. It's a stronger 👍, and isn't an approval either.
- **💡** tells Claude it's a great idea to build on. Like 👍, it isn't an approval.
- **🤷** tells Claude it confused you, so it should explain more simply.
- **😤** tells Claude you're frustrated, so it should change its approach.
- **Each paragraph** takes its own tap. A list, a table or a code block counts as one, and a heading goes with what follows it.
- **Tap again** to take it back. If Claude already heard about it, it's told that you took it back.

This is what Claude reads:

> User tapback, don't mention it: 👎 on "I will rewrite the whole file now.": reconsider and adjust.

## Privacy and security

- The plugin makes no network connections, opens no files and runs no commands.
- The line above, with up to 40 characters of Claude's own message, becomes part of the conversation. It's sent to Claude and saved in the transcript like your messages.
- It isn't sent to Anthropic as thumbs up or thumbs down feedback.
- To deliver a tap, the plugin runs whenever Claude uses a tool or you send a message. It adds its line and changes nothing else. The short notes option below, when it's on, also adds one instruction for Claude.
- All the code is in [hooks/register.tsx](hooks/register.tsx).

## Short notes

**Keep Claude's notes short enough to tap** is off by default. The desktop app replaces longer notes between Claude's steps with summaries that can't be tapped. When it's on, the plugin asks Claude to keep each one under 180 characters and save longer explanations for its final reply. Claude may not always stick to it. The instruction is part of every request, so it uses a few tokens. It isn't used in the terminal.

## Claude's reactions

**Let Claude react to your messages** is off by default. When it's on, Claude gets a small tool for putting 👍, 👎, ❤️, 😂, 🎉 or 🚀 on your latest message. Claude is asked to send one instead of a reply when that says it all, and can also send one alongside a reply. The tool's description is part of every request, so it uses a few tokens even when Claude doesn't react.

## Limits

- Works in local Claude Code sessions: the Code tab of the desktop app, and the terminal. Not in regular chats or cloud sessions.
- In the desktop app, the short summaries shown between Claude's steps can't be tapped. The app doesn't let plugins draw on them.
- Marks last for the session and aren't saved to disk by the plugin.

## Credit

Based on [reactions](https://github.com/ohjohnnyoh/claude-mods) by ohjohnnyoh. MIT license, see [LICENSE](LICENSE).
