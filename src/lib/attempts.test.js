import { describe, expect, it } from 'vitest'
import {
  ATTEMPT_IN_PROGRESS,
  createAttemptRecord,
  getQuestionPaletteState,
} from './attempts.js'

function createTest(timerMode = 'test') {
  return {
    id: 'test-1',
    title: 'Two questions',
    timerMode,
    durationMinutes: 45,
    questions: [
      { id: 'question-1', durationMinutes: 10, samples: [{ input: '1 2' }] },
      { id: 'question-2', durationMinutes: 15, samples: [] },
    ],
  }
}

describe('createAttemptRecord', () => {
  it('stores an absolute test deadline for test timer mode', () => {
    const attempt = createAttemptRecord(createTest(), 10_000, 'starter')

    expect(attempt.testDeadline).toBe(10_000 + 45 * 60_000)
    expect(attempt.questionDeadlines).toEqual({})
  })

  it('stores the first question deadline and initial code for question mode', () => {
    const attempt = createAttemptRecord(createTest('question'), 10_000, 'starter')

    expect(attempt.testDeadline).toBeNull()
    expect(attempt.questionDeadlines['question-1']).toBe(10_000 + 10 * 60_000)
    expect(attempt.codeByQuestion['question-2']).toBe('starter')
    expect(attempt.inputByQuestion['question-1']).toBe('1 2')
  })
})

describe('getQuestionPaletteState', () => {
  it('distinguishes unvisited, attempted, and submitted questions', () => {
    const attempt = {
      status: ATTEMPT_IN_PROGRESS,
      visitedQuestionIds: ['question-1'],
    }

    expect(getQuestionPaletteState('question-1', attempt)).toBe('attempted')
    expect(getQuestionPaletteState('question-2', attempt)).toBe('not-visited')
    expect(getQuestionPaletteState('question-2', { ...attempt, status: 'FINISHED' })).toBe('submitted')
  })
})
