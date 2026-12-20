# Planning a website: the website builder

A system is the structure around data. A website is the structure around a message: what a reader should leave believing, and everything that gets them there. So it is planned from the message, never from a look or a list of sections. The website is the `website` part of the same plan, beside the system builder; a product that has both shares its people, brand and global layer.

`desyium product blueprint method --website` prints every field and the choices for it. Add `--example` for a whole plan and the words it came from. `desyium product blueprint website` reads back what is planned and what does not hold.

## The steps

1. **Description and global layer**, shared with the system side.
2. **Message.** One sentence the reader should leave with, the action that follows from it, what must never be said, and the kind of site that carries it, with what that beat.
3. **Readers.** Where each comes from, on what device, with how much time, what they know, want and doubt, what moves them, and what they think before and after.
4. **Claims and proof.** Each claim moves one reader past one doubt, and has proof of a named kind. Proof that does not exist yet is marked `to-make`, with who owes it. Never invent a number, a name or a quote.
5. **Story.** The order the questions come up in a reader's mind, and what answers each.
6. **Pages and experience.** Each page is an experience of its own: what it feels like, how that is done, what is remembered, and the one action it leads to. Two pages that differ only in colour and words are one page.
7. **Flow of blocks.** The blocks in order, read as a belief rising.
8. **Blocks.** Each holds one message and how it is conveyed, what would be lost without it, its content, its design and motion with what each beat, what is seen and not read, and how it holds for somebody skimming, a sceptic, a phone, no motion, a slow connection and somebody who cannot see it.
9. **Joins.** What a block picks up from the one above and hands to the one below.
10. **Motion and running threads.** What answers the reader's scroll, and what runs through the whole page. Where a page stays still or is words alone, `restraint` says why.
11. **Walk the pages** as each reader. Somebody other than the planner does it, and again until nothing new is found.
12. **Gaps, page design, build.**

## A block is not a functional unit

A functional unit is a thing people do in a system. A block is one move in an argument. A page of a site is a flow of blocks and the joins between them; a page of an app is units placed around the thing worked on. They share the brand, the components and the checks, and nothing else.

## Building it

`desyium page brief <page>` shows its meaning, what was chosen and why, what else the catalogue offers and what is left to draw. `desyium page make <page>` writes it from catalogue blocks, visual primitives, block connectors and motion. Only the drawings it lists in `src/drawings` are written by hand. See [build-by-command.md](build-by-command.md).

A site planned the older way comes in with `desyium page import`. One planned as a system by mistake moves over with `moves` in a single fill.
