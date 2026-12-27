import { useEffect, useState } from 'react'
import { db } from '../db.js'
import {
  createEmptyQuestion,
  TestFormatError,
  validateTestFormat,
} from '../lib/testFormat.js'
import SiteFooter from '../components/SiteFooter.jsx'
import SiteHeader from '../components/SiteHeader.jsx'

export default function TestBuilderPage({ initialTest, onBack, onSaved }) {
  const [test, setTest] = useState(initialTest)
  const [isReady, setIsReady] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [draftMessage, setDraftMessage] = useState('Loading draft...')

  useEffect(() => {
    let active = true
    async function loadDraft() {
      try {
        const draft = await db.drafts.get(initialTest.id)
        if (active && draft?.data) {
          setTest(draft.data)
        }
        if (active) {
          setDraftMessage(draft ? 'Draft restored' : 'New draft')
          setIsReady(true)
        }
      } catch (loadError) {
        if (active) {
          setError(`Could not load this draft: ${errorMessage(loadError)}`)
          setDraftMessage('Draft unavailable')
          setIsReady(true)
        }
      }
    }

    loadDraft()
    return () => {
      active = false
    }
  }, [initialTest.id])

  useEffect(() => {
    if (!isReady || isSaving) return undefined

    const timerId = window.setTimeout(async () => {
      setDraftMessage('Saving draft...')
      try {
        await db.drafts.put({
          id: test.id,
          updatedAt: Date.now(),
          data: test,
        })
        setDraftMessage('Draft saved')
      } catch (saveError) {
        setDraftMessage('Draft save failed')
        setError(`Could not save your draft: ${errorMessage(saveError)}`)
      }
    }, 500)

    return () => window.clearTimeout(timerId)
  }, [isReady, isSaving, test])

  function updateTest(field, value) {
    setTest((current) => ({ ...current, [field]: value }))
    setError('')
  }

  function updateQuestion(index, field, value) {
    setTest((current) => ({
      ...current,
      questions: current.questions.map((question, questionIndex) =>
        questionIndex === index ? { ...question, [field]: value } : question,
      ),
    }))
    setError('')
  }

  function addQuestion() {
    setTest((current) => ({
      ...current,
      questions: [...current.questions, createEmptyQuestion(current.questions.length)],
    }))
    setError('')
  }

  function removeQuestion(index) {
    setTest((current) => ({
      ...current,
      questions: current.questions.filter((_, questionIndex) => questionIndex !== index),
    }))
    setError('')
  }

  function updateCase(questionIndex, group, caseIndex, field, value) {
    setTest((current) => ({
      ...current,
      questions: current.questions.map((question, index) => {
        if (index !== questionIndex) return question
        return {
          ...question,
          [group]: question[group].map((testCase, itemIndex) =>
            itemIndex === caseIndex ? { ...testCase, [field]: value } : testCase,
          ),
        }
      }),
    }))
    setError('')
  }

  function addCase(questionIndex, group) {
    setTest((current) => ({
      ...current,
      questions: current.questions.map((question, index) =>
        index === questionIndex
          ? { ...question, [group]: [...question[group], { input: '', output: '' }] }
          : question,
      ),
    }))
    setError('')
  }

  function removeCase(questionIndex, group, caseIndex) {
    setTest((current) => ({
      ...current,
      questions: current.questions.map((question, index) =>
        index === questionIndex
          ? {
              ...question,
              [group]: question[group].filter((_, itemIndex) => itemIndex !== caseIndex),
            }
          : question,
      ),
    }))
    setError('')
  }

  async function handleBack() {
    setIsSaving(true)
    try {
      await db.drafts.put({
        id: test.id,
        updatedAt: Date.now(),
        data: test,
      })
      onBack()
    } catch (saveError) {
      setError(`Could not save this draft before leaving: ${errorMessage(saveError)}`)
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSave(event) {
    event.preventDefault()
    setError('')
    let validated
    try {
      validated = validateTestFormat(test)
    } catch (validationError) {
      setError(validationError instanceof TestFormatError
        ? validationError.message
        : errorMessage(validationError))
      return
    }

    setIsSaving(true)
    try {
      await db.transaction('rw', db.tests, db.drafts, async () => {
        await db.tests.put(validated)
        await db.drafts.delete(validated.id)
      })
      onSaved(validated)
    } catch (saveError) {
      setError(`Could not save this test: ${errorMessage(saveError)}`)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <main className="app-shell builder-shell">
      <SiteHeader onHome={handleBack} homeDisabled={!isReady || isSaving} center="Test builder">
        <span className="draft-status">{draftMessage}</span>
      </SiteHeader>

      <form className="builder-content" onSubmit={handleSave}>
        <div className="builder-title-row">
          <div>
            <p className="eyebrow">TEST BUILDER</p>
            <h1>{test.title || 'Untitled test'}</h1>
          </div>
          <div className="builder-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={handleBack}
              disabled={!isReady || isSaving}
            >
              Back
            </button>
            <button className="primary-button" type="submit" disabled={isSaving || !isReady}>
              {isSaving ? 'Saving...' : 'Save test'}
            </button>
          </div>
        </div>

        {error && <div className="notice notice-error" role="alert">{error}</div>}

        <section className="builder-section test-settings">
          <div className="builder-section-heading">
            <div>
              <p className="eyebrow">SETTINGS</p>
              <h2>Test details</h2>
            </div>
          </div>
          <div className="builder-fields settings-fields">
            <label className="field-group field-wide">
              <span>Test title</span>
              <input
                type="text"
                value={test.title}
                onChange={(event) => updateTest('title', event.target.value)}
                placeholder="For example, Arrays and strings"
                maxLength={120}
              />
            </label>
            <label className="field-group">
              <span>Timer mode</span>
              <select
                value={test.timerMode}
                onChange={(event) => updateTest('timerMode', event.target.value)}
              >
                <option value="test">One timer for the test</option>
                <option value="question">Timer per question</option>
              </select>
            </label>
            <label className="field-group">
              <span>Test duration (minutes)</span>
              <input
                type="number"
                min="1"
                step="1"
                value={test.durationMinutes}
                onChange={(event) => updateTest('durationMinutes', numericValue(event.target.value))}
              />
            </label>
          </div>
        </section>

        <div className="question-builder-list">
          {test.questions.map((question, index) => (
            <section className="builder-section question-builder" key={question.id}>
              <div className="builder-section-heading">
                <div>
                  <p className="eyebrow">QUESTION {String(index + 1).padStart(2, '0')}</p>
                  <h2>{question.title || `Question ${index + 1}`}</h2>
                </div>
                <button
                  className="text-button danger-text"
                  type="button"
                  onClick={() => removeQuestion(index)}
                  disabled={test.questions.length <= 1}
                >
                  Remove question
                </button>
              </div>

              <div className="builder-fields question-fields">
                <label className="field-group">
                  <span>Question title</span>
                  <input
                    type="text"
                    value={question.title}
                    onChange={(event) => updateQuestion(index, 'title', event.target.value)}
                    maxLength={120}
                  />
                </label>
                <label className="field-group">
                  <span>Marks</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={question.marks}
                    onChange={(event) => updateQuestion(index, 'marks', numericValue(event.target.value))}
                  />
                </label>
                <label className="field-group">
                  <span>Question duration (minutes)</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={question.durationMinutes}
                    onChange={(event) => updateQuestion(index, 'durationMinutes', numericValue(event.target.value))}
                  />
                </label>
                <label className="field-group field-wide">
                  <span>Problem statement</span>
                  <textarea
                    rows="4"
                    value={question.statement}
                    onChange={(event) => updateQuestion(index, 'statement', event.target.value)}
                  />
                </label>
                <label className="field-group">
                  <span>Input format</span>
                  <textarea
                    rows="3"
                    value={question.inputFormat}
                    onChange={(event) => updateQuestion(index, 'inputFormat', event.target.value)}
                  />
                </label>
                <label className="field-group">
                  <span>Output format</span>
                  <textarea
                    rows="3"
                    value={question.outputFormat}
                    onChange={(event) => updateQuestion(index, 'outputFormat', event.target.value)}
                  />
                </label>
                <label className="field-group field-wide">
                  <span>Constraints</span>
                  <textarea
                    rows="2"
                    value={question.constraints}
                    onChange={(event) => updateQuestion(index, 'constraints', event.target.value)}
                  />
                </label>
              </div>

              <CaseEditor
                title="Sample cases"
                description="Shown to the test taker."
                cases={question.samples}
                onAdd={() => addCase(index, 'samples')}
                onChange={(caseIndex, field, value) =>
                  updateCase(index, 'samples', caseIndex, field, value)}
                onRemove={(caseIndex) => removeCase(index, 'samples', caseIndex)}
              />
              <CaseEditor
                title="Hidden tests"
                description="Used for scoring and not shown in the question."
                cases={question.hiddenTests}
                onAdd={() => addCase(index, 'hiddenTests')}
                onChange={(caseIndex, field, value) =>
                  updateCase(index, 'hiddenTests', caseIndex, field, value)}
                onRemove={(caseIndex) => removeCase(index, 'hiddenTests', caseIndex)}
              />
            </section>
          ))}
        </div>

        <button className="add-question-button" type="button" onClick={addQuestion}>
          <span aria-hidden="true">+</span> Add question
        </button>
      </form>
      <SiteFooter />
    </main>
  )
}

function CaseEditor({ title, description, cases, onAdd, onChange, onRemove }) {
  return (
    <section className="case-editor">
      <div className="case-editor-heading">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <button className="secondary-button small-button" type="button" onClick={onAdd}>
          Add case
        </button>
      </div>
      <div className="case-list">
        {cases.map((testCase, index) => (
          <div className="case-row" key={index}>
            <div className="case-number">#{index + 1}</div>
            <label className="field-group">
              <span>Input</span>
              <textarea
                rows="3"
                value={testCase.input}
                onChange={(event) => onChange(index, 'input', event.target.value)}
              />
            </label>
            <label className="field-group">
              <span>Expected output</span>
              <textarea
                rows="3"
                value={testCase.output}
                onChange={(event) => onChange(index, 'output', event.target.value)}
              />
            </label>
            <button
              className="icon-button danger-button"
              type="button"
              onClick={() => onRemove(index)}
              disabled={cases.length <= 1}
              aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

function numericValue(value) {
  return value === '' ? '' : Number(value)
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
