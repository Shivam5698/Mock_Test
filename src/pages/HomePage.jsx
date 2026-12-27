import { useCallback, useEffect, useRef, useState } from 'react'
import { db } from '../db.js'
import { validateTestFormat } from '../lib/testFormat.js'
import { ATTEMPT_IN_PROGRESS } from '../lib/attempts.js'
import SiteFooter from '../components/SiteFooter.jsx'
import SiteHeader from '../components/SiteHeader.jsx'

export default function HomePage({
  onCreate,
  onEdit,
  onStart,
  onResume,
  onViewResult,
}) {
  const [tests, setTests] = useState([])
  const [drafts, setDrafts] = useState([])
  const [attempts, setAttempts] = useState([])
  const [deleteId, setDeleteId] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const importInput = useRef(null)

  const refresh = useCallback(async () => {
    setIsLoading(true)
    setError('')
    try {
      const data = await readHomeData()
      setTests(data.tests)
      setDrafts(data.drafts)
      setAttempts(data.attempts)
    } catch (loadError) {
      setError(`Could not load saved tests: ${errorMessage(loadError)}`)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    readHomeData()
      .then((data) => {
        if (!active) return
        setTests(data.tests)
        setDrafts(data.drafts)
        setAttempts(data.attempts)
        setError('')
      })
      .catch((loadError) => {
        if (active) setError(`Could not load saved tests: ${errorMessage(loadError)}`)
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function handleDelete(test) {
    try {
      await db.transaction('rw', db.tests, db.drafts, db.attempts, async () => {
        await db.tests.delete(test.id)
        await db.drafts.delete(test.id)
        await db.attempts.where('testId').equals(test.id).delete()
      })
      setDeleteId(null)
      setMessage(`Deleted "${test.title}".`)
      await refresh()
    } catch (deleteError) {
      setError(`Could not delete test: ${errorMessage(deleteError)}`)
    }
  }

  async function handleImport(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    setMessage('')
    setError('')
    if (!file) return

    try {
      let parsed
      try {
        parsed = JSON.parse(await file.text())
      } catch (parseError) {
        throw new Error('Invalid JSON file; no tests were imported.', { cause: parseError })
      }

      const candidates = Array.isArray(parsed) ? parsed : [parsed]
      if (candidates.length === 0) {
        throw new Error('The JSON file contains no tests; nothing was imported.')
      }

      const validated = candidates.map((candidate, index) => {
        try {
          return validateTestFormat(candidate)
        } catch (validationError) {
          if (candidates.length > 1) {
            throw new Error(
              `Test ${index + 1}: ${errorMessage(validationError)}`,
              { cause: validationError },
            )
          }
          throw validationError
        }
      })

      const ids = new Set()
      for (const test of validated) {
        if (ids.has(test.id)) {
          throw new Error(`Invalid field "id": duplicate test id "${test.id}" in this file.`)
        }
        ids.add(test.id)
      }

      await db.transaction('rw', db.tests, async () => {
        const existing = await db.tests.bulkGet([...ids])
        if (existing.some(Boolean)) {
          throw new Error('Invalid field "id": a test with an imported id already exists.')
        }
        await db.tests.bulkAdd(validated)
      })

      setMessage(`Imported ${validated.length} test${validated.length === 1 ? '' : 's'}.`)
      await refresh()
    } catch (importError) {
      setError(errorMessage(importError))
    }
  }

  function exportTest(test) {
    setError('')
    try {
      const blob = new Blob([JSON.stringify(test, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.hidden = true
      link.href = url
      link.download = `${safeFilename(test.title)}.json`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (exportError) {
      setError(`Could not export test: ${errorMessage(exportError)}`)
    }
  }

  const savedIds = new Set(tests.map((test) => test.id))
  const newDrafts = drafts.filter((draft) => !savedIds.has(draft.id))

  return (
    <main className="app-shell">
      <SiteHeader>
        <span className="header-label">PERSONAL PRACTICE</span>
      </SiteHeader>

      <section className="home-content">
        <div className="page-intro">
          <div>
            <p className="eyebrow">YOUR WORKSPACE</p>
            <h1>Mock tests</h1>
            <p className="page-description">Create, organize, and practice your coding assessments.</p>
          </div>
          <div className="home-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={() => importInput.current?.click()}
            >
              Import JSON
            </button>
            <input
              ref={importInput}
              className="visually-hidden"
              type="file"
              accept=".json,application/json"
              onChange={handleImport}
              aria-label="Import test JSON file"
            />
            <button className="primary-button" type="button" onClick={onCreate}>
              <span aria-hidden="true">+</span> Create test
            </button>
          </div>
        </div>

        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {message && <div className="notice notice-success" role="status">{message}</div>}

        {newDrafts.length > 0 && (
          <section className="drafts-section" aria-labelledby="drafts-heading">
            <div className="section-heading">
              <div>
                <p className="eyebrow">IN PROGRESS</p>
                <h2 id="drafts-heading">Unpublished drafts</h2>
              </div>
            </div>
            <div className="draft-list">
              {newDrafts.map((draft) => (
                <div className="draft-row" key={draft.id}>
                  <div>
                    <strong>{draft.data?.title || 'Untitled test'}</strong>
                    <span>Saved {formatDate(draft.updatedAt)}</span>
                  </div>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => onEdit(draft.data)}
                  >
                    Continue editing
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="tests-section" aria-labelledby="tests-heading">
          <div className="section-heading">
            <div>
              <p className="eyebrow">LIBRARY</p>
              <h2 id="tests-heading">Saved tests <span>{tests.length}</span></h2>
            </div>
          </div>

          {isLoading ? (
            <div className="empty-state">Loading your tests...</div>
          ) : tests.length === 0 ? (
            <div className="empty-state">
              <span className="empty-mark" aria-hidden="true">T</span>
              <h3>No tests yet</h3>
              <p>Create a test or import one from a JSON file to get started.</p>
              <button className="primary-button" type="button" onClick={onCreate}>
                Create your first test
              </button>
            </div>
          ) : (
            <div className="test-list">
              {tests.map((test) => {
                const draft = drafts.find((item) => item.id === test.id)
                const latestAttempt = attempts.find(
                  (attempt) =>
                    attempt.testId === test.id &&
                    attempt.status !== ATTEMPT_IN_PROGRESS,
                )
                const isConfirmingDelete = deleteId === test.id

                return (
                  <article className="test-card" key={test.id}>
                    <div className="test-card-main">
                      <div className="test-card-icon" aria-hidden="true">J</div>
                      <div className="test-card-copy">
                        <h3>{test.title}</h3>
                        <p>
                          {test.questions.length} question{test.questions.length === 1 ? '' : 's'}
                          <span>|</span>
                          {test.timerMode === 'test' ? `${test.durationMinutes} min test` : 'Per-question timer'}
                          <span>|</span>
                          {test.questions.reduce((sum, question) => sum + question.marks, 0)} marks
                        </p>
                        {draft && <span className="draft-indicator">Unpublished edits saved</span>}
                        {latestAttempt && (
                          <span className="attempt-indicator">
                            Latest score: {formatScore(latestAttempt.result?.marksEarned ?? latestAttempt.score)} / {latestAttempt.result?.totalMarks ?? latestAttempt.totalMarks}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="test-card-actions">
                      <button className="primary-button compact" type="button" onClick={() => onStart(test)}>
                        Start test
                      </button>
                      <button className="icon-button" type="button" onClick={() => onEdit(test)} aria-label={`Edit ${test.title}`}>
                        Edit
                      </button>
                      <button className="icon-button" type="button" onClick={() => exportTest(test)} aria-label={`Export ${test.title}`}>
                        Export
                      </button>
                      <button className="icon-button danger-button" type="button" onClick={() => setDeleteId(test.id)} aria-label={`Delete ${test.title}`}>
                        Delete
                      </button>
                    </div>

                    {isConfirmingDelete && (
                      <div className="delete-confirm" role="group" aria-label={`Confirm deleting ${test.title}`}>
                        <span>Delete "{test.title}"?</span>
                        <button className="danger-confirm-button" type="button" onClick={() => handleDelete(test)}>
                          Confirm delete
                        </button>
                        <button className="text-button" type="button" onClick={() => setDeleteId(null)}>
                          Cancel
                        </button>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>

        <section className="attempt-history" aria-labelledby="attempt-history-heading">
          <div className="section-heading">
            <div>
              <p className="eyebrow">YOUR PROGRESS</p>
              <h2 id="attempt-history-heading">Attempt history <span>{attempts.length}</span></h2>
            </div>
          </div>
          {attempts.length === 0 ? (
            <div className="history-empty">Your finished and in-progress attempts will appear here.</div>
          ) : (
            <div className="attempt-list">
              {attempts.map((attempt) => {
                const test = tests.find((savedTest) => savedTest.id === attempt.testId)
                const isInProgress = attempt.status === ATTEMPT_IN_PROGRESS
                const result = attempt.result

                return (
                  <article className="attempt-row" key={attempt.id}>
                    <div className="attempt-copy">
                      <strong>{attempt.testTitle}</strong>
                      <span>
                        {formatDate(attempt.startedAt)}
                        <span className="attempt-separator">|</span>
                        {isInProgress ? 'In progress' : attempt.status === 'TIME_UP' ? 'Time expired' : 'Finished'}
                      </span>
                      {!isInProgress && result && (
                        <span>
                          {result.passedCases}/{result.totalCases} cases passed
                          <span className="attempt-separator">|</span>
                          {formatScore(result.marksEarned)} / {result.totalMarks} marks
                        </span>
                      )}
                    </div>
                    {test && (
                      <button
                        className={isInProgress ? 'secondary-button small-button' : 'text-button'}
                        type="button"
                        onClick={() =>
                          isInProgress
                            ? onResume(test, attempt.id)
                            : onViewResult(test, attempt.id)}
                      >
                        {isInProgress ? 'Resume' : 'View result'}
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </section>
      <SiteFooter />
    </main>
  )
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

async function readHomeData() {
  const [tests, drafts, attempts] = await Promise.all([
    db.tests.orderBy('title').toArray(),
    db.drafts.orderBy('updatedAt').reverse().toArray(),
    db.attempts.orderBy('startedAt').reverse().toArray(),
  ])
  return { tests, drafts, attempts }
}

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString()
}

function formatScore(score) {
  return Number.isInteger(score) ? score : score.toFixed(2)
}

function safeFilename(title) {
  const normalized = title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return normalized || 'mock-test'
}
