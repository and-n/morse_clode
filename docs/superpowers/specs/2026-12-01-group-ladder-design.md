# Group ladder — design (short)

Replaces the "every third exercise by ear is a group of five" rule of
`2026-12-01-koch-groups-design.md`; scoring, input and feedback of a group stay as designed there.

## Intent

The jump from single characters straight to groups of five was too steep for a beginner. By ear,
each lesson climbs step by step: single characters, then pairs, threes, fours and fives, and only
then a new character.

## Approaches

1. **A ladder inside every lesson — chosen by the author.** Each new character is learned alone
   first, then in ever longer runs. Slower course: about 100 characters per lesson instead of 20.
2. One ladder for the whole course, independent of unlocking — faster, but a new character lands
   straight in long groups, and two progress counters are harder to follow.

## Decided by the author

- Approach 1: singles → pairs → 3 → 4 → 5 → the next character → singles again.
- Each step takes 18 correct of the last 20 characters (the existing window).
- Groups by ear only; in silent mode there are no steps, and 18 of 20 opens the next character.
- The ladder is on by default; `/morse groups off` keeps by ear to single characters.

## Design (builder's calls)

- **Where the step lives.** `Progress.groupLength` (1–5), stored with the progress (a stored value
  without it reads as 1). A new character resets it to 1.
- **Who climbs.** An answer counts for the ladder when it is by ear, with sound and with groups on;
  then 18 of 20 raises the step (fresh window) until fives, where it opens the next character.
  Any other answer (silent, groups off) opens the next character directly. With every character
  unlocked, the ladder still climbs to fives and stays there.
- **Two windows.** The ladder track and the plain track (silent, groups off) each keep their own
  last-20 window (`window`, `plainWindow`), so a mode switch neither skips the rest of a ladder
  nor turns a nearly earned character into a step. A step-up clears the ladder window; a new
  character clears both. The footer reads the window of the track in use and never says "all
  characters unlocked" while a step remains.
- **Exercises.** By ear with groups on, every exercise is a run of `groupLength` characters; a
  length of 1 is a plain single. A step-up in the middle of a group sends the rest of it to the
  fresh window; the next exercise is one longer.
- **Pane.** The footer shows the step by ear with groups on — `step 2/5: pairs · 6 to the next
  step`, and at fives `… to the next character`. The introduction mentions the ladder.
- **Step-ups are announced.** The first run of a new length carries a notice
  (`Step 2/5: pairs — type both characters you hear`). Switching to by ear starts a fresh run of
  the step's length, which plays; a pause for Claude survives a mode switch.
- **Sessions share the store.** Keys, commands and auto-open read prefs and progress from the
  store first, so another session's changes stick — except the mode, which stays each session's
  own (a mode arriving from elsewhere would skip the switch between modes); the stored mode
  changes only with an explicit switch (lost sound is not one: a later session tries sound again;
  asking for the mode the session already has is one). Each trainer step is computed on the session state as it
  stands when written. A value not yet stored waits in the session state (a hot reload keeps it)
  and wins over the store's until stored; one writer per key stores the latest such value, in
  the background for keys, and tries again after a failure at the next read or change. A read
  that overlaps this session's own write defers to the session. Nothing is written to a key whose
  stored value the session has not taken in (it started on defaults), or that a newer plugin
  version wrote; commands then say the change is not saved, or not saved yet after a failed write.
- **Upgrading.** Progress stored before the two windows seeds both from its one window.
- **Mixed versions.** An older plugin version (another session not yet updated, or a downgrade)
  reads the store but drops `ladder` and `groupLength` when it writes: the ladder turns back on and
  the step falls back to singles. Accepted: it only happens while versions are mixed.
- **Prefs.** The pref is `ladder` (default on). The earlier `groups` pref (default off) is ignored,
  so nobody keeps the old opt-in by accident. `/morse groups on|off` sets it.
