import Dexie from 'dexie'

export const db = new Dexie('coding-mock-test')

db.version(1).stores({
  tests: 'id, title',
  attempts: '++id, testId, submittedAt',
  drafts: 'id, updatedAt',
})

db.version(2)
  .stores({
    tests: 'id, title',
    attempts: '++id, testId, status, startedAt, submittedAt',
    drafts: 'id, updatedAt',
  })
  .upgrade(async (transaction) => {
    await transaction.table('attempts').toCollection().modify((attempt) => {
      if (attempt.startedAt === undefined) {
        attempt.startedAt = attempt.submittedAt ?? Date.now()
      }

      if (attempt.status !== 'IN_PROGRESS') {
        attempt.status = attempt.status === 'TIME_UP' ? 'TIME_UP' : 'FINISHED'
      }

      if (!attempt.result && attempt.score !== undefined) {
        attempt.result = {
          marksEarned: attempt.score,
          totalMarks: attempt.totalMarks ?? 0,
          passedCases: attempt.passed ?? 0,
          totalCases: attempt.total ?? 0,
          totalTimeMs: 0,
          evaluationError: '',
          questionResults: (attempt.questionResults ?? []).map((result) => ({
            questionId: result.questionId,
            title: result.title ?? 'Question',
            passedCases: result.passed ?? 0,
            totalCases: result.total ?? 0,
            marksEarned: result.score ?? 0,
            code: '',
            caseResults: [],
          })),
        }
      }
    })
  })
