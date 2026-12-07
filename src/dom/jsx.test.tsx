// @vitest-environment jsdom
/** @jsxImportSource . */
import { describe, it, expect, beforeEach } from 'vitest'
import { ReactiveEngineCore } from '../core/core'
import { mount, Show, For, inject } from './index'
import { AbstractService } from '../core/AbstractService'

describe('JSX Runtime (@pravosleva/reactive-engine/dom/jsx-runtime)', () => {
  let root: HTMLElement

  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  it('1. рендерит JSX-элементы, фрагменты <>...</> и прокидывает children в функциональные компоненты', () => {
    const Card = (props: { title: string; children?: unknown }) => (
      <section class="jsx-card">
        <h2>{props.title}</h2>
        <div class="body">{props.children as any}</div>
      </section>
    )

    const App = () => (
      <>
        <Card title="Hello JSX">
          <span>Inside fragment</span>
        </Card>
        <footer>Footer</footer>
      </>
    )

    const { unmount } = mount(root, App)

    expect(root.querySelector('h2')?.textContent).toBe('Hello JSX')
    expect(root.querySelector('.body span')?.textContent).toBe('Inside fragment')
    expect(root.querySelector('footer')?.textContent).toBe('Footer')

    unmount()
  })

  it('2. связывает реактивные сигналы и computed напрямую в JSX-атрибутах и тексте', () => {
    class Store extends AbstractService {
      public count = this.engine.signal(1)
      public doubled = this.engine.computed(() => this.count.value * 2)
      public inc = () => {
        this.count.value += 1
      }
    }

    const App = (_props: Record<string, unknown>, engine: ReactiveEngineCore) => {
      const store = engine.inject(Store)
      return (
        <div data-count={store.count}>
          <p>
            Value: {store.count} (x2 = {store.doubled})
          </p>
          <button onClick={store.inc}>Increment</button>
        </div>
      )
    }

    const { unmount } = mount(root, App)

    const div = root.querySelector('div')!
    const p = root.querySelector('p')!
    expect(div.getAttribute('data-count')).toBe('1')
    expect(p.textContent).toBe('Value: 1 (x2 = 2)')

    root.querySelector('button')?.click()

    expect(div.getAttribute('data-count')).toBe('2')
    expect(p.textContent).toBe('Value: 2 (x2 = 4)')

    unmount()
  })

  it('3. поддерживает Show и For в JSX-синтаксисе', () => {
    const engine = new ReactiveEngineCore()
    const visible = engine.signal(true)
    const items = engine.signal([
      { id: 'a', text: 'First' },
      { id: 'b', text: 'Second' },
    ])

    const App = () => (
      <div>
        <Show when={visible} fallback={<span>Empty</span>}>
          <ul>
            <For each={items} keyFn={(i) => i.id}>
              {(item) => <li>{item.text}</li>}
            </For>
          </ul>
        </Show>
      </div>
    )

    const { unmount } = mount(root, App, engine)

    expect(root.querySelectorAll('li').length).toBe(2)

    visible.value = false
    expect(root.querySelectorAll('li').length).toBe(0)
    expect(root.querySelector('span')?.textContent).toBe('Empty')

    unmount()
  })
  it('4. поддерживает контекстный inject(Service) и useEngine() без второго аргумента в компонентах', () => {
    class ThemeService extends AbstractService {
      public mode = this.engine.signal<'light' | 'dark'>('dark')
      public toggle = () => {
        this.mode.value = this.mode.value === 'dark' ? 'light' : 'dark'
      }
    }

    const DeepBadge = () => {
      const theme = inject(ThemeService)
      return <span data-mode={theme.mode}>{theme.mode}</span>
    }

    const App = () => {
      const theme = inject(ThemeService)
      return (
        <div>
          <DeepBadge />
          <button onClick={theme.toggle}>Toggle</button>
        </div>
      )
    }

    const { unmount } = mount(root, App)

    expect(root.querySelector('span')?.textContent).toBe('dark')
    root.querySelector('button')?.click()
    expect(root.querySelector('span')?.textContent).toBe('light')

    unmount()
  })

  it('5. выбрасывает понятную ошибку при вызове inject() вне дерева mount()', () => {
    class DummyService extends AbstractService {}
    expect(() => inject(DummyService)).toThrow(/must be called inside a mounted component tree/)
  })

  it('6. поддерживает inject() внутри Show и For при динамическом переключении веток и добавлении элементов', () => {
    class RegistryService extends AbstractService {
      public showList = this.engine.signal(false)
      public items = this.engine.signal<Array<{ id: number; name: string }>>([
        { id: 1, name: 'Item 1' },
      ])
      public prefix = this.engine.signal('DI')

      public add = (name: string) => {
        const nextId = this.items.value.length + 1
        this.items.value = [...this.items.value, { id: nextId, name }]
      }
    }

    const RowItem = (props: { name: string }) => {
      const registry = inject(RegistryService)
      return (
        <li>
          [{registry.prefix}] {props.name}
        </li>
      )
    }

    const FallbackBanner = () => {
      const registry = inject(RegistryService)
      return <p class="fallback">Fallback ({registry.prefix})</p>
    }

    const App = () => {
      const registry = inject(RegistryService)
      return (
        <div>
          <Show when={registry.showList} fallback={() => <FallbackBanner />}>
            {() => (
              <ul>
                <For each={registry.items} keyFn={(i) => i.id}>
                  {(item) => <RowItem name={item.name} />}
                </For>
              </ul>
            )}
          </Show>
        </div>
      )
    }

    const engine = new ReactiveEngineCore()
    const { unmount } = mount(root, App, engine)
    const registry = engine.inject(RegistryService)

    // 1. Изначально активен fallback, где успешно отработал inject()
    expect(root.querySelector('.fallback')?.textContent).toBe('Fallback (DI)')

    // 2. Динамически переключаем Show -> true уже после завершения mount()
    registry.showList.value = true
    expect(Array.from(root.querySelectorAll('li')).map((el) => el.textContent)).toEqual([
      '[DI] Item 1',
    ])

    // 3. Динамически добавляем новый элемент в For -> inject() внутри нового RowItem работает
    registry.add('Item 2')
    expect(Array.from(root.querySelectorAll('li')).map((el) => el.textContent)).toEqual([
      '[DI] Item 1',
      '[DI] Item 2',
    ])

    // 4. Реактивное обновление внутри injected-сервиса обновляет все элементы
    registry.prefix.value = 'LIVE'
    expect(Array.from(root.querySelectorAll('li')).map((el) => el.textContent)).toEqual([
      '[LIVE] Item 1',
      '[LIVE] Item 2',
    ])

    unmount()
  })

})
