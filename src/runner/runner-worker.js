self.importScripts('https://cjrtnc.leaningtech.com/5.0/loader.js')

const runtimePromiseKey = Symbol.for('coding-mock-tests.cheerpj-runtime')
const runnerPromiseKey = Symbol.for('coding-mock-tests.cheerpj-runner')
let runnerSource = ''
let executionQueue = Promise.resolve()

function initializeRuntime() {
  if (!self[runtimePromiseKey]) {
    const pending = Promise.resolve()
      .then(() => {
        if (typeof self.cheerpjInit !== 'function') {
          throw new Error('CheerpJ loader is not available in the Java worker.')
        }
        return self.cheerpjInit({ version: 17 })
      })
      .catch((error) => {
        const message = errorMessage(error)
        if (/already initialized/i.test(message)) return
        if (self[runtimePromiseKey] === pending) {
          self[runtimePromiseKey] = null
        }
        throw error
      })
    self[runtimePromiseKey] = pending
  }

  return self[runtimePromiseKey]
}

async function compileRunner() {
  if (!self[runnerPromiseKey]) {
    const pending = (async () => {
      await initializeRuntime()
      await self.cheerpOSAddStringFile('/str/Runner.java', runnerSource)
      await self.cheerpjRunMain(
        'com.sun.tools.javac.Main',
        '',
        '-d',
        '/files/run',
        '/str/Runner.java',
      )
    })()
      .catch((error) => {
        if (self[runnerPromiseKey] === pending) {
          self[runnerPromiseKey] = null
        }
        throw error
      })
    self[runnerPromiseKey] = pending
  }

  return self[runnerPromiseKey]
}

async function executeJava(code, input) {
  if (code.trim() === '') {
    return { status: 'CE', output: 'Main.java is empty.' }
  }

  await compileRunner()
  await self.cheerpOSAddStringFile('/str/Main.java', code)
  await self.cheerpOSAddStringFile('/str/in.txt', input)
  await self.cheerpjRunMain('Runner', '/files/run', '/str', '/files')

  const resultBlob = await self.cjFileBlob('/files/result.txt')
  const resultText = await resultBlob.text()
  if (resultText === 'PENDING\n') {
    return {
      status: 'RE',
      output: 'The Java program exited before the runner could capture a result.',
    }
  }

  const lineBreak = resultText.indexOf('\n')
  if (lineBreak === -1) {
    throw new Error('Java runner returned an invalid result.')
  }
  const stderrBlob = await self.cjFileBlob('/files/stderr.txt')
  const stderr = await stderrBlob.text()

  return {
    status: resultText.slice(0, lineBreak).trim(),
    output: resultText.slice(lineBreak + 1),
    stderr,
  }
}

function runJava(code, input) {
  const execution = executionQueue.then(() => executeJava(code, input))
  executionQueue = execution.catch(() => {})
  return execution
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

self.addEventListener('message', async (event) => {
  const message = event.data
  if (message?.type === 'initialize') {
    runnerSource = message.runnerSource
    try {
      await compileRunner()
      self.postMessage({ type: 'ready' })
    } catch (error) {
      self.postMessage({ type: 'initialization-error', message: errorMessage(error) })
    }
    return
  }

  if (message?.type === 'run') {
    try {
      const result = await runJava(message.code, message.input)
      self.postMessage({ type: 'result', id: message.id, result })
    } catch (error) {
      self.postMessage({ type: 'run-error', id: message.id, message: errorMessage(error) })
    }
  }
})
