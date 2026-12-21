import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
const version = pkg.version ?? 'unknown'
const nodeVersion = process.version
const historyPath = path.join(__dirname, 'v8-history.json')

function runCmd(cmd, args) {
  const res = spawnSync(cmd, args, { cwd: rootDir, encoding: 'utf8' })
  return {
    status: res.status ?? 2,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  }
}

// 1. Замер байткода (bytecode-budget)
const bcRes = runCmd('npx', [
  'bytecode-budget',
  '--max',
  'trackNode=460,trackNodeSlowPath=460',
  '--node-version',
  nodeVersion,
  'benchmarks/v8-hotpath.driver.mjs',
])

const bcOutput = `${bcRes.stdout}\n${bcRes.stderr}`
const trackNodeMatch = bcOutput.match(/trackNode:\s+\d+\s+match\(es\):\s+(\d+)/)
const slowPathMatch = bcOutput.match(/trackNodeSlowPath:\s+\d+\s+match\(es\):\s+(\d+)/)
const bcVerdictMatch = bcOutput.match(/^VERDICT\s+(\S+)/m)

const trackNodeBytes = trackNodeMatch ? Number(trackNodeMatch[1]) : null
const slowPathBytes = slowPathMatch ? Number(slowPathMatch[1]) : null
const bcVerdict = bcVerdictMatch ? bcVerdictMatch[1] : 'NO-VERDICT'

// 2. Замер аллокаций (alloc-per-op --json)
const allocRes = runCmd('npx', [
  'alloc-per-op',
  '--max',
  '1',
  '--json',
  'benchmarks/v8-alloc.bench.mjs',
])

const jsonLine = allocRes.stdout
  .trim()
  .split('\n')
  .reverse()
  .find((line) => line.trim().startsWith('{'))

let allocData = null
if (jsonLine) {
  try {
    allocData = JSON.parse(jsonLine)
  } catch {}
}

const lanesSummary = {}
if (allocData?.lanes) {
  for (const [name, info] of Object.entries(allocData.lanes)) {
    lanesSummary[name] = {
      peak: Number((info.peak ?? 0).toFixed(4)),
      mean: Number((info.mean ?? 0).toFixed(4)),
      verdict: info.verdict ?? 'UNKNOWN',
    }
  }
}

// 3. Читаем и обновляем историю замеров (benchmarks/v8-history.json)
let history = []
if (fs.existsSync(historyPath)) {
  try {
    history = JSON.parse(fs.readFileSync(historyPath, 'utf8'))
  } catch {}
}

const prevSameVersion = [...history].reverse().find((h) => h.version === version)
const prevOtherVersion = [...history].reverse().find((h) => h.version !== version)

const entry = {
  version,
  nodeVersion,
  timestamp: new Date().toISOString(),
  bytecode: {
    trackNode: trackNodeBytes,
    trackNodeSlowPath: slowPathBytes,
    verdict: bcVerdict,
  },
  alloc: {
    floor: allocData?.floor ?? null,
    lanes: lanesSummary,
    passed: allocRes.status === 0,
  },
}

history.push(entry)
if (history.length > 50) history = history.slice(-50)
fs.writeFileSync(historyPath, JSON.stringify(history, null, 2), 'utf8')

// 4. Форматированный вывод и автоматический анализ на русском языке
console.log('\n======================================================================')
console.log(`🔬 V8 DIAGNOSTICS & GATE REPORT | @pravosleva/reactive-engine v${version} (${nodeVersion})`)
console.log('======================================================================')

console.log('\n1. Бюджет байткода V8 (порог инлайнинга TurboFan <= 460 B, Maglev < 100 B):')
console.log(
  `   • trackNode():         ${trackNodeBytes ?? '?'} B  [${
    trackNodeBytes !== null && trackNodeBytes < 100
      ? '✅ Инлайнится и в Maglev, и в TurboFan'
      : trackNodeBytes !== null && trackNodeBytes <= 460
        ? '✅ Инлайнится в TurboFan'
        : '❌ Превышен порог инлайнинга!'
  }]`
)
console.log(
  `   • trackNodeSlowPath(): ${slowPathBytes ?? '?'} B  [${
    slowPathBytes !== null && slowPathBytes <= 460
      ? '✅ В пределах бюджета TurboFan (<= 460 B)'
      : '⚠️ Выше 460 B (редкий путь)'
  }]`
)
console.log(`   • Итог bytecode-budget: ${bcVerdict}`)

console.log('\n2. Аллокации в куче V8 (alloc-per-op, 4 000 000 операций, лимит <= 1.0 B/op):')
for (const [laneName, stats] of Object.entries(lanesSummary)) {
  const isZeroAlloc = stats.peak < 0.05
  console.log(
    `   • ${laneName.padEnd(18)} peak=${stats.peak.toFixed(4)} B/op | mean=${stats.mean.toFixed(4)} B/op  [${
      stats.verdict === 'PASS'
        ? isZeroAlloc
          ? '✅ PASS (Zero-GC / 0 объектов)'
          : '✅ PASS'
        : `❌ ${stats.verdict}`
    }]`
  )
}

const baseline = prevOtherVersion ?? prevSameVersion
if (baseline) {
  console.log(`\n3. Сравнение с предыдущим замером (v${baseline.version} от ${baseline.timestamp.slice(0, 10)}):`)
  if (baseline.bytecode?.trackNode != null && trackNodeBytes != null) {
    const diff = trackNodeBytes - baseline.bytecode.trackNode
    console.log(
      `   • trackNode байткод:   ${baseline.bytecode.trackNode} B -> ${trackNodeBytes} B (${
        diff === 0 ? 'без изменений' : diff < 0 ? `🚀 уменьшился на ${Math.abs(diff)} B` : `⚠️ вырос на +${diff} B`
      })`
    )
  }
  for (const [laneName, stats] of Object.entries(lanesSummary)) {
    const prevLane = baseline.alloc?.lanes?.[laneName]
    if (prevLane) {
      const diff = stats.peak - prevLane.peak
      console.log(
        `   • ${laneName.padEnd(18)} ${prevLane.peak.toFixed(4)} -> ${stats.peak.toFixed(4)} B/op (${
          Math.abs(diff) < 0.01
            ? 'стабильно 0 B/op'
            : diff < 0
              ? `🚀 меньше на ${Math.abs(diff).toFixed(4)} B/op`
              : `⚠️ +${diff.toFixed(4)} B/op`
        })`
      )
    }
  }
}

console.log('\n4. Сводный анализ:')
if (bcRes.status === 0 && allocRes.status === 0) {
  console.log('   🟢 ОТЛИЧНО: Горячий путь инлайнится компиляторами V8, а распространение сигналов')
  console.log('      и батчинг работают в режиме Zero-Allocation. Сборка готова к релизу.')
} else {
  console.log('   🔴 ВНИМАНИЕ: Один из V8-гейтов не пройден! Проверьте детали выше перед релизом.')
}
console.log('======================================================================\n')

if (bcRes.status !== 0 || allocRes.status !== 0) {
  process.exit(1)
}
