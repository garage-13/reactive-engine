// Запуск (после yarn build):
// node --expose-gc --single-threaded --max-semi-space-size=64 probe.mjs
//
// Для проверки отсутствия сборок мусора в измеренном окне:
// node --expose-gc --single-threaded --max-semi-space-size=64 --trace-gc probe.mjs

import { ReactiveEngineCore } from './dist/index.mjs'

function measure(label, iterations, warmupFn, runFn) {
  for (let i = 0; i < iterations; i++) warmupFn(i)

  globalThis.gc()
  globalThis.gc()
  const h0 = process.memoryUsage().heapUsed

  for (let i = 0; i < iterations; i++) runFn(i)

  const h1 = process.memoryUsage().heapUsed
  const bytesPerOp = (h1 - h0) / iterations
  console.log(`${label.padEnd(42)} -> ${bytesPerOp.toFixed(3)} B / op`)
}

const N = 1_000_000
const engine = new ReactiveEngineCore()
const acc = new Float64Array(1)

// 1. Signal write + Effect flush (проверяет EffectScheduler и workBuffer)
const s1 = engine.signal(0)
engine.effect(() => {
  acc[0] += s1.value
})
measure('1. Signal -> Effect', N, (i) => {
  s1.value = i + 1
}, (i) => {
  s1.value = N + i + 1
})

// 2. Effect re-run with single cleanup (проверяет _cleanupSingle без Set/Array.from)
const s2 = engine.signal(0)
const noopCleanup = () => {}
engine.effect(() => {
  acc[0] += s2.value
  return noopCleanup
})
measure('2. Effect with single cleanup', N, (i) => {
  s2.value = i + 1
}, (i) => {
  s2.value = N + i + 1
})

// 3. Batch updates (проверяет batchedSignals + batchedCount без .length = 0)
const b1 = engine.signal(0)
const b2 = engine.signal(0)
engine.effect(() => {
  acc[0] += b1.value + b2.value
})
measure('3. Batch (2 signals -> 1 effect)', N, (i) => {
  engine.batch(() => {
    b1.value = i + 1
    b2.value = i + 2
  })
}, (i) => {
  engine.batch(() => {
    b1.value = N + i + 1
    b2.value = N + i + 2
  })
})

// 4. Diamond graph: Signal -> 2 Computed -> Effect (проверяет LinkPool и cursor)
const src = engine.signal(1)
const c1 = engine.computed(() => src.value * 2)
const c2 = engine.computed(() => src.value + 10)
engine.effect(() => {
  acc[0] += c1.value + c2.value
})
measure('4. Diamond (Signal -> 2 Computed -> Eff)', N, (i) => {
  src.value = i + 1
}, (i) => {
  src.value = N + i + 1
})
