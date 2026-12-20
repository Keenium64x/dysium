// A repeated flag is refused rather than quietly overwritten. Every list option
// in this CLI takes one separated string, so `--succeeds-when a --succeeds-when b`
// is a caller who believes the flag accumulates. Keeping the last value silently
// dropped four acceptance criteria from a work plan's goal, which is exactly the
// kind of loss the goal exists to prevent: the plan then measures less than the
// caller asked for and nothing says so.
export const parseArgs = (argv) => {
  const positionals = []
  const options = {}
  const seen = new Set()
  // One value per flag, because a repeated flag silently overwrote its earlier
  // value and a list split on ";" shattered prose that contained one. The
  // exception is a flag whose VALUE is a sentence, which therefore cannot be
  // separated by any character: an observation about a check reads "the figure
  // advanced without a reload; the balance did not pause". Measured defect it
  // fixes: `plan review` accepted a single --check while the validator
  // required every check the plan declared, so a station whose plan named two
  // checks could not be reviewed at all. Three refusals, no way through. The
  // comment at bin/desyium.mjs already said "given once per check"; the parser
  // forbade exactly that. The same defect sat on `plan complete`: the help
  // said --applied-invariant and --rejection-check were repeatable, the parser
  // refused the second one, and the ";" it suggested instead splits an
  // invariant that contains one ("The page grid establishes shared
  // territories; local relationships deliberately select...") into two
  // strings neither of which is in the route, so the station could not close.
  // Ids cited at a station close repeat too. The goal close told the caller to
  // "pass --improvement <id> for each", the parser refused the second one, and
  // the ";" it suggested produced one string that is not an id, so a goal
  // citing two improvements could not close at all. The waiver and deferral
  // flags had the same shape.
  const repeatable = new Set(["check", "finding", "applied-invariant", "rejection-check", "condition-result", "improvement", "waive-issue", "defer-blocker"])
  const assign = (key, value) => {
    if (seen.has(key)) {
      if (!repeatable.has(key)) {
        throw new Error(`--${key} was given more than once. This CLI takes one value per flag; separate multiple entries with ";" inside a single --${key} "a; b" instead.`)
      }
      options[key] = [...(Array.isArray(options[key]) ? options[key] : [options[key]]), value]
      return
    }
    seen.add(key)
    options[key] = value
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith("--")) {
      positionals.push(token)
      continue
    }
    const [key, inline] = token.slice(2).split("=", 2)
    if (inline !== undefined) assign(key, inline)
    else if (argv[index + 1] && !argv[index + 1].startsWith("--")) assign(key, argv[++index])
    else assign(key, true)
  }
  return { positionals, options }
}

export const splitIds = (values) => values.flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean)
