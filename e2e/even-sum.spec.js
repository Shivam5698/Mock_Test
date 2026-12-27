import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const evenSumFile = fileURLToPath(new URL('./even-sum.json', import.meta.url))
const correctCode = `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();
        long sum = 0;
        for (int i = 0; i < n; i++) {
            long x = sc.nextLong();
            if (x % 2 == 0) sum += x;
        }
        System.out.println(sum);
    }
}`
const slowCorrectCode = correctCode.replace(
  'public static void main(String[] args) {',
  'public static void main(String[] args) throws InterruptedException {\n        Thread.sleep(1500);',
)

test.describe.serial('Even Sum Check end-to-end scenarios', () => {
  let context
  let page

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
    })
    page = await context.newPage()
    await page.goto('http://127.0.0.1:4173')
  })

  test.afterAll(async () => {
    await context?.close()
  })

  test('imports the exact JSON fixture', async () => {
    await page.locator('input[type="file"]').setInputFiles(evenSumFile)
    const feedback = page.locator('[role="status"], [role="alert"]').first()
    await expect(feedback).toBeVisible()
    await expect(feedback).toHaveText('Imported 1 test.')
  })

  test('a) correct solution passes sample and all hidden cases', async () => {
    await startAttempt(page)
    await setEditorCode(page, correctCode)
    await page.getByLabel('Custom input').fill('5\n1 2 3 4 5')
    await runAndExpect(page, 'OK')
    await expect(page.locator('.console-output')).toHaveText('6')
    await finishAndExpect(page, 4, 100)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('b) int arithmetic loses only the overflow case', async () => {
    const intCode = correctCode
      .replace('long sum', 'int sum')
      .replace('long x = sc.nextLong()', 'int x = sc.nextInt()')
    await startAttempt(page)
    await setEditorCode(page, intCode)
    await finishAndExpect(page, 3, 75)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('c) trailing output spaces are ignored', async () => {
    const trailingSpaceCode = correctCode.replace(
      'System.out.println(sum);',
      'System.out.println(sum + " ");',
    )
    await startAttempt(page)
    await setEditorCode(page, trailingSpaceCode)
    await finishAndExpect(page, 4, 100)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('d) a missing semicolon is a compile error', async () => {
    const compileErrorCode = correctCode.replace('long sum = 0;', 'long sum = 0')
    await startAttempt(page)
    await setEditorCode(page, compileErrorCode)
    await runAndExpect(page, 'CE')
    await finishAndExpect(page, 0, 0)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('e) division by zero is a runtime error', async () => {
    const runtimeErrorCode = `public class Main {
    public static void main(String[] args) {
        int z = 1 / 0;
    }
}`
    await startAttempt(page)
    await setEditorCode(page, runtimeErrorCode)
    await runAndExpect(page, 'RE')
    await finishAndExpect(page, 0, 0)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('f) reload during execution restores code and deadline', async () => {
    await startAttempt(page)
    await setEditorCode(page, slowCorrectCode)
    await page.waitForTimeout(500)
    const timerBefore = await timerSeconds(page)
    await page.getByRole('button', { name: 'Run' }).click()
    await expect(page.locator('.status-badge')).toHaveText('RUNNING')
    await page.reload()
    await expect(page.locator('.monaco-editor')).toBeVisible()
    await page.waitForFunction(() => window.monaco?.editor?.getModels()?.length > 0)
    await expect.poll(() =>
      page.evaluate(() => window.monaco.editor.getModels()[0].getValue()),
    ).toBe(slowCorrectCode)
    const timerAfter = await timerSeconds(page)
    expect(timerAfter).toBeLessThanOrEqual(timerBefore)
    expect(timerBefore - timerAfter).toBeLessThan(5)
  })

  test('g) Finish displays the latest score', async () => {
    await finishAndExpect(page, 4, 100)
    await page.getByRole('button', { name: 'Back to tests' }).click()
    await expect(page.locator('.attempt-indicator')).toHaveText('Latest score: 100 / 100')
  })

  test('empty source returns CE', async () => {
    await startAttempt(page)
    await setEditorCode(page, '')
    await runAndExpect(page, 'CE')
    await finishAndExpect(page, 0, 0)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('huge output is capped at 20,000 bytes', async () => {
    const hugeOutputCode = `public class Main {
    public static void main(String[] args) {
        System.out.print("x".repeat(50000));
    }
}`
    await startAttempt(page)
    await setEditorCode(page, hugeOutputCode)
    await runAndExpect(page, 'OK')
    const output = await page.locator('.console-output').innerText()
    expect(output).toHaveLength(20_000)
    expect(output).toMatch(/^x+$/)
    await finishAndExpect(page, 0, 0)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('System.exit is contained as RE', async () => {
    const systemExitCode = `public class Main {
    public static void main(String[] args) {
        System.exit(2);
    }
}`
    await startAttempt(page)
    await setEditorCode(page, systemExitCode)
    await runAndExpect(page, 'RE')
    await expect(page.locator('.console-output')).toContainText('System.exit(2) is not allowed.')
    await finishAndExpect(page, 0, 0)
    await page.getByRole('button', { name: 'Back to tests' }).click()
  })

  test('h) a fresh page reports TLE for an infinite loop', async () => {
    const freshPage = await context.newPage()
    try {
      await freshPage.goto('http://127.0.0.1:4173')
      await startAttempt(freshPage)
      await setEditorCode(
        freshPage,
        'public class Main { public static void main(String[] args) { while (true) {} } }',
      )
      await freshPage.getByRole('button', { name: 'Run' }).click()
      await expect(freshPage.locator('.status-badge')).toHaveText('TLE')
      await expect(freshPage.locator('.runtime-reload-notice')).toContainText(
        'Reload this page before continuing.',
      )
      await expect(freshPage.getByRole('button', { name: 'Reload page' })).toBeVisible()
    } finally {
      await freshPage.close()
    }
  })
})

async function startAttempt(page) {
  await page.getByRole('button', { name: 'Start test' }).click()
  await expect(page.getByRole('button', { name: 'Start attempt' })).toBeEnabled()
  await page.getByRole('button', { name: 'Start attempt' }).click()
  await expect(page.locator('.monaco-editor')).toBeVisible()
  await page.waitForFunction(() => window.monaco?.editor?.getModels()?.length > 0)
}

async function setEditorCode(page, code) {
  await page.evaluate((source) => {
    window.monaco.editor.getModels()[0].setValue(source)
  }, code)
  await page.waitForTimeout(500)
}

async function runAndExpect(page, status) {
  await page.getByRole('button', { name: 'Run' }).click()
  await expect(page.locator('.status-badge')).toHaveText(status)
}

async function finishAndExpect(page, passedCases, marks) {
  await page.getByRole('button', { name: 'Finish test' }).click()
  await expect(page.locator('.result-content')).toBeVisible()
  await expect(page.locator('.result-summary')).toContainText(`${passedCases} / 4`)
  await expect(page.locator('.result-score')).toContainText(`${marks} / 100`)
}

async function timerSeconds(page) {
  const timer = await page.locator('.timer strong').innerText()
  const [minutes, seconds] = timer.split(':').map(Number)
  return minutes * 60 + seconds
}
