import { describe, expect, it } from 'vitest'
import { ReactiveEngineCore as ReactiveEngine } from './core'

describe('Issue #4: destroy() сигнала/computed не нарушает остальные зависимости подписчиков и LinkPool', () => {
  it('сохраняет реактивность остальных зависимостей computed после destroy() одного из источников', () => {
    const engine = new ReactiveEngine()
    const extra = engine.signal(1)
    const price = engine.signal(10)
    const double = engine.computed(() => price.value * 2)

    let useExtra = true
    const total = engine.computed(() => (useExtra ? extra.value : 0) + double.value)

    expect(total.value).toBe(21)

    useExtra = false
    extra.destroy()
    price.value = 20

    expect(total.value).toBe(40)
  })

  it('не повреждает ссылки в другом экземпляре ReactiveEngine через общий LinkPool', () => {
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
    const observed: number[] = []
    other.effect(() => {
      observed.push(s.value)
    })

    expect(observed).toEqual([1])

    price.value = 20
    s.value = 2

    expect(observed).toEqual([1, 2])
  })

  it('не создаёт бесконечный цикл при остановке эффектов после destroy() и создании новых эффектов', () => {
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
    const logA: number[] = []
    const logB: number[] = []

    other.effect(() => {
      logA.push(s.value)
    })
    other.effect(() => {
      logB.push(s.value)
    })

    s.value = 2

    expect(logA).toEqual([1, 2])
    expect(logB).toEqual([1, 2])
  })

  it('полностью очищает состояние сигнала/computed при destroy() и безопасно игнорирует повторный destroy()', () => {
    const engine = new ReactiveEngine()
    const s = engine.signal(1)
    s.destroy()
    expect(() => s.destroy()).not.toThrow()

    let runs = 0
    engine.effect(() => {
      void s.value
      runs++
    })
    s.value = 2

    expect(s.value).toBeUndefined()
    expect(runs).toBe(1)
  })
})
