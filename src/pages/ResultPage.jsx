import { useEffect, useState } from 'react'
import { db } from '../db.js'
import SiteFooter from '../components/SiteFooter.jsx'
import SiteHeader from '../components/SiteHeader.jsx'

export default function ResultPage({ attemptId, test, onHome }) {
  const [attempt, setAttempt] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    db.attempts
      .get(attemptId)
      .then((savedAttempt) => {
        if (!savedAttempt) {
          throw new Error(`Attempt ${attemptId} was not found.`)
        }
        if (!active) return
        if (!savedAttempt.result) {
          setError('This attempt has no saved result.')
          return
        }
        setAttempt(savedAttempt)
      })
      .catch((loadError) => {
        if (active) setError(`Could not load this result: ${errorMessage(loadError)}`)
      })

    return () => {
      active = false
    }
  }, [attemptId])

  if (error) {
    return (
      <main className="app-shell">
        <SiteHeader onHome={onHome} center="Attempt result" />
        <div className="result-content">
          <div className="notice notice-error" role="alert">{error}</div>
          <button className="secondary-button" type="button" onClick={onHome}>
            Back to home
          </button>
        </div>
        <SiteFooter />
      </main>
    )
  }

  if (!attempt) {
    return (
      <main className="app-shell launch-state">
        <p>Loading attempt result...</p>
        <SiteFooter />
      </main>
    )
  }

  const result = attempt.result
  const timeUp = attempt.status === 'TIME_UP'

  return (
    <main className="app-shell result-shell">
      <SiteHeader onHome={onHome} center={test?.title || attempt.testTitle}>
        <span className={timeUp ? 'result-state result-time-up' : 'result-state'}>
          {timeUp ? 'TIME EXPIRED' : 'FINISHED'}
        </span>
      </SiteHeader>

      <section className="result-content">
        <div className="result-heading">
          <div>
            <p className="eyebrow">ATTEMPT RESULT</p>
            <h1>{attempt.testTitle}</h1>
          </div>
          <button className="primary-button" type="button" onClick={onHome}>
            Back to tests
          </button>
        </div>

        {result.evaluationError && (
          <div className="notice notice-error" role="alert">
            Some cases could not be evaluated: {result.evaluationError}
          </div>
        )}

        <div className="result-summary">
          <div className="result-stat result-score">
            <span>MARKS</span>
            <strong>{formatScore(result.marksEarned)} <small>/ {result.totalMarks}</small></strong>
          </div>
          <div className="result-stat">
            <span>PASSED CASES</span>
            <strong>{result.passedCases} <small>/ {result.totalCases}</small></strong>
          </div>
          <div className="result-stat">
            <span>TOTAL TIME</span>
            <strong>{formatDuration(result.totalTimeMs)}</strong>
          </div>
        </div>

        <div className="question-palette result-palette" aria-label="Submitted question statuses">
          <div className="palette-questions">
            {result.questionResults.map((question, index) => (
              <span
                className="palette-question palette-submitted"
                key={question.questionId}
                aria-label={`Question ${index + 1}: submitted`}
              >
                {index + 1}
              </span>
            ))}
          </div>
          <div className="palette-legend">
            <span><i className="legend-dot legend-submitted" /> Submitted</span>
          </div>
        </div>

        <section className="result-questions" aria-label="Question results">
          {result.questionResults.map((questionResult, index) => (
            <article className="result-question" key={questionResult.questionId}>
              <div className="result-question-heading">
                <div>
                  <p className="eyebrow">QUESTION {String(index + 1).padStart(2, '0')}</p>
                  <h2>{questionResult.title}</h2>
                </div>
                <div className="question-result-stats">
                  <span>{questionResult.passedCases}/{questionResult.totalCases} cases</span>
                  <strong>{formatScore(questionResult.marksEarned)} marks</strong>
                  <span className="result-submitted-label">Submitted</span>
                </div>
              </div>

              {questionResult.caseResults?.length > 0 && (
                <div className="case-result-list">
                  {questionResult.caseResults.map((caseResult) => (
                    <div className="case-result-row" key={caseResult.index}>
                      <span>Hidden case {caseResult.index + 1}</span>
                      <strong className={caseStatusClass(caseResult.status)}>
                        {caseResult.status}
                      </strong>
                    </div>
                  ))}
                </div>
              )}

              <details className="submitted-code" open>
                <summary>Submitted code</summary>
                <pre>{questionResult.code || '(No code was saved for this question.)'}</pre>
              </details>
            </article>
          ))}
        </section>
      </section>
      <SiteFooter />
    </main>
  )
}

function formatScore(score) {
  return Number.isInteger(score) ? score : score.toFixed(2)
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function caseStatusClass(status) {
  if (status === 'PASS') return 'case-pass'
  if (status === 'LOAD ERROR') return 'case-load-error'
  return 'case-fail'
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
