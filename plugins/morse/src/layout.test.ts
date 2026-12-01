import { expect, test } from 'claude-code/testing'
import { normalizeKey } from './layout'

test('Latin and Russian layouts map to the same key', () => {
  for (const [raw, char] of [['k', 'K'], ['л', 'K'], ['Л', 'K'], ['ь', 'M'], ['ю', '.'], ['б', ','], ['ж', ';'], ['х', '['], ['?', '?'], ['-', '-']])
    expect(normalizeKey(raw)).toEqual({ kind: 'char', char })
})
test('unmappable characters and key names', () => {
  expect(normalizeKey('ё')).toEqual({ kind: 'unmappable' }); expect(normalizeKey('ß')).toEqual({ kind: 'unmappable' })
  expect(normalizeKey('return')).toEqual({ kind: 'none' }); expect(normalizeKey('up')).toEqual({ kind: 'none' })
})
