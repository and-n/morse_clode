# Koch groups — design (short)

> **Partly superseded** by `2026-12-01-group-ladder-design.md`: groups now come as a ladder
> (singles → pairs → … → fives) inside every lesson, not as every third exercise. Scoring, input
> and feedback of a group below still apply.

## Intent

Practise hearing characters in a stream, not only one at a time: the classic Koch exercise of
five-character groups (`KMMKM`), built from the lesson's characters. Asked for by the author after
trying the plugin live; groups count toward the next character.

## Approaches

1. Words of unlocked letters, one per exercise — needs a word list and about six letters before the
   first word appears.
2. **Five-character groups of the lesson's characters — chosen by the author.** No word list, works
   from the first lesson (K and M), the classic Koch drill.
3. Phrases with spaces — Space would have to stop meaning "replay"; deferred.

## Decided by the author

- Groups of five characters (approach 2).
- A group's characters count toward unlocking the next character.
- Revised after trying it: groups came too soon for a beginner. By ear stays single characters, as
  in silent mode, until the person turns groups on with `/morse groups on` (off by default; the
  pane's footer shows "by ear + groups" while on).

## Design (builder's calls, the author may change them)

- **Content.** Five characters drawn one by one with the existing generator (`nextChar`: newest
  about a third of the time, weak characters weighted up, never three in a row), played as one clip
  at the set speed with normal letter gaps (3 units).
- **Where.** By ear only. Silent mode keeps single characters: typing five codes needs a letter
  separator, and Space is replay.
- **How often.** With groups on, every third exercise by ear is a group, from any lesson. The exercise after a new
  character's card stays a single character.
- **Input.** Type the letters you heard; the pane shows them as you go (`K M _ _ _`). Backspace
  erases. The fifth letter submits; Enter submits early, missing letters count as wrong. Space
  replays the group, Tab opens the cheat strip.
- **Scoring.** Position by position. Each of the five characters is one answer in the last-20
  window and in that character's tally (by-ear). With the cheat strip opened during the group, all
  five are hinted and count for nothing.
- **Feedback.** `✓ KMMKM`, or `✗ KMMKM — you typed KMKKM` and the code of each missed character
  (`3: M ──`). After a mistake the group plays again; the next exercise waits for that replay plus
  half a second.
- **Storage.** The stored progress format does not change. The session's shape tag is bumped, so a
  session state from the older version starts afresh.

## Not now

Words, phrases with spaces, groups in silent mode, a setting for group length or frequency.
