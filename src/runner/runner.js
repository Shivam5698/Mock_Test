import runnerSource from './Runner.java?raw'

const EXECUTION_TIMEOUT_MS = 30_000
const RELOAD_REQUIRED_MESSAGE = 'Execution timed out. Reload this page before running Java again.'
let worker
let readyPromise
let resolveReady
let rejectReady
let nextRequestId = 0
let runtimeRequiresReload = false
let executionQueue = Promise.resolve()
const pendingRequests = new Map()

function disposeWorker(error) {
  const activeWorker = worker
  worker = null
  readyPromise = null
  const rejectInitialization = rejectReady
  resolveReady = null
  rejectReady = null
  activeWorker?.terminate()
  rejectInitialization?.(error)

  for (const [id, request] of pendingRequests) {
    clearTimeout(request.timeoutId)
    request.reject(error)
    pendingRequests.delete(id)
  }
}

function handleWorkerMessage(event) {
  if (event.currentTarget !== worker) return
  const message = event.data

  if (message?.type === 'ready') {
    resolveReady?.()
    resolveReady = null
    rejectReady = null
    return
  }

  if (message?.type === 'initialization-error') {
    disposeWorker(new Error(message.message))
    return
  }

  const request = pendingRequests.get(message?.id)
  if (!request) return
  pendingRequests.delete(message.id)
  clearTimeout(request.timeoutId)

  if (message.type === 'result') {
    if (message.result.status === 'TLE') {
      runtimeRequiresReload = true
      disposeWorker(new Error(RELOAD_REQUIRED_MESSAGE))
      request.resolve({
        ...message.result,
        output: message.result.output || RELOAD_REQUIRED_MESSAGE,
        stderr: message.result.stderr || '',
      })
      return
    }
    request.resolve(message.result)
    return
  }

  if (message.type === 'run-error') {
    request.reject(new Error(message.message))
  }
}

function handleWorkerError(event) {
  const message = event.message || 'The Java worker failed unexpectedly.'
  disposeWorker(new Error(message))
}

function ensureWorker() {
  if (runtimeRequiresReload) {
    return Promise.reject(new Error(RELOAD_REQUIRED_MESSAGE))
  }
  if (worker) return readyPromise

  try {
    worker = new Worker(new URL('./runner-worker.js', import.meta.url))
    const activeWorker = worker
    readyPromise = new Promise((resolve, reject) => {
      resolveReady = resolve
      rejectReady = reject
    }).catch((error) => {
      if (worker === activeWorker) disposeWorker(error)
      throw error
    })
    activeWorker.addEventListener('message', handleWorkerMessage)
    activeWorker.addEventListener('error', handleWorkerError)
    activeWorker.postMessage({ type: 'initialize', runnerSource })
    return readyPromise
  } catch (error) {
    disposeWorker(error)
    return Promise.reject(error)
  }
}

export function prepareJavaRunner() {
  return ensureWorker()
}

function requestExecution(code, input) {
  const id = ++nextRequestId
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      if (!pendingRequests.has(id)) return
      pendingRequests.delete(id)
      runtimeRequiresReload = true
      disposeWorker(new Error(RELOAD_REQUIRED_MESSAGE))
      resolve({ status: 'TLE', output: RELOAD_REQUIRED_MESSAGE, stderr: '' })
    }, EXECUTION_TIMEOUT_MS)

    pendingRequests.set(id, { resolve, reject, timeoutId })
    try {
      worker.postMessage({ type: 'run', id, code, input })
    } catch (error) {
      pendingRequests.delete(id)
      clearTimeout(timeoutId)
      reject(error)
    }
  })
}

export function runJava(code, input) {
  if (code.trim() === '') {
    return Promise.resolve({ status: 'CE', output: 'Main.java is empty.', stderr: '' })
  }

  const execution = executionQueue.then(async () => {
    await ensureWorker()
    return requestExecution(code, input)
  })
  executionQueue = execution.catch(() => {})
  return execution
}
