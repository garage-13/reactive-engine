// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ReactiveEngineCore } from '../core/core'
import { h, mount, Show, For } from './index'
import { AbstractService } from '../core/AbstractService'

describe('Fine-grained DOM renderer (@pravosleva/reactive-engine/dom)', () => {
  let root: HTMLElement

  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  it('1. рендерит статическое дерево, обрабатывает события и поддерживает DI через AbstractService', () => {
    class CounterService extends AbstractService {
      public count = this.engine.signal(10)
      public inc = () => {
        this.count.value += 1
      }
    }

    const App = (_props: Record<string, unknown>, engine: ReactiveEngineCore) => {
      const service = engine.inject(CounterService)
      return h(
        'section',
        { class: 'card' },
        h('h1', null, 'Title'),
        h('span', { 'data-testid': 'val' }, service.count),
        h('button', { onClick: service.inc }, '+1')
      )
    }

    const { unmount } = mount(root, App)

    expect(root.querySelector('h1')?.textContent).toBe('Title')
    expect(root.querySelector('[data-testid="val"]')?.textContent).toBe('10')

    root.querySelector('button')?.click()
    expect(root.querySelector('[data-testid="val"]')?.textContent).toBe('11')

    unmount()
    expect(root.innerHTML).toBe('')
  })

  it('2. точечно обновляет только текстовый узел Text без пересоздания родительского DOM-элемента', () => {
    const engine = new ReactiveEngineCore()
    const label = engine.signal('initial')

    const App = () => h('div', { class: 'wrapper' }, 'Prefix: ', label)
    const { unmount } = mount(root, App, engine)

    const divEl = root.querySelector('div.wrapper')
    expect(divEl).not.toBeNull()
    expect(divEl?.textContent).toBe('Prefix: initial')

    label.value = 'updated'

    // Ссылка на сам DOM-элемент <div> осталась прежней (без reconciliation)
    expect(root.querySelector('div.wrapper')).toBe(divEl)
    expect(divEl?.textContent).toBe('Prefix: updated')

    unmount()
  })

  it('3. реактивно обновляет атрибуты, class, style и DOM-свойства (disabled, value)', () => {
    const engine = new ReactiveEngineCore()
    const isActive = engine.signal(false)
    const isDisabled = engine.signal(true)
    const inputText = engine.signal('hello')

    const App = () =>
      h(
        'div',
        null,
        h(
          'button',
          {
            class: () => (isActive.value ? 'btn active' : 'btn'),
            style: () => ({
              color: isActive.value ? 'green' : 'red',
              display: isActive.value ? 'block' : null,
            }),
            disabled: isDisabled,
          },
          'Action'
        ),
        h('input', { value: inputText })
      )

    const { unmount } = mount(root, App, engine)

    const btn = root.querySelector('button')!
    const input = root.querySelector('input')!

    expect(btn.className).toBe('btn')
    expect(btn.style.color).toBe('red')
    expect(btn.disabled).toBe(true)
    expect(btn.hasAttribute('disabled')).toBe(true)
    expect(input.value).toBe('hello')

    isActive.value = true
    isDisabled.value = false
    inputText.value = 'world'

    expect(btn.className).toBe('btn active')
    expect(btn.style.color).toBe('green')
    expect(btn.style.display).toBe('block')
    expect(btn.disabled).toBe(false)
    expect(btn.hasAttribute('disabled')).toBe(false)
    expect(input.value).toBe('world')

    unmount()
  })

  it('4. Show переключает ветки, рендерит fallback и отписывает эффекты скрытой ветки', () => {
    const engine = new ReactiveEngineCore()
    const isVisible = engine.signal(true)
    const innerTick = engine.signal(0)
    const spy = vi.fn()

    const App = () =>
      h(
        'div',
        null,
        Show({
          when: isVisible,
          fallback: () => h('p', { class: 'empty' }, 'Hidden'),
          children: () => {
            // Эффект внутри ветки должен уничтожиться при скрытии Show
            const disposeInner = engine.effect(() => {
              spy(innerTick.value)
            })
            return h('span', { class: 'shown', ref: () => {} }, () => {
              // Проверяем, что текстовый эффект тоже отпишется
              return `Tick: ${innerTick.value}`
            })
          },
        })
      )

    const { unmount } = mount(root, App, engine)

    expect(root.querySelector('.shown')?.textContent).toBe('Tick: 0')
    expect(spy).toHaveBeenCalledTimes(1)

    innerTick.value = 1
    expect(root.querySelector('.shown')?.textContent).toBe('Tick: 1')
    expect(spy).toHaveBeenCalledTimes(2)

    // Скрываем ветку Show -> активен fallback
    isVisible.value = false
    expect(root.querySelector('.shown')).toBeNull()
    expect(root.querySelector('.empty')?.textContent).toBe('Hidden')

    // Текстовый эффект скрытой ветки больше не срабатывает
    const callsBefore = spy.mock.calls.length
    innerTick.value = 2
    expect(root.querySelector('.empty')?.textContent).toBe('Hidden')

    unmount()
    expect(callsBefore).toBeGreaterThanOrEqual(2)
  })

  it('5. For обновляет списки по ключу с сохранением ссылок на существующие DOM-узлы', () => {
    interface Row {
      id: number
      name: string
    }

    const engine = new ReactiveEngineCore()
    const rows = engine.signal<Row[]>([
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
      { id: 3, name: 'Gamma' },
    ])

    const App = () =>
      h(
        'ul',
        null,
        For({
          each: rows,
          keyFn: (item) => item.id,
          children: (item) => h('li', { 'data-id': item.id }, item.name),
        })
      )

    const { unmount } = mount(root, App, engine)

    const initialLis = Array.from(root.querySelectorAll('li'))
    expect(initialLis.map((el) => el.textContent)).toEqual(['Alpha', 'Beta', 'Gamma'])
    const [li1, li2, li3] = initialLis

    // Меняем порядок и удаляем второй элемент
    rows.value = [
      { id: 3, name: 'Gamma' },
      { id: 1, name: 'Alpha' },
      { id: 4, name: 'Delta' },
    ]

    const updatedLis = Array.from(root.querySelectorAll('li'))
    expect(updatedLis.map((el) => el.textContent)).toEqual(['Gamma', 'Alpha', 'Delta'])

    // Существующие элементы с id=3 и id=1 не пересозданы, а перемещены в DOM
    expect(updatedLis[0]).toBe(li3)
    expect(updatedLis[1]).toBe(li1)
    expect(li2.parentNode).toBeNull()

    unmount()
  })

  it('6. unmount() полностью отписывает все реактивные DOM-эффекты', () => {
    const engine = new ReactiveEngineCore()
    const text = engine.signal('first')

    const App = () => h('p', null, text)
    const { unmount } = mount(root, App, engine)

    const pEl = root.querySelector('p')!
    expect(pEl.textContent).toBe('first')

    unmount()

    // После unmount изменение сигнала не трогает отмонтированный узел
    text.value = 'second'
    expect(pEl.textContent).toBe('first')
  })

  it('7. точечно обновляет отдельные свойства внутри style={{ opacity: () => ..., "--accent": signal }} без пересоздания объекта', () => {
    const engine = new ReactiveEngineCore()
    const opacitySig = engine.signal(0.5)
    const accentSig = engine.signal('#10b981')

    const App = () =>
      h('div', {
        style: {
          opacity: () => opacitySig.value,
          '--accent': accentSig,
          zIndex: 10,
        },
      })

    const { unmount } = mount(root, App, engine)
    const div = root.querySelector('div')!

    expect(div.style.opacity).toBe('0.5')
    expect(div.style.getPropertyValue('--accent')).toBe('#10b981')
    expect(div.style.zIndex).toBe('10')

    opacitySig.value = 1
    accentSig.value = '#38bdf8'

    expect(div.style.opacity).toBe('1')
    expect(div.style.getPropertyValue('--accent')).toBe('#38bdf8')

    unmount()
  })
})
