import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { normalizeOutput } from '../src/lib/score.js'

const freeRoadFile = '/Users/shivammaurya/Downloads/free-road.json'
const freeRoad = JSON.parse(readFileSync(freeRoadFile, 'utf8'))
const freeRoadCases = freeRoad.questions.flatMap((question) => [
  ...question.samples.map((testCase, index) => ({
    ...testCase,
    label: `${question.id} sample ${index + 1}`,
  })),
  ...question.hiddenTests.map((testCase, index) => ({
    ...testCase,
    label: `${question.id} hidden ${index + 1}`,
  })),
])

const solution = `import java.util.*;

public class Main {
    static class Edge {
        int to;
        long cost;

        Edge(int to, long cost) {
            this.to = to;
            this.cost = cost;
        }
    }

    static class State implements Comparable<State> {
        int city;
        int usedFreeRoad;
        long distance;

        State(int city, int usedFreeRoad, long distance) {
            this.city = city;
            this.usedFreeRoad = usedFreeRoad;
            this.distance = distance;
        }

        public int compareTo(State other) {
            return Long.compare(distance, other.distance);
        }
    }

    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        int n = scanner.nextInt();
        int m = scanner.nextInt();
        List<Edge>[] graph = new ArrayList[n + 1];
        for (int city = 1; city <= n; city++) graph[city] = new ArrayList<>();
        for (int i = 0; i < m; i++) {
            int u = scanner.nextInt();
            int v = scanner.nextInt();
            long w = scanner.nextLong();
            graph[u].add(new Edge(v, w));
            graph[v].add(new Edge(u, w));
        }

        long[][] distance = new long[n + 1][2];
        for (long[] row : distance) Arrays.fill(row, Long.MAX_VALUE);
        distance[1][0] = 0;
        PriorityQueue<State> queue = new PriorityQueue<>();
        queue.add(new State(1, 0, 0));

        while (!queue.isEmpty()) {
            State current = queue.poll();
            if (current.distance != distance[current.city][current.usedFreeRoad]) continue;
            for (Edge edge : graph[current.city]) {
                if (current.distance + edge.cost < distance[edge.to][current.usedFreeRoad]) {
                    distance[edge.to][current.usedFreeRoad] =
                        current.distance + edge.cost;
                    queue.add(new State(
                        edge.to, current.usedFreeRoad, distance[edge.to][current.usedFreeRoad]
                    ));
                }
                if (current.usedFreeRoad == 0 &&
                    current.distance < distance[edge.to][1]) {
                    distance[edge.to][1] = current.distance;
                    queue.add(new State(edge.to, 1, current.distance));
                }
            }
        }

        long answer = Math.min(distance[n][0], distance[n][1]);
        System.out.println(answer == Long.MAX_VALUE ? -1 : answer);
    }
}`

test('imports free-road.json and logs every sample and hidden case', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await page.addInitScript(() => {
      window.__javaResults = []
      const NativeWorker = window.Worker
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args)
          this.addEventListener('message', (event) => {
            if (event.data?.type === 'result') {
              window.__javaResults.push(event.data.result)
            }
          })
        }
      }
    })
    await page.goto('/')
    await page.locator('input[type="file"]').setInputFiles(freeRoadFile)
    await expect(page.getByRole('status')).toHaveText('Imported 1 test.')
    await page.getByRole('button', { name: 'Start test' }).click()
    await expect(page.getByRole('button', { name: 'Start attempt' })).toBeEnabled()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    await expect(page.locator('.monaco-editor')).toBeVisible()
    await page.waitForFunction(() => window.monaco?.editor?.getModels()?.length > 0)
    await page.evaluate((source) => {
      window.monaco.editor.getModels()[0].setValue(source)
    }, solution)
    await page.waitForTimeout(500)

    for (const testCase of freeRoadCases) {
      await page.getByLabel('Custom input').fill(testCase.input)
      const beforeRun = await page.evaluate(() => ({
        startedAt: performance.now(),
        resultCount: window.__javaResults.length,
      }))
      await page.getByRole('button', { name: 'Run' }).click()
      await expect(page.locator('.status-badge')).toHaveText('RUNNING')
      await page.waitForFunction((resultCount) => {
        const status = document.querySelector('.status-badge')?.textContent?.trim()
        return window.__javaResults.length > resultCount || status !== 'RUNNING'
      }, beforeRun.resultCount, { timeout: 40_000 })

      const result = await page.evaluate(({ start, resultCount }) => ({
        result: window.__javaResults.length > resultCount
          ? window.__javaResults.at(-1)
          : {
          status: document.querySelector('.status-badge')?.textContent?.trim() ?? '',
          output: document.querySelector('.console-output')?.textContent ?? '',
          stderr: '',
          },
        elapsedMs: performance.now() - start,
      }), { start: beforeRun.startedAt, resultCount: beforeRun.resultCount })
      expect(result.result.stderr).toContain('unchecked or unsafe operations')
      const status = result.result.status === 'OK' &&
        normalizeOutput(result.result.output) === normalizeOutput(testCase.output)
        ? 'OK'
        : result.result.status === 'OK' ? 'WA' : result.result.status

      console.log(JSON.stringify({
        case: testCase.label,
        status,
        stdin: testCase.input,
        expected: JSON.stringify(testCase.output),
        actual: JSON.stringify(result.result.output),
        stderr: JSON.stringify(result.result.stderr),
        elapsedMs: Number(result.elapsedMs.toFixed(2)),
      }))
      expect(status, testCase.label).toBe('OK')
      if (result.result.status === 'TLE') {
        await page.reload()
        await expect(page.locator('.monaco-editor')).toBeVisible()
        await page.waitForFunction(() => window.monaco?.editor?.getModels()?.length > 0)
      }
    }
  } finally {
    await context.close()
  }
})
