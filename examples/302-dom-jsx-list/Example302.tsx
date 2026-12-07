/** @jsxImportSource @pravosleva/reactive-engine/dom */
import baseClasses from '~/ui.common.module.scss'
import btnClasses from '~/shared/Button/ui.button.module.scss'
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { For, Show, inject } from '@pravosleva/reactive-engine/dom'
import clsx from 'clsx'
import { TaskListService } from './TaskListService'

export const Example302 = (_props: Record<string, unknown>, _engine: ReactiveEngine) => {
  const store = inject(TaskListService)
  // OR THIS: const store = engine.inject(TaskListService)

  return (
    <div className={clsx(baseClasses.unit, baseClasses.stack2)}>
      <div className={baseClasses.absoluteUnitLabel}>Keyed List (&lt;For&gt; + &lt;Show&gt;)</div>

      <div>
        <strong>Progress:</strong> <code>{store.statsText}</code>
      </div>

      {/* Добавление нового элемента */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <input
          type="text"
          placeholder="New task title..."
          value={store.draftTitle}
          onInput={(e: Event) => store.setDraft((e.target as HTMLInputElement).value)}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === 'Enter') store.addTask()
          }}
        />
        <button
          onClick={store.addTask}
          className={clsx(
            btnClasses.neonBtn,
            btnClasses['neonBtn--primary'],
            btnClasses['neonBtn--outlined']
          )}
        >
          Add
        </button>
      </div>

      {/* Фильтры и перестановка */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {(['all', 'active', 'done'] as const).map((mode) => (
          <button
            onClick={() => store.setFilter(mode)}
            className={clsx(
              btnClasses.neonBtn,
              () => (store.filter.value === mode ? btnClasses['neonBtn--primary'] : ''),
              btnClasses['neonBtn--outlined']
            )}
          >
            {mode.toUpperCase()}
          </button>
        ))}
        <button
          onClick={store.reverseOrder}
          className={clsx(btnClasses.neonBtn, btnClasses['neonBtn--outlined'])}
        >
          ⇄ Reverse
        </button>
      </div>

      {/* Keyed-список: перестановка и точечный клик не пересоздают DOM-узлы <li> */}
      <Show
        when={() => store.visibleItems.value.length > 0}
        fallback={<div style={{ opacity: 0.7 }}>No tasks in current filter</div>}
      >
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '6px' }}>
          <For each={store.visibleItems} keyFn={(item) => item.id}>
            {(item) => (
              <li
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '4px 8px',
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                  borderRadius: '6px',
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => store.toggleTask(item.id)}
                  />
                  <span
                    style={{
                      textDecoration: () => (item.done.value ? 'line-through' : 'none'),
                      opacity: () => (item.done.value ? 0.6 : 1),
                    }}
                  >
                    {item.title}
                  </span>
                </label>

                <button
                  onClick={() => store.removeTask(item.id)}
                  className={clsx(btnClasses.neonBtn, btnClasses['neonBtn--outlined'])}
                >
                  ×
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  )
}
