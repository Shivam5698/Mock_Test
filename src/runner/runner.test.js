import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('Java runner entry point', () => {
  it('returns a compile error for empty source without starting the worker', async () => {
    let workerCreated = false
    vi.stubGlobal('Worker', class {
      constructor() {
        workerCreated = true
      }
    })
    const { runJava } = await import('./runner.js')

    await expect(runJava(' \n\t', '')).resolves.toEqual({
      status: 'CE',
      output: 'Main.java is empty.',
      stderr: '',
    })
    expect(workerCreated).toBe(false)
  })

  it('returns the result received from the Java worker', async () => {
    const worker = createWorkerMock((message, instance) => {
      if (message.type === 'initialize') {
        queueMicrotask(() => instance.emit({ type: 'ready' }))
      } else if (message.type === 'run') {
        queueMicrotask(() => instance.emit({
          type: 'result',
          id: message.id,
          result: { status: 'RE', output: 'ArithmeticException', stderr: '' },
        }))
      }
    })
    vi.stubGlobal('Worker', worker.Worker)
    const { runJava } = await import('./runner.js')

    await expect(runJava('public class Main {}', '')).resolves.toEqual({
      status: 'RE',
      output: 'ArithmeticException',
      stderr: '',
    })
    expect(worker.instance.postMessage.mock.calls[0][0].runnerSource).toContain('class Runner')
  })

  it('reports TLE and terminates the worker when execution does not complete', async () => {
    vi.useFakeTimers()
    const worker = createWorkerMock((message, instance) => {
      if (message.type === 'initialize') {
        queueMicrotask(() => instance.emit({ type: 'ready' }))
      }
    })
    vi.stubGlobal('Worker', worker.Worker)
    const { runJava } = await import('./runner.js')

    const result = runJava('public class Main {}', '')
    await vi.advanceTimersByTimeAsync(0)
    expect(worker.instance.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'run' }),
    )
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(result).resolves.toEqual({
      status: 'TLE',
      output: 'Execution timed out. Reload this page before running Java again.',
      stderr: '',
    })
    expect(worker.instance.terminate).toHaveBeenCalledOnce()
    await expect(runJava('public class Main {}', '')).rejects.toThrow(
      'Execution timed out. Reload this page before running Java again.',
    )
  })
})

function createWorkerMock(onPostMessage) {
  const instance = {
    listeners: new Map(),
    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? []
      listeners.push(listener)
      this.listeners.set(type, listeners)
    },
    emit(data) {
      for (const listener of this.listeners.get('message') ?? []) {
        listener({ currentTarget: this, data })
      }
    },
    postMessage: vi.fn((message) => onPostMessage(message, instance)),
    terminate: vi.fn(),
  }
  return {
    instance,
    Worker: class {
      constructor() {
        return instance
      }
    },
  }
}
