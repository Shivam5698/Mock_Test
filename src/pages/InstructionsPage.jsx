import { useEffect, useState } from 'react'
import { db } from '../db.js'
import { createAttemptRecord } from '../lib/attempts.js'
import { starterCode } from '../lib/starterCode.js'
import { prepareJavaRunner } from '../runner/runner.js'
import SiteFooter from '../components/SiteFooter.jsx'
import SiteHeader from '../components/SiteHeader.jsx'

export default function InstructionsPage({ test, onHome, onStart }) {
  const [isStarting, setIsStarting] = useState(false)
  const [error, setError] = useState('')
  const [runtimeStatus, setRuntimeStatus] = useState('loading')
  const [runtimeError, setRuntimeError] = useState('')
  const [runtimeRetry, setRuntimeRetry] = useState(0)
  const totalMarks = test.questions.reduce((sum, question) => sum + question.marks, 0)

  useEffect(() => {
    let active = true

    prepareJavaRunner()
      .then(() => {
        if (active) setRuntimeStatus('ready')
      })
      .catch((loadError) => {
        if (active) {
          setRuntimeStatus('error')
          setRuntimeError(errorMessage(loadError))
        }
      })

    return () => {
      active = false
    }
  }, [runtimeRetry])

  async function handleStart() {
    if (runtimeStatus !== 'ready') return
    setIsStarting(true)
    setError('')
    try {
      const startedAt = Date.now()
      const attempt = createAttemptRecord(test, startedAt, starterCode)
      const activeAttemptId = await db.attempts.add(attempt)
      onStart(activeAttemptId)
    } catch (startError) {
      setError(`Could not start this test: ${errorMessage(startError)}`)
      setIsStarting(false)
    }
  }

  return (
    <main className="app-shell instructions-shell">
      <SiteHeader onHome={onHome} homeDisabled={isStarting} center="Before you begin">
        <span className="header-label">TEST INSTRUCTIONS</span>
      </SiteHeader>

      <section className="instructions-content">
        <p className="eyebrow">READY WHEN YOU ARE</p>
        <h1>{test.title}</h1>
        <p className="page-description">Review the rules before starting your attempt.</p>

        <div className="instruction-summary">
          <div>
            <span>QUESTIONS</span>
            <strong>{test.questions.length}</strong>
          </div>
          <div>
            <span>TOTAL MARKS</span>
            <strong>{totalMarks}</strong>
          </div>
          <div>
            <span>TIMER</span>
            <strong>
              {test.timerMode === 'test'
                ? `${test.durationMinutes} min total`
                : 'Per question'}
            </strong>
          </div>
        </div>

        <section className="instructions-card">
          <h2>Assessment rules</h2>
          <ul>
            <li>Your attempt and code are saved locally as you work.</li>
            <li>Reloading the page resumes this attempt with its existing deadlines.</li>
            <li>Finishing or reaching the time limit locks the editor and evaluates saved code.</li>
            <li>Hidden tests are run once when the attempt finishes.</li>
          </ul>
          {test.timerMode === 'question' && (
            <p className="timer-mode-note">
              Each question's timer starts the first time you open it. If any question timer expires, the whole attempt finishes.
            </p>
          )}
        </section>

        {runtimeStatus === 'loading' && (
          <div className="runtime-loading" role="status" aria-live="polite">
            <span className="button-spinner" aria-hidden="true" />
            Loading Java runtime...
          </div>
        )}
        {runtimeStatus === 'ready' && (
          <div className="runtime-ready" role="status">
            Java runtime ready.
          </div>
        )}
        {runtimeStatus === 'error' && (
          <div className="runtime-load-error" role="alert">
            <span>Could not load the Java runtime: {runtimeError}</span>
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setRuntimeStatus('loading')
                setRuntimeError('')
                setRuntimeRetry((retry) => retry + 1)
              }}
            >
              Retry
            </button>
          </div>
        )}

        {error && <div className="notice notice-error" role="alert">{error}</div>}
        <div className="instructions-actions">
          <button className="secondary-button" type="button" onClick={onHome} disabled={isStarting}>
            Back to tests
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={handleStart}
            disabled={isStarting || runtimeStatus !== 'ready'}
          >
            {isStarting ? 'Starting...' : 'Start attempt'}
          </button>
        </div>
      </section>
      <SiteFooter />
    </main>
  )
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
