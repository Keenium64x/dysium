// Dysium as something another person installs. One source, one program, and one
// plugin folder that Claude and ChatGPT both read: each finds its own manifest
// in it, and they share the skills, the hook, the project tools and the runtime.
// Where an app can only take a skill (claude.ai, ChatGPT on the web), the same
// skill is packed with the runtime inside it.
//
// `desyium release plugins --to <folder>` writes all of it; nothing is
// published. test/ship.test.mjs installs the result from an empty home folder.

import { execFileSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { crc32, deflateRawSync } from "node:zlib"

export const ROOT = resolve(import.meta.dirname, "..")
const PLUGIN = "dysium"
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const put = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, typeof value === "string" || Buffer.isBuffer(value) ? value : `${JSON.stringify(value, null, 2)}\n`) }

// Never shipped, wherever it sits: compiled leftovers and the tests of scripts.
const left = /(?:^|\/)(?:__pycache__|\.DS_Store|test_[^/]+\.py)(?:\/|$)|\.pyc$|\.tgz$/
export function shippedFiles(root = ROOT) {
  const listed = [...readJson(join(root, "package.json")).files, "package.json"]
  return listed.flatMap((entry) => { const path = join(root, entry)
    if (!existsSync(path)) throw new Error(`package.json ships ${entry}, which is not there`)
    return statSync(path).isDirectory() ? readdirSync(path, { recursive: true }).map((name) => `${entry}/${name}`).filter((name) => statSync(join(root, name)).isFile()) : [entry]
  }).map((name) => name.replaceAll("\\", "/")).filter((name) => !left.test(name)).sort()
}

const WHAT = "Plan and build apps and websites from a person's own words: the plan is kept as one map, and commands write the code from it."
const PROMPTS = ["Plan an app for my business from what I tell you", "Plan a website from its message and build it", "Show me what is planned and what is left to build"]
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><rect width="96" height="96" rx="20" fill="#1f3a34"/><path d="M48 20v16M48 36H26v14M48 36h22v14M48 36v14" fill="none" stroke="#d9e7df" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><g fill="#f3b35b"><rect x="38" y="12" width="20" height="14" rx="4"/></g><g fill="#d9e7df"><rect x="16" y="52" width="20" height="24" rx="4"/><rect x="38" y="52" width="20" height="24" rx="4"/><rect x="60" y="52" width="20" height="24" rx="4"/></g></svg>\n`
const AGENT = "https://agent-plugins.org/schemas/1.0.0"

const where = (repo) => repo ? { homepage: `https://github.com/${repo}`, repository: `https://github.com/${repo}` } : {}
const chatgptManifest = (pkg, { hooks, repo }) => ({ $schema: `${AGENT}/plugin.schema.json`, name: PLUGIN, version: pkg.version, description: WHAT, author: { name: pkg.author }, ...where(repo), license: pkg.license, keywords: ["apps", "websites", "planning", "vue", "frappe"],
  extensions: { "com.openai": { ...(hooks ? { hooks: "./hooks/hooks.json" } : {}), onboardingSkill: "./skills/dysium/SKILL.md",
    interface: { displayName: "Dysium", shortDescription: "Plan it, then build it", longDescription: `${WHAT} It plans systems from their data and websites from their message, then makes the pages, forms, records, traces and calculations by command. It needs Node 20 or newer where the code is built.`, developerName: pkg.author, ...(repo ? { websiteURL: `https://github.com/${repo}` } : {}), category: "Developer Tools", capabilities: ["Plan a product", "Build apps and websites", "Change what was planned"], defaultPrompt: PROMPTS, brandColor: "#1F3A34", brandColorDark: "#D9E7DF", composerIcon: "./assets/icon.svg", logo: "./assets/icon.svg" } } } })

// The edit guard asks nothing outside a Dysium project, so it is cheap to carry.
const hooksFile = () => { const hook = { type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/runtime/hooks/plugin.mjs"', timeout: 60 }, edits = "Edit|Write|MultiEdit|Bash"
  return { hooks: { SessionStart: [{ hooks: [hook] }], UserPromptSubmit: [{ hooks: [hook] }], Stop: [{ hooks: [hook] }], PreToolUse: [{ matcher: edits, hooks: [hook] }], PostToolUse: [{ matcher: edits, hooks: [hook] }] } } }

const copyRuntime = (files, to) => { for (const file of files.filter((name) => !name.startsWith("skills/"))) { mkdirSync(dirname(join(to, file)), { recursive: true }); cpSync(join(ROOT, file), join(to, file)) } chmodSync(join(to, "bin/desyium.mjs"), 0o755) }
const copySkills = (files, to, only = null) => { for (const file of files.filter((name) => name.startsWith("skills/") && (!only || name.startsWith(`skills/${only}/`)))) { mkdirSync(dirname(join(to, file)), { recursive: true }); cpSync(join(ROOT, file), join(to, file)) } }

// A zip with nothing else installed: names, one compression, no dates, so the
// same source gives the same file.
export function zipFolder(folder, { under = "" } = {}) {
  const names = readdirSync(folder, { recursive: true }).map((name) => name.replaceAll("\\", "/")).filter((name) => statSync(join(folder, name)).isFile()).sort(), body = [], index = []
  let at = 0
  for (const name of names) { const raw = readFileSync(join(folder, name)), packed = deflateRawSync(raw, { level: 9 }), title = Buffer.from(under + name), head = Buffer.alloc(30), row = Buffer.alloc(46), mode = statSync(join(folder, name)).mode & 0o111 ? 0o100755 : 0o100644
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8); head.writeUInt32LE(0x5c210000, 10); head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(title.length, 26)
    row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(0x0314, 4); head.copy(row, 6, 4, 30); row.writeUInt32LE((mode << 16) >>> 0, 38); row.writeUInt32LE(at, 42)
    body.push(head, title, packed); index.push(row, title); at += 30 + title.length + packed.length }
  const directory = Buffer.concat(index), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...body, directory, end])
}

// Published, the marketplace is a GitHub repository and both apps take its
// owner/name; until then it is a folder on this computer.
const guide = (pkg, { repo = null } = {}) => { const from = repo ?? "./dysium-plugins"; return `# Dysium ${pkg.version}

${WHAT}

It needs Node 20 or newer on the computer where the code is built.

## Claude Code, and the Claude desktop app

\`\`\`bash
claude plugin marketplace add ${from}
\`\`\`

\`\`\`bash
claude plugin install dysium@dysium
\`\`\`

## ChatGPT desktop and Codex

\`\`\`bash
codex plugin marketplace add ${from}
\`\`\`

\`\`\`bash
codex plugin add dysium@dysium
\`\`\`

ChatGPT asks once whether the plugin's hook may run. The hook tells each session which project it is in; Dysium works without it.

## On the web

- **claude.ai**: upload \`dysium-claude-web.zip\`${repo ? ` (from the [latest release](https://github.com/${repo}/releases/latest))` : ""} as a skill. Code execution has to be on.
- **ChatGPT**: upload \`dysium-chatgpt-web.zip\`${repo ? " from the same release" : ""} as a plugin.

On the web there is no folder of yours to build in, so use it to plan, and build where the code lives.

## Then

Start a new session and say what you want, in your own words: "I want an app for my bakery to take orders and see what to bake tomorrow."
` }

export function buildPlugins({ to, repo = null }) {
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`--repo is owner/name, not ${repo}`)
  const pkg = readJson(join(ROOT, "package.json")), files = shippedFiles(), out = resolve(to), market = join(out, "dysium-plugins"), plugin = join(market, "plugins", PLUGIN)
  if (existsSync(market) && !existsSync(join(market, ".claude-plugin/marketplace.json"))) throw new Error(`${market} is there and was not written by this command, so it is left alone. Name another folder with --to.`)
  rmSync(market, { recursive: true, force: true })
  copyRuntime(files, join(plugin, "runtime")); copySkills(files, plugin)
  put(join(plugin, "assets/icon.svg"), ICON)
  put(join(plugin, "hooks/hooks.json"), hooksFile())
  // Claude's half.
  put(join(plugin, ".claude-plugin/plugin.json"), { name: PLUGIN, version: pkg.version, description: WHAT, author: { name: pkg.author }, ...where(repo), license: pkg.license, keywords: ["apps", "websites", "planning", "vue", "frappe"] })
  put(join(plugin, ".mcp.json"), { mcpServers: { "dysium-projects": { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/runtime/bin/desyium.mjs", "project", "mcp"] } } })
  put(join(market, ".claude-plugin/marketplace.json"), { name: PLUGIN, owner: { name: pkg.author }, description: WHAT, plugins: [{ name: PLUGIN, source: `./plugins/${PLUGIN}`, description: WHAT, category: "development" }] })
  // ChatGPT's half.
  put(join(plugin, "plugin.json"), chatgptManifest(pkg, { hooks: true, repo }))
  put(join(plugin, "mcp.json"), { $schema: `${AGENT}/mcp.schema.json`, mcpServers: { "dysium-projects": { type: "stdio", command: "node", args: ["${PLUGIN_ROOT}/runtime/bin/desyium.mjs", "project", "mcp"] } } })
  put(join(market, ".agents/plugins/marketplace.json"), { name: PLUGIN, interface: { displayName: "Dysium" }, plugins: [{ name: PLUGIN, source: { source: "local", path: `./plugins/${PLUGIN}` }, policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Developer Tools" }] })
  put(join(market, "README.md"), guide(pkg, { repo })); put(join(plugin, "README.md"), guide(pkg, { repo }))
  // The web halves: one skill, with the runtime packed inside it.
  const work = mkdtempSync(join(tmpdir(), "dysium-ship-"))
  try {
    const runtime = join(work, "runtime"), web = join(work, "web")
    copyRuntime(files, runtime); copySkills(files, web, "dysium")
    const skill = join(web, "skills/dysium")
    execFileSync("tar", ["-czf", join(skill, "runtime.tgz"), "-C", runtime, "."]); put(join(skill, "runtime.version"), `${pkg.version}\n`)
    put(join(out, "dysium-claude-web.zip"), zipFolder(skill, { under: "dysium/" }))
    put(join(web, "plugin.json"), chatgptManifest(pkg, { hooks: false, repo })); put(join(web, "assets/icon.svg"), ICON)
    put(join(out, "dysium-chatgpt-web.zip"), zipFolder(web))
    put(join(out, "dysium-plugins.zip"), zipFolder(market, { under: "dysium-plugins/" }))
  } finally { rmSync(work, { recursive: true, force: true }) }
  put(join(out, "README.md"), guide(pkg, { repo }))
  const size = (path) => statSync(path).size
  return { version: pkg.version, to: out, files: files.length, written: ["dysium-plugins", "dysium-plugins.zip", "dysium-claude-web.zip", "dysium-chatgpt-web.zip", "README.md"].map((name) => ({ name, ...(statSync(join(out, name)).isFile() ? { bytes: size(join(out, name)) } : { files: readdirSync(join(out, name), { recursive: true }).length }) })),
    claude: [`claude plugin marketplace add ${repo ?? (relative(process.cwd(), market) || ".")}`, "claude plugin install dysium@dysium"], chatgpt: [`codex plugin marketplace add ${repo ?? (relative(process.cwd(), market) || ".")}`, "codex plugin add dysium@dysium"], published: "nowhere: these are files on this computer" }
}
