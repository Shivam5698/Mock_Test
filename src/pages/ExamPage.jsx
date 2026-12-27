import { useCallback, useEffect, useRef, useState } from 'react'
import Editor from '@monaco-editor/react'
import { db } from '../db.js'
import { ATTEMPT_FINISHED, ATTEMPT_IN_PROGRESS, ATTEMPT_TIME_UP, getQuestionPaletteState } from '../lib/attempts.js'
import { calculateScore, normalizeOutput } from '../lib/score.js'
import { starterCode } from '../lib/starterCode.js'
import { runJava } from '../runner/runner.js'
import SiteFooter from '../components/SiteFooter.jsx'
import SiteHeader from '../components/SiteHeader.jsx'

const editorOptions = {
  automaticLayout: true,
  minimap: { enabled: false },
  quickSuggestions: false,
  suggestOnTriggerCharacters: false,
  wordBasedSuggestions: 'off',
  snippetSuggestions: 'none',
  inlineSuggest: { enabled: false },
  parameterHints: { enabled: false },
  tabCompletion: 'off',
  fontSize: 13,
  lineHeight: 21,
  scrollBeyondLastLine: false,
  padding: { top: 14, bottom: 14 },
}

export default function ExamPage({ attemptId, test, onHome, onResult }) {
  const [attempt, setAttempt] = useState(null)
  const [progress, setProgress] = useState(null)
  const [clock, setClock] = useState(Date.now)
  const [isLoaded, setIsLoaded] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [isFinishing, setIsFinishing] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)
  const [requiresReload, setRequiresReload] = useState(false)
  const [status, setStatus] = useState('READY')
  const [consoleOutput, setConsoleOutput] = useState('Run your code to see output here.')
  const [autosaveError, setAutosaveError] = useState('')
  const [loadError, setLoadError] = useState('')
  const progressRef = useRef(null)
  const saveQueueRef = useRef(Promise.resolve())
  const saveTimerRef = useRef(null)
  const finishPromiseRef = useRef(null)

  const persistProgress = useCallback((snapshot) => {
    const save = saveQueueRef.current.catch(() => {}).then(async () => {
      const updated = await db.attempts.update(attemptId, snapshot)
      if (updated !== 1) {
        throw new Error(`Attempt ${attemptId} no longer exists.`)
      }
    })
    saveQueueRef.current = save
    save.then(() => setAutosaveError('')).catch((error) => {
      setAutosaveError(`Autosave failed: ${errorMessage(error)}`)
    })
    return save
  }, [attemptId])

  const flushProgress = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (progressRef.current) {
      await persistProgress(progressRef.current)
    }
  }, [persistProgress])

  useEffect(() => {
    let active = true
    db.attempts
      .get(attemptId)
      .then((savedAttempt) => {
        if (!savedAttempt) {
          throw new Error(`Attempt ${attemptId} was not found.`)
        }
        if (savedAttempt.status !== ATTEMPT_IN_PROGRESS) {
          onResult()
          return
        }

        const firstQuestion = test.questions[0]
        const currentQuestionId = savedAttempt.currentQuestionId ?? firstQuestion.id
        if (!test.questions.some((question) => question.id === currentQuestionId)) {
          throw new Error(`Question "${currentQuestionId}" is missing from this test.`)
        }

        const restoredProgress = {
          codeByQuestion: savedAttempt.codeByQuestion ??
            Object.fromEntries(test.questions.map((question) => [question.id, starterCode])),
          inputByQuestion: savedAttempt.inputByQuestion ??
            Object.fromEntries(test.questions.map((question) => [
              question.id,
              question.samples[0]?.input ?? '',
            ])),
          currentQuestionId,
          visitedQuestionIds: savedAttempt.visitedQuestionIds ?? [currentQuestionId],
          questionDeadlines: savedAttempt.questionDeadlines ?? {},
        }

        if (test.timerMode === 'test' && !Number.isFinite(savedAttempt.testDeadline)) {
          throw new Error('The saved test deadline is missing.')
        }
        if (
          test.timerMode === 'question' &&
          !Number.isFinite(restoredProgress.questionDeadlines[currentQuestionId])
        ) {
          throw new Error(`The saved deadline for question "${currentQuestionId}" is missing.`)
        }

        if (active) {
          progressRef.current = restoredProgress
          setAttempt(savedAttempt)
          setProgress(restoredProgress)
          setIsLoaded(true)
        }
      })
      .catch((error) => {
        if (active) setLoadError(`Could not resume attempt: ${errorMessage(error)}`)
      })

    return () => {
      active = false
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
    }
  }, [attemptId, onResult, test])

  useEffect(() => {
    if (!isLoaded || !progress || isFinishing || attempt?.status !== ATTEMPT_IN_PROGRESS) {
      return undefined
    }

    const snapshot = progress
    const timerId = window.setTimeout(() => {
      if (saveTimerRef.current === timerId) saveTimerRef.current = null
      persistProgress(snapshot).catch(() => {})
    }, 250)
    saveTimerRef.current = timerId
    return () => {
      window.clearTimeout(timerId)
      if (saveTimerRef.current === timerId) saveTimerRef.current = null
    }
  }, [attempt?.status, isFinishing, isLoaded, persistProgress, progress])

  useEffect(() => {
    const timerId = window.setInterval(() => setClock(Date.now()), 250)
    return () => window.clearInterval(timerId)
  }, [])

  const currentQuestion = progress
    ? test.questions.find((question) => question.id === progress.currentQuestionId)
    : null
  const activeDeadline = attempt && progress
    ? test.timerMode === 'test'
      ? attempt.testDeadline
      : progress.questionDeadlines[progress.currentQuestionId]
    : null
  const remainingMs = activeDeadline === null ? null : Math.max(0, activeDeadline - clock)
  const isTimeUp = remainingMs !== null && remainingMs <= 0
  const editorLocked =
    !isLoaded ||
    isBusy ||
    isFinishing ||
    requiresReload ||
    attempt?.status !== ATTEMPT_IN_PROGRESS ||
    isTimeUp

  const finishAttempt = useCallback((reason) => {
    if (finishPromiseRef.current) return finishPromiseRef.current
    if (!attempt || !progressRef.current || attempt.status !== ATTEMPT_IN_PROGRESS) {
      return Promise.resolve()
    }

    setIsFinishing(true)
    setStatus('EVALUATING')
    setConsoleOutput('Saving code and evaluating hidden tests...')

    const finishPromise = (async () => {
      await flushProgress()
      const savedAttempt = await db.attempts.get(attemptId)
      if (!savedAttempt) {
        throw new Error(`Attempt ${attemptId} no longer exists.`)
      }
      if (savedAttempt.status !== ATTEMPT_IN_PROGRESS) {
        onResult()
        return
      }

      const result = await evaluateSavedAttempt(test, savedAttempt, clock)
      const completedAt = clock
      const finalStatus = reason === 'TIME_UP' ? ATTEMPT_TIME_UP : ATTEMPT_FINISHED
      const updated = await db.attempts.update(attemptId, {
        ...progressRef.current,
        submittedAt: completedAt,
        status: finalStatus,
        result,
      })
      if (updated !== 1) {
        throw new Error(`Could not save result for attempt ${attemptId}.`)
      }
      onResult()
    })()

    finishPromiseRef.current = finishPromise
    finishPromise.catch((error) => {
      finishPromiseRef.current = null
      setIsFinishing(false)
      setStatus('FINISH ERROR')
      setConsoleOutput(`Could not finish this attempt: ${errorMessage(error)}`)
    })
    return finishPromise
  }, [attempt, attemptId, clock, flushProgress, onResult, test])

  useEffect(() => {
    if (
      isLoaded &&
      isTimeUp &&
      !isBusy &&
      !isFinishing &&
      !requiresReload &&
      attempt?.status === ATTEMPT_IN_PROGRESS
    ) {
      finishAttempt('TIME_UP')
    }
  }, [attempt?.status, finishAttempt, isBusy, isFinishing, isLoaded, isTimeUp, requiresReload])

  function updateProgress(patch) {
    const nextProgress = { ...progressRef.current, ...patch }
    progressRef.current = nextProgress
    setProgress(nextProgress)
    setAutosaveError('')
  }

  function handleCodeChange(value) {
    if (!currentQuestion || editorLocked) return
    updateProgress({
      codeByQuestion: {
        ...progressRef.current.codeByQuestion,
        [currentQuestion.id]: value,
      },
    })
    setStatus('READY')
    setConsoleOutput('Code changed. Autosaving...')
  }

  function handleInputChange(value) {
    if (!currentQuestion || editorLocked) return
    updateProgress({
      inputByQuestion: {
        ...progressRef.current.inputByQuestion,
        [currentQuestion.id]: value,
      },
    })
  }

  function navigateQuestion(questionId) {
    if (editorLocked || questionId === progress.currentQuestionId) return
    const nextQuestion = test.questions.find((question) => question.id === questionId)
    if (!nextQuestion) return

    const questionDeadlines = { ...progressRef.current.questionDeadlines }
    if (test.timerMode === 'question' && questionDeadlines[questionId] === undefined) {
      questionDeadlines[questionId] =
        clock + nextQuestion.durationMinutes * 60_000
    }
    const visitedQuestionIds = progressRef.current.visitedQuestionIds.includes(questionId)
      ? progressRef.current.visitedQuestionIds
      : [...progressRef.current.visitedQuestionIds, questionId]

    updateProgress({
      currentQuestionId: questionId,
      questionDeadlines,
      visitedQuestionIds,
    })
    setStatus('READY')
    setConsoleOutput('Run your code to see output here.')
  }

  async function handleRun() {
    if (editorLocked || !currentQuestion) return
    setIsBusy(true)
    setStatus('RUNNING')
    setConsoleOutput('Running your Java program...')

    try {
      const result = await runJava(
        progress.codeByQuestion[currentQuestion.id],
        progress.inputByQuestion[currentQuestion.id],
      )
      setStatus(result.status)
      setConsoleOutput(
        formatExecutionOutput(result) || (result.status === 'OK' ? '(No output)' : ''),
      )
      setRequiresReload(result.status === 'TLE')
      if (!['OK', 'CE', 'RE', 'TLE'].includes(result.status)) {
        setStatus('LOAD ERROR')
        setConsoleOutput(`Unexpected runner status: ${result.status}`)
      }
    } catch (error) {
      setStatus('LOAD ERROR')
      setConsoleOutput(`Could not load or communicate with the Java runtime.\n${errorMessage(error)}`)
    } finally {
      setIsBusy(false)
    }
  }

  async function handleLeave() {
    if (isBusy || isFinishing || requiresReload) return
    setIsLeaving(true)
    try {
      await flushProgress()
      onHome()
    } catch (error) {
      setAutosaveError(`Could not save before leaving: ${errorMessage(error)}`)
      setIsLeaving(false)
    }
  }

  function handleFinish() {
    const reason =
      activeDeadline !== null && clock >= activeDeadline ? 'TIME_UP' : 'FINISHED'
    finishAttempt(reason)
  }

  if (loadError) {
    return (
      <main className="app-shell">
        <SiteHeader onHome={onHome} center={test.title} />
        <div className="launch-error">
          <div className="notice notice-error" role="alert">{loadError}</div>
          <button className="secondary-button" type="button" onClick={onHome}>
            Back to home
          </button>
        </div>
        <SiteFooter />
      </main>
    )
  }

  if (!isLoaded || !attempt || !progress || !currentQuestion) {
    return (
      <main className="app-shell launch-state">
        <p>Loading saved attempt...</p>
        <SiteFooter />
      </main>
    )
  }

  return (
    <main className="app-shell exam-shell">
      <SiteHeader
        onHome={handleLeave}
        homeDisabled={isBusy || isFinishing || isLeaving || requiresReload}
        center={`${test.title} / Question ${test.questions.indexOf(currentQuestion) + 1} of ${test.questions.length}`}
      >
        <div className={`timer ${remainingMs <= 5 * 60_000 ? 'timer-warning' : ''} ${isTimeUp ? 'timer-expired' : ''}`}>
          <span className="timer-icon" aria-hidden="true" />
          <span className="timer-caption">
            {test.timerMode === 'test' ? 'TEST TIME' : 'QUESTION TIME'}
          </span>
          <strong>{formatTime(remainingMs)}</strong>
        </div>
      </SiteHeader>

      <section className="exam-main">
        <div className="exam-columns">
          <article className="question-card">
            <div className="question-kicker">
              <span>QUESTION {String(test.questions.indexOf(currentQuestion) + 1).padStart(2, '0')}</span>
              <span className="marks-pill">{currentQuestion.marks} marks</span>
            </div>
            <h1>{currentQuestion.title}</h1>
            <p className="question-description">{currentQuestion.statement}</p>

            <div className="question-section">
              <h2>Input format</h2>
              <p>{currentQuestion.inputFormat || 'Not specified.'}</p>
            </div>
            <div className="question-section">
              <h2>Output format</h2>
              <p>{currentQuestion.outputFormat || 'Not specified.'}</p>
            </div>
            {currentQuestion.constraints && (
              <div className="question-section">
                <h2>Constraints</h2>
                <p className="constraint-text">{currentQuestion.constraints}</p>
              </div>
            )}

            {currentQuestion.samples.length > 0 && (
              <div className="sample-box">
                {currentQuestion.samples.map((sample, index) => (
                  <div key={index}>
                    <h2>Sample {index + 1} input</h2>
                    <pre>{sample.input}</pre>
                    <h2 className="sample-output-label">Output</h2>
                    <pre>{sample.output}</pre>
                  </div>
                ))}
              </div>
            )}
          </article>

          <section className="coding-card" aria-label="Java coding workspace">
            <div className="editor-heading">
              <div className="file-tab">
                <span className="java-icon" aria-hidden="true">J</span>
                <span>Main.java</span>
              </div>
              <span className="language-label">JAVA 17</span>
            </div>
            <div className="editor-container">
              <Editor
                height="100%"
                language="java"
                theme="vs-dark"
                value={progress.codeByQuestion[currentQuestion.id] ?? starterCode}
                onChange={(value) => handleCodeChange(value ?? '')}
                options={{
                  ...editorOptions,
                  readOnly: editorLocked,
                }}
                loading={<div className="editor-loading">Loading editor...</div>}
              />
            </div>

            <div className="tool-panels">
              <section className="tool-panel input-tool">
                <div className="tool-heading">
                  <label htmlFor="custom-input">Custom input</label>
                  <span>STDIN</span>
                </div>
                <textarea
                  id="custom-input"
                  value={progress.inputByQuestion[currentQuestion.id] ?? ''}
                  onChange={(event) => handleInputChange(event.target.value)}
                  placeholder="Enter input for your program"
                  spellCheck="false"
                  disabled={editorLocked}
                />
              </section>

              <section className="tool-panel console-tool" aria-live="polite">
                <div className="tool-heading">
                  <h2>Console</h2>
                  <span className={`status-badge ${statusClass(status)}`}>
                    {(isBusy || isFinishing) && <span className="loading-dot" aria-hidden="true" />}
                    {status}
                  </span>
                </div>
                <pre className="console-output">{consoleOutput}</pre>
              </section>
            </div>
          </section>
        </div>

        <div className="question-palette" aria-label="Question palette">
          <div className="palette-questions">
            {test.questions.map((question, index) => {
              const state = getQuestionPaletteState(question.id, {
                ...attempt,
                ...progress,
              })
              return (
                <button
                  className={`palette-question palette-${state} ${question.id === currentQuestion.id ? 'palette-current' : ''}`}
                  key={question.id}
                  type="button"
                  onClick={() => navigateQuestion(question.id)}
                  disabled={isBusy || isFinishing || isTimeUp || isLeaving || requiresReload}
                  aria-label={`Question ${index + 1}: ${paletteLabel(state)}`}
                  aria-current={question.id === currentQuestion.id ? 'step' : undefined}
                >
                  {index + 1}
                </button>
              )
            })}
          </div>
          <div className="palette-legend" aria-label="Question status legend">
            <span><i className="legend-dot legend-not-visited" /> Not visited</span>
            <span><i className="legend-dot legend-attempted" /> Attempted</span>
            <span><i className="legend-dot legend-submitted" /> Submitted</span>
          </div>
        </div>

        {autosaveError && <div className="notice notice-error autosave-notice" role="alert">{autosaveError}</div>}
        {requiresReload && (
          <div className="notice notice-error runtime-reload-notice" role="alert">
            <span>Java execution exceeded the time limit. Reload this page before continuing.</span>
            <button
              className="secondary-button"
              type="button"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
          </div>
        )}

        <footer className="action-bar">
          <div className="action-feedback">
            {isTimeUp ? (
              <span className="time-up-message">Time is up. Finishing and locking your attempt...</span>
            ) : (
              <span>Code autosaves on this device.</span>
            )}
          </div>
          <div className="action-buttons">
            <button
              className="run-button"
              type="button"
              onClick={handleRun}
              disabled={isBusy || isFinishing || isTimeUp || isLeaving || requiresReload}
            >
              {isBusy ? <span className="button-spinner" /> : <span className="play-icon" aria-hidden="true" />}
              Run
            </button>
            <button
              className="submit-button"
              type="button"
              onClick={handleFinish}
              disabled={isBusy || isFinishing || isLeaving || requiresReload}
            >
              {isFinishing ? <span className="button-spinner" /> : null}
              Finish test
            </button>
          </div>
        </footer>
      </section>
      <SiteFooter />
    </main>
  )
}

async function evaluateSavedAttempt(test, savedAttempt, completedAt) {
  const questionResults = []
  let totalPassedCases = 0
  let totalCases = 0
  let evaluationError = ''
  let stopEvaluation = false

  for (const [questionIndex, question] of test.questions.entries()) {
    const caseResults = []
    let passedCases = 0
    totalCases += question.hiddenTests.length
    const code = savedAttempt.codeByQuestion[question.id] ?? starterCode

    for (const [caseIndex, hiddenTest] of question.hiddenTests.entries()) {
      if (stopEvaluation) {
        caseResults.push({ index: caseIndex, status: 'NOT RUN', details: '' })
        continue
      }

      let runResult
      try {
        runResult = await runJava(code, hiddenTest.input)
      } catch (error) {
        evaluationError = errorMessage(error)
        caseResults.push({
          index: caseIndex,
          status: 'LOAD ERROR',
          details: evaluationError,
        })
        stopEvaluation = true
        continue
      }

      if (!['OK', 'CE', 'RE', 'TLE'].includes(runResult.status)) {
        evaluationError = `Unexpected runner status: ${runResult.status}`
        caseResults.push({
          index: caseIndex,
          status: 'LOAD ERROR',
          details: evaluationError,
        })
        stopEvaluation = true
        continue
      }

      const passed =
        runResult.status === 'OK' &&
        normalizeOutput(runResult.output) === normalizeOutput(hiddenTest.output)
      if (passed) {
        passedCases += 1
        totalPassedCases += 1
      }
      caseResults.push({
        index: caseIndex,
        status: passed ? 'PASS' : runResult.status === 'OK' ? 'FAIL' : runResult.status,
        details: passed || runResult.status === 'OK' ? '' : formatExecutionOutput(runResult),
      })
    }

    questionResults.push({
      questionId: question.id,
      title: question.title,
      passedCases,
      totalCases: question.hiddenTests.length,
      marksEarned: calculateScore(
        question.marks,
        passedCases,
        question.hiddenTests.length,
      ),
      code,
      caseResults,
    })

    if (stopEvaluation) {
      for (const remainingQuestion of test.questions.slice(questionIndex + 1)) {
        totalCases += remainingQuestion.hiddenTests.length
        questionResults.push({
          questionId: remainingQuestion.id,
          title: remainingQuestion.title,
          passedCases: 0,
          totalCases: remainingQuestion.hiddenTests.length,
          marksEarned: 0,
          code: savedAttempt.codeByQuestion[remainingQuestion.id] ?? starterCode,
          caseResults: remainingQuestion.hiddenTests.map((_, index) => ({
            index,
            status: 'NOT RUN',
            details: '',
          })),
        })
      }
      break
    }
  }

  const marksEarned = questionResults.reduce(
    (sum, question) => sum + question.marksEarned,
    0,
  )
  return {
    passedCases: totalPassedCases,
    totalCases,
    marksEarned,
    totalMarks: test.questions.reduce((sum, question) => sum + question.marks, 0),
    totalTimeMs: Math.max(0, completedAt - savedAttempt.startedAt),
    evaluationError,
    questionResults,
  }
}

function formatTime(milliseconds) {
  if (milliseconds === null) return '--:--'
  const totalSeconds = Math.ceil(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0')
  const seconds = (totalSeconds % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

function statusClass(status) {
  if (status === 'OK') return 'status-ok'
  if (status === 'CE') return 'status-ce'
  if (status === 'READY') return 'status-idle'
  if (status === 'RUNNING' || status === 'EVALUATING') return 'status-progress'
  return 'status-error'
}

function paletteLabel(state) {
  return state === 'not-visited' ? 'not visited' : state
}

function formatExecutionOutput(result) {
  const parts = []
  if (result.output) parts.push(result.output)
  if (result.stderr) parts.push(`[stderr]\n${result.stderr}`)
  return parts.join(result.output ? '\n' : '')
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
