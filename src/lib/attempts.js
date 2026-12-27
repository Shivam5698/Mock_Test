export const ATTEMPT_IN_PROGRESS = 'IN_PROGRESS'
export const ATTEMPT_FINISHED = 'FINISHED'
export const ATTEMPT_TIME_UP = 'TIME_UP'

export function createAttemptRecord(test, startedAt, starterCode) {
  const firstQuestion = test.questions[0]
  return {
    testId: test.id,
    testTitle: test.title,
    timerMode: test.timerMode,
    startedAt,
    testDeadline:
      test.timerMode === 'test'
        ? startedAt + test.durationMinutes * 60_000
        : null,
    questionDeadlines:
      test.timerMode === 'question'
        ? {
            [firstQuestion.id]:
              startedAt + firstQuestion.durationMinutes * 60_000,
          }
        : {},
    codeByQuestion: Object.fromEntries(
      test.questions.map((question) => [question.id, starterCode]),
    ),
    inputByQuestion: Object.fromEntries(
      test.questions.map((question) => [
        question.id,
        question.samples[0]?.input ?? '',
      ]),
    ),
    currentQuestionId: firstQuestion.id,
    visitedQuestionIds: [firstQuestion.id],
    submittedAt: null,
    status: ATTEMPT_IN_PROGRESS,
    result: null,
  }
}

export function getQuestionPaletteState(questionId, attempt) {
  if (attempt.status !== ATTEMPT_IN_PROGRESS) {
    return 'submitted'
  }
  return attempt.visitedQuestionIds.includes(questionId) ? 'attempted' : 'not-visited'
}
