import { useEffect, useState } from 'react'
import { db } from './db.js'
import {
  ATTEMPT_IN_PROGRESS,
} from './lib/attempts.js'
import { createEmptyTest } from './lib/testFormat.js'
import ExamPage from './pages/ExamPage.jsx'
import HomePage from './pages/HomePage.jsx'
import InstructionsPage from './pages/InstructionsPage.jsx'
import ResultPage from './pages/ResultPage.jsx'
import TestBuilderPage from './pages/TestBuilderPage.jsx'
import SiteFooter from './components/SiteFooter.jsx'
import SiteHeader from './components/SiteHeader.jsx'
import './App.css'

function App() {
  const [page, setPage] = useState({ name: 'loading' })
  const [restoreGeneration, setRestoreGeneration] = useState(0)

  useEffect(() => {
    let active = true
    async function restoreActiveAttempt() {
      try {
        const activeAttempts = await db.attempts
          .where('status')
          .equals(ATTEMPT_IN_PROGRESS)
          .toArray()
        activeAttempts.sort((left, right) => right.startedAt - left.startedAt)

        if (activeAttempts.length === 0) {
          if (active) setPage({ name: 'home' })
          return
        }

        const attempt = activeAttempts[0]
        const test = await db.tests.get(attempt.testId)
        if (!test) {
          throw new Error(`Test "${attempt.testTitle}" for attempt ${attempt.id} is missing.`)
        }
        if (active) {
          setPage({ name: 'exam', attemptId: attempt.id, test })
        }
      } catch (error) {
        if (active) {
          setPage({
            name: 'error',
            message: `Could not resume a saved attempt: ${errorMessage(error)}`,
          })
        }
      }
    }

    restoreActiveAttempt()
    return () => {
      active = false
    }
  }, [restoreGeneration])

  if (page.name === 'loading') {
    return (
      <main className="app-shell launch-state">
        <p>Loading saved attempts...</p>
        <SiteFooter />
      </main>
    )
  }

  if (page.name === 'error') {
    return (
      <main className="app-shell">
        <SiteHeader />
        <div className="launch-error">
          <div className="notice notice-error" role="alert">{page.message}</div>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setPage({ name: 'loading' })
              setRestoreGeneration((generation) => generation + 1)
            }}
          >
            Retry
          </button>
        </div>
        <SiteFooter />
      </main>
    )
  }

  if (page.name === 'builder') {
    return (
      <TestBuilderPage
        key={page.test.id}
        initialTest={page.test}
        onBack={() => setPage({ name: 'home' })}
        onSaved={() => setPage({ name: 'home' })}
      />
    )
  }

  if (page.name === 'instructions') {
    return (
      <InstructionsPage
        test={page.test}
        onHome={() => setPage({ name: 'home' })}
        onStart={(attemptId) => setPage({ name: 'exam', attemptId, test: page.test })}
      />
    )
  }

  if (page.name === 'exam') {
    return (
      <ExamPage
        key={page.attemptId}
        attemptId={page.attemptId}
        test={page.test}
        onHome={() => setPage({ name: 'home' })}
        onResult={() => setPage({ name: 'result', attemptId: page.attemptId, test: page.test })}
      />
    )
  }

  if (page.name === 'result') {
    return (
      <ResultPage
        attemptId={page.attemptId}
        test={page.test}
        onHome={() => setPage({ name: 'home' })}
      />
    )
  }

  return (
    <HomePage
      onCreate={() => setPage({ name: 'builder', test: createEmptyTest() })}
      onEdit={(test) => setPage({ name: 'builder', test })}
      onStart={(test) => setPage({ name: 'instructions', test })}
      onResume={(test, attemptId) => setPage({ name: 'exam', test, attemptId })}
      onViewResult={(test, attemptId) => setPage({ name: 'result', test, attemptId })}
    />
  )
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

export default App
