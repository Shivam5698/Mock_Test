import { describe, expect, it } from 'vitest'
import { calculateScore, normalizeOutput } from './score.js'

describe('normalizeOutput', () => {
  it('normalizes CRLF and trims trailing spaces and blank lines', () => {
    expect(normalizeOutput('42  \r\nanswer\t\r\n\r\n')).toBe('42\nanswer')
  })

  it('preserves leading whitespace and case', () => {
    expect(normalizeOutput('  Answer\nanswer\n')).toBe('  Answer\nanswer')
  })

  it('handles empty output', () => {
    expect(normalizeOutput('')).toBe('')
  })
})

describe('calculateScore', () => {
  it('awards proportional marks for passed tests', () => {
    expect(calculateScore(100, 3, 4)).toBe(75)
  })

  it('returns zero for no passed tests', () => {
    expect(calculateScore(100, 0, 4)).toBe(0)
  })

  it('rejects a zero-test total', () => {
    expect(() => calculateScore(100, 0, 0)).toThrow(RangeError)
  })

  it('rejects passed counts greater than total', () => {
    expect(() => calculateScore(100, 5, 4)).toThrow(RangeError)
  })
})
