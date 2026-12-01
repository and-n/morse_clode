// Maps what the terminal sends to the key that was pressed, so answers work in a Russian layout.

export type LayoutKey = { kind: 'char'; char: string } | { kind: 'unmappable' } | { kind: 'none' }

// ЙЦУКЕН rows and the QWERTY keys in the same positions.
const ROWS: ReadonlyArray<readonly [string, string]> = [
  ['йцукенгшщзхъ', 'QWERTYUIOP[]'],
  ['фывапролджэ', "ASDFGHJKL;'"],
  ['ячсмитьбю', 'ZXCVBNM,.'],
]
const BY_POSITION = new Map<string, string>(
  ROWS.flatMap(([cyrillic, latin]) => [...cyrillic].map((c, i) => [c, latin.charAt(i)] as const)),
)

/**
 * One printable ASCII character → that key (letters uppercased); one Cyrillic character → the
 * QWERTY key in the same position; any other single character → `unmappable`; key names such as
 * `return` or `up`, and whitespace → `none`.
 */
export function normalizeKey(raw: string): LayoutKey {
  if ([...raw].length !== 1 || /\s/.test(raw)) return { kind: 'none' }
  const code = raw.codePointAt(0)!
  if (code > 0x20 && code < 0x7f) return { kind: 'char', char: raw.toUpperCase() }
  const mapped = BY_POSITION.get(raw.toLowerCase())
  return mapped === undefined ? { kind: 'unmappable' } : { kind: 'char', char: mapped }
}
