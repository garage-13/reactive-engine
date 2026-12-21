#!/usr/bin/env bash
set -euo pipefail

OUT_FILE="scripts/repro-issue-4.mjs"
mkdir -p "$(dirname "$OUT_FILE")"

cat << 'EOF' > "$OUT_FILE"
import assert from 'node:assert/strict'
import { ReactiveEngine } from '@pravosleva/reactive-engine'

console.log('=== Issue #4 Verification Suite ===\n')

// -----------------------------------------------------------------------------
// Case 1: Destroying one source signal must not sever remaining dependencies
//         of a computed node.
// -----------------------------------------------------------------------------
{
  const engine = new ReactiveEngine()
  const extra = engine.signal(1)
  const price = engine.signal(10)
  const double = engine.computed(() => price.value * 2)

  let useExtra = true
  const total = engine.computed(() => (useExtra ? extra.value : 0) + double.value)

  assert.equal(total.value, 21, 'Initial computed value should be 21')

  useExtra = false
  extra.destroy()
  price.value = 20

  assert.equal(
    total.value,
    40,
    `Expected total.value to update to 40 after extra.destroy(), got ${total.value}`
  )
  console.log('✔ Case 1 passed: Sibling dependencies preserved after source .destroy()')
}

// -----------------------------------------------------------------------------
// Case 2: Destroying a source signal with multiple subscribers must not corrupt
//         the shared LinkPool for other ReactiveEngine instances.
// -----------------------------------------------------------------------------
{
  const engine = new ReactiveEngine()
  const extra = engine.signal(1)
  const price = engine.signal(10)

  let useExtra = true
  engine.effect(() => {
    if (useExtra) void extra.value
    void price.value
  })
  engine.effect(() => {
    if (useExtra) void extra.value
    void price.value
  })

  useExtra = false
  extra.destroy()

  const other = new ReactiveEngine()
  const s = other.signal(1)
  const log = []
  other.effect(() => {
    log.push(s.value)
  })

  price.value = 20
  s.value = 2

  assert.deepEqual(
    log,
    [1,2],
    `Expected isolated engine subscriber to receive, got ${JSON.stringify(log)}`
  )
  console.log('✔ Case 2 passed: Shared LinkPool remains uncorrupted across engine instances')
}

// -----------------------------------------------------------------------------
// Case 3: Disposing effects after a source signal was destroyed must not return
//         the same NodeLink twice or cause an infinite loop on later writes.
// -----------------------------------------------------------------------------
{
  // Watchdog timer to abort if an infinite loop ever occurs
  const watchdog = setTimeout(() => {
    console.error('❌ Case 3 failed: Infinite loop detected during signal update!')
    process.exit(1)
  }, 1500)
  watchdog.unref()

  const engine = new ReactiveEngine()
  const extra = engine.signal(1)
  const price = engine.signal(10)

  let useExtra = true
  const stop1 = engine.effect(() => {
    if (useExtra) void extra.value
    void price.value
  })
  const stop2 = engine.effect(() => {
    if (useExtra) void extra.value
    void price.value
  })

  useExtra = false
  extra.destroy()
  stop1()
  stop2()

  const other = new ReactiveEngine()
  const s = other.signal(1)
  const observed = []
  other.effect(() => observed.push(['A', s.value]))
  other.effect(() => observed.push(['B', s.value]))

  s.value = 2

  clearTimeout(watchdog)
  assert.deepEqual(observed, [
    ['A', 1],
    ['B', 1],
    ['A', 2],
    ['B', 2],
  ])
  console.log('✔ Case 3 passed: No duplicate LinkPool entries and no infinite loop')
}

console.log('\nAll Issue #4 reproduction scenarios passed cleanly!')
EOF

echo "Generated $OUT_FILE. Running verification..."
node "$OUT_FILE"
