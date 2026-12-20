# Dysium 0.5.0

Plan and build apps and websites from a person's own words: the plan is kept as one map, and commands write the code from it.

It needs Node 20 or newer on the computer where the code is built.

## Claude Code, and the Claude desktop app

```bash
claude plugin marketplace add Keenium64x/dysium
```

```bash
claude plugin install dysium@dysium
```

## ChatGPT desktop and Codex

```bash
codex plugin marketplace add Keenium64x/dysium
```

```bash
codex plugin add dysium@dysium
```

ChatGPT asks once whether the plugin's hook may run. The hook tells each session which project it is in; Dysium works without it.

## On the web

- **claude.ai**: upload `dysium-claude-web.zip` (from the [latest release](https://github.com/Keenium64x/dysium/releases/latest)) as a skill. Code execution has to be on.
- **ChatGPT**: upload `dysium-chatgpt-web.zip` from the same release as a plugin.

On the web there is no folder of yours to build in, so use it to plan, and build where the code lives.

## Then

Start a new session and say what you want, in your own words: "I want an app for my bakery to take orders and see what to bake tomorrow."
