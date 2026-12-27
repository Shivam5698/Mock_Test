export const TEST_SCHEMA_VERSION = 1

const TEST_FIELDS = [
  'schemaVersion',
  'id',
  'title',
  'timerMode',
  'durationMinutes',
  'questions',
]
const QUESTION_FIELDS = [
  'id',
  'title',
  'statement',
  'inputFormat',
  'outputFormat',
  'constraints',
  'marks',
  'durationMinutes',
  'samples',
  'hiddenTests',
]

export class TestFormatError extends Error {
  constructor(field, message) {
    super(`Invalid field "${field}": ${message}`)
    this.name = 'TestFormatError'
    this.field = field
  }
}

export function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID()
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function createEmptyQuestion(index = 0) {
  return {
    id: createId(),
    title: `Question ${index + 1}`,
    statement: '',
    inputFormat: '',
    outputFormat: '',
    constraints: '',
    marks: 100,
    durationMinutes: 30,
    samples: [{ input: '', output: '' }],
    hiddenTests: [{ input: '', output: '' }],
  }
}

export function createEmptyTest() {
  return {
    schemaVersion: TEST_SCHEMA_VERSION,
    id: createId(),
    title: '',
    timerMode: 'test',
    durationMinutes: 60,
    questions: [createEmptyQuestion()],
  }
}

export function validateTestFormat(value) {
  const root = assertObject(value, '$')
  assertExactKeys(root, TEST_FIELDS, '')

  if (root.schemaVersion !== TEST_SCHEMA_VERSION) {
    throw new TestFormatError('schemaVersion', `must be ${TEST_SCHEMA_VERSION}`)
  }

  const id = requireText(root.id, 'id')
  const title = requireText(root.title, 'title')
  if (root.timerMode !== 'test' && root.timerMode !== 'question') {
    throw new TestFormatError('timerMode', 'must be "test" or "question"')
  }

  const durationMinutes = requirePositiveInteger(root.durationMinutes, 'durationMinutes')
  const questions = requireArray(root.questions, 'questions', true).map((question, index) =>
    validateQuestion(question, `questions[${index}]`, root.timerMode),
  )

  const questionIds = new Set()
  questions.forEach((question, index) => {
    if (questionIds.has(question.id)) {
      throw new TestFormatError(`questions[${index}].id`, 'must be unique within the test')
    }
    questionIds.add(question.id)
  })

  return {
    schemaVersion: TEST_SCHEMA_VERSION,
    id,
    title,
    timerMode: root.timerMode,
    durationMinutes,
    questions,
  }
}

function validateQuestion(value, path, timerMode) {
  const question = assertObject(value, path)
  assertExactKeys(question, QUESTION_FIELDS, path)

  return {
    id: requireText(question.id, `${path}.id`),
    title: requireText(question.title, `${path}.title`),
    statement: requireText(question.statement, `${path}.statement`),
    inputFormat: requireString(question.inputFormat, `${path}.inputFormat`),
    outputFormat: requireString(question.outputFormat, `${path}.outputFormat`),
    constraints: requireString(question.constraints, `${path}.constraints`),
    marks: requirePositiveInteger(question.marks, `${path}.marks`),
    durationMinutes:
      timerMode === 'test' && question.durationMinutes === null
        ? null
        : requirePositiveInteger(question.durationMinutes, `${path}.durationMinutes`),
    samples: validateCases(question.samples, `${path}.samples`),
    hiddenTests: validateCases(question.hiddenTests, `${path}.hiddenTests`),
  }
}

function validateCases(value, path) {
  return requireArray(value, path, true).map((item, index) => {
    const itemPath = `${path}[${index}]`
    const testCase = assertObject(item, itemPath)
    assertExactKeys(testCase, ['input', 'output'], itemPath)
    return {
      input: requireString(testCase.input, `${itemPath}.input`),
      output: requireString(testCase.output, `${itemPath}.output`),
    }
  })
}

function assertObject(value, path) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TestFormatError(path, 'must be an object')
  }
  return value
}

function assertExactKeys(value, expected, path) {
  for (const field of expected) {
    if (!Object.hasOwn(value, field)) {
      throw new TestFormatError(path ? `${path}.${field}` : field, 'is required')
    }
  }

  for (const field of Object.keys(value)) {
    if (!expected.includes(field)) {
      throw new TestFormatError(path ? `${path}.${field}` : field, 'is not supported')
    }
  }
}

function requireArray(value, path, requireItems) {
  if (!Array.isArray(value)) {
    throw new TestFormatError(path, 'must be an array')
  }
  if (requireItems && value.length === 0) {
    throw new TestFormatError(path, 'must contain at least one item')
  }
  return value
}

function requireString(value, path) {
  if (typeof value !== 'string') {
    throw new TestFormatError(path, 'must be a string')
  }
  return value
}

function requireText(value, path) {
  const text = requireString(value, path)
  if (text.trim() === '') {
    throw new TestFormatError(path, 'must not be empty')
  }
  return text
}

function requirePositiveInteger(value, path) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TestFormatError(path, 'must be a positive integer')
  }
  return value
}
