// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import React, { useState, memo } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ReactiveEngineCore } from '../core/core'
import { h, mount, For } from './index'

interface RowData {
  id: number
  label: string
  value: number
}

const ROW_COUNT = 1_000

function createInitialRows(count: number): RowData[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    label: `Row #${i + 1}`,
    value: i * 10,
  }))
}

const MemoRow = memo(function MemoRow({ id, label, value }: RowData) {
  return React.createElement(
    'tr',
    null,
    React.createElement('td', null, id),
    React.createElement('td', null, label),
    React.createElement('td', null, value)
  )
})

describe('Fair Benchmark: @pravosleva/reactive-engine/dom vs React 19 (Naive & React.memo)', () => {
  it(
    'сравнивает Mount, Point Update (1 row) и Batch Partial Update (every 10th row)',
    () => {
      const naiveRootEl = document.createElement('div')
      const memoRootEl = document.createElement('div')
      const reRootEl = document.createElement('div')
      document.body.appendChild(naiveRootEl)
      document.body.appendChild(memoRootEl)
      document.body.appendChild(reRootEl)

      // =========================================================================
      // 1. React 19 (Naive — без React.memo)
      // =========================================================================
      let setNaiveRows!: React.Dispatch<React.SetStateAction<RowData[]>>

      const NaiveReactTable: React.FC = () => {
        const [rows, setRows] = useState<RowData[]>(() => createInitialRows(ROW_COUNT))
        setNaiveRows = setRows

        return React.createElement(
          'table',
          null,
          React.createElement(
            'tbody',
            null,
            rows.map((r) =>
              React.createElement(
                'tr',
                { key: r.id },
                React.createElement('td', null, r.id),
                React.createElement('td', null, r.label),
                React.createElement('td', null, r.value)
              )
            )
          )
        )
      }

      const t0NaiveMount = performance.now()
      const naiveRoot = createRoot(naiveRootEl)
      flushSync(() => {
        naiveRoot.render(React.createElement(NaiveReactTable))
      })
      const naiveMountMs = performance.now() - t0NaiveMount

      // =========================================================================
      // 2. React 19 (Optimized — каждая строка обёрнута в React.memo)
      // =========================================================================
      let setMemoRows!: React.Dispatch<React.SetStateAction<RowData[]>>

      const MemoReactTable: React.FC = () => {
        const [rows, setRows] = useState<RowData[]>(() => createInitialRows(ROW_COUNT))
        setMemoRows = setRows

        return React.createElement(
          'table',
          null,
          React.createElement(
            'tbody',
            null,
            rows.map((r) =>
              React.createElement(MemoRow, {
                key: r.id,
                id: r.id,
                label: r.label,
                value: r.value,
              })
            )
          )
        )
      }

      const t0MemoMount = performance.now()
      const memoRoot = createRoot(memoRootEl)
      flushSync(() => {
        memoRoot.render(React.createElement(MemoReactTable))
      })
      const memoMountMs = performance.now() - t0MemoMount

      // =========================================================================
      // 3. @pravosleva/reactive-engine/dom (Zero-VDOM точечные сигналы)
      // =========================================================================
      const engine = new ReactiveEngineCore()
      const reRows = createInitialRows(ROW_COUNT).map((r) => ({
        id: r.id,
        label: engine.signal(r.label),
        value: engine.signal(r.value),
      }))
      const rowsSignal = engine.signal(reRows)

      const t0ReMount = performance.now()
      const reApp = mount(
        reRootEl,
        () =>
          h(
            'table',
            null,
            h(
              'tbody',
              null,
              For({
                each: rowsSignal,
                keyFn: (r) => r.id,
                children: (r) =>
                  h('tr', null, h('td', null, r.id), h('td', null, r.label), h('td', null, r.value)),
              })
            )
          ),
        engine
      )
      const reMountMs = performance.now() - t0ReMount

      expect(naiveRootEl.querySelectorAll('tr').length).toBe(ROW_COUNT)
      expect(memoRootEl.querySelectorAll('tr').length).toBe(ROW_COUNT)
      expect(reRootEl.querySelectorAll('tr').length).toBe(ROW_COUNT)

      // =========================================================================
      // 4. Сценарий A: Точечное обновление 1 строки (индекс 500), 500 итераций
      // =========================================================================
      const POINT_ITERS = 500
      const targetIdx = 500

      // Прогрев JIT
      for (let i = 0; i < 20; i++) {
        flushSync(() => {
          setNaiveRows((prev) =>
            prev.map((row, idx) => (idx === targetIdx ? { ...row, value: i } : row))
          )
        })
        flushSync(() => {
          setMemoRows((prev) =>
            prev.map((row, idx) => (idx === targetIdx ? { ...row, value: i } : row))
          )
        })
        reRows[targetIdx].value.value = i
      }

      const t0NaivePoint = performance.now()
      for (let i = 0; i < POINT_ITERS; i++) {
        flushSync(() => {
          setNaiveRows((prev) =>
            prev.map((row, idx) => (idx === targetIdx ? { ...row, value: 1000 + i } : row))
          )
        })
      }
      const naivePointMs = performance.now() - t0NaivePoint

      const t0MemoPoint = performance.now()
      for (let i = 0; i < POINT_ITERS; i++) {
        flushSync(() => {
          setMemoRows((prev) =>
            prev.map((row, idx) => (idx === targetIdx ? { ...row, value: 1000 + i } : row))
          )
        })
      }
      const memoPointMs = performance.now() - t0MemoPoint

      const t0RePoint = performance.now()
      for (let i = 0; i < POINT_ITERS; i++) {
        reRows[targetIdx].value.value = 1000 + i
      }
      const rePointMs = performance.now() - t0RePoint

      const expectedPoint = String(1000 + POINT_ITERS - 1)
      expect(naiveRootEl.querySelectorAll('tr')[targetIdx].children[2].textContent).toBe(
        expectedPoint
      )
      expect(memoRootEl.querySelectorAll('tr')[targetIdx].children[2].textContent).toBe(
        expectedPoint
      )
      expect(reRootEl.querySelectorAll('tr')[targetIdx].children[2].textContent).toBe(expectedPoint)

      // =========================================================================
      // 5. Сценарий B: Обновление каждой 10-й строки (100 строк за батч), 200 итераций
      // =========================================================================
      const PARTIAL_ITERS = 200

      const t0NaivePartial = performance.now()
      for (let i = 0; i < PARTIAL_ITERS; i++) {
        flushSync(() => {
          setNaiveRows((prev) =>
            prev.map((row, idx) => (idx % 10 === 0 ? { ...row, value: 5000 + i } : row))
          )
        })
      }
      const naivePartialMs = performance.now() - t0NaivePartial

      const t0MemoPartial = performance.now()
      for (let i = 0; i < PARTIAL_ITERS; i++) {
        flushSync(() => {
          setMemoRows((prev) =>
            prev.map((row, idx) => (idx % 10 === 0 ? { ...row, value: 5000 + i } : row))
          )
        })
      }
      const memoPartialMs = performance.now() - t0MemoPartial

      const t0RePartial = performance.now()
      for (let i = 0; i < PARTIAL_ITERS; i++) {
        engine.batch(() => {
          for (let idx = 0; idx < ROW_COUNT; idx += 10) {
            reRows[idx].value.value = 5000 + i
          }
        })
      }
      const rePartialMs = performance.now() - t0RePartial

      const expectedPartial = String(5000 + PARTIAL_ITERS - 1)
      expect(naiveRootEl.querySelectorAll('tr')[0].children[2].textContent).toBe(expectedPartial)
      expect(memoRootEl.querySelectorAll('tr')[0].children[2].textContent).toBe(expectedPartial)
      expect(reRootEl.querySelectorAll('tr')[0].children[2].textContent).toBe(expectedPartial)

      console.table([
        {
          Scenario: '1. Mount (1,000 rows)',
          'React 19 Naive (ms)': Number(naiveMountMs.toFixed(2)),
          'React 19 Memo (ms)': Number(memoMountMs.toFixed(2)),
          'RE DOM (ms)': Number(reMountMs.toFixed(2)),
          'Speedup vs Memo': `${(memoMountMs / Math.max(reMountMs, 0.001)).toFixed(1)}×`,
        },
        {
          Scenario: `2. Point Update (1 row × ${POINT_ITERS})`,
          'React 19 Naive (ms)': Number(naivePointMs.toFixed(2)),
          'React 19 Memo (ms)': Number(memoPointMs.toFixed(2)),
          'RE DOM (ms)': Number(rePointMs.toFixed(2)),
          'Speedup vs Memo': `${(memoPointMs / Math.max(rePointMs, 0.001)).toFixed(1)}×`,
        },
        {
          Scenario: `3. Every 10th Row (100 rows × ${PARTIAL_ITERS})`,
          'React 19 Naive (ms)': Number(naivePartialMs.toFixed(2)),
          'React 19 Memo (ms)': Number(memoPartialMs.toFixed(2)),
          'RE DOM (ms)': Number(rePartialMs.toFixed(2)),
          'Speedup vs Memo': `${(memoPartialMs / Math.max(rePartialMs, 0.001)).toFixed(1)}×`,
        },
      ])

      flushSync(() => {
        naiveRoot.unmount()
        memoRoot.unmount()
      })
      reApp.unmount()
    },
    60_000
  )
})
