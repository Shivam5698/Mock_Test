import { describe, expect, it } from 'vitest'
import {
  createEmptyTest,
  TestFormatError,
  validateTestFormat,
} from './testFormat.js'

function validTest() {
  const test = createEmptyTest()
  test.title = 'Integer sum'
  test.questions[0].statement = 'Print the sum of two integers.'
  return test
}

describe('validateTestFormat', () => {
  it('accepts a complete test and returns its schema fields', () => {
    const test = validTest()

    expect(validateTestFormat(test)).toEqual(test)
  })

  it('accepts a null question duration when the test has one total timer', () => {
    const test = validTest()
    test.questions[0].durationMinutes = null

    expect(validateTestFormat(test).questions[0].durationMinutes).toBeNull()
  })

  it('requires a question duration in per-question timer mode', () => {
    const test = validTest()
    test.timerMode = 'question'
    test.questions[0].durationMinutes = null

    expect(() => validateTestFormat(test)).toThrow(
      'questions[0].durationMinutes',
    )
  })

  it('names a missing top-level field', () => {
    const test = validTest()
    delete test.durationMinutes

    expect(() => validateTestFormat(test)).toThrow('durationMinutes')
  })

  it('names the invalid nested field', () => {
    const test = validTest()
    test.questions[0].hiddenTests[0].output = 42

    expect(() => validateTestFormat(test)).toThrow(
      'questions[0].hiddenTests[0].output',
    )
  })

  it('rejects unsupported fields rather than saving an unknown shape', () => {
    const test = validTest()
    test.questions[0].hiddenTests[0].expected = '42'

    expect(() => validateTestFormat(test)).toThrow(
      'questions[0].hiddenTests[0].expected',
    )
  })

  it('exposes the failing field for inline import errors', () => {
    const test = validTest()
    test.timerMode = 'per-question'

    try {
      validateTestFormat(test)
    } catch (error) {
      expect(error).toBeInstanceOf(TestFormatError)
      expect(error.field).toBe('timerMode')
    }
  })
})
