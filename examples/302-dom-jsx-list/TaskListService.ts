import { AbstractService, type Signal } from '@pravosleva/reactive-engine'

export interface TaskRow {
  id: number
  title: string
  done: Signal<boolean>
}

export class TaskListService extends AbstractService {
  private nextId = 4

  public filter = this.engine.signal<'all' | 'active' | 'done'>('all', 'dom-jsx:302:filter')
  public draftTitle = this.engine.signal<string>('', 'dom-jsx:302:draft')

  public items = this.engine.signal<TaskRow[]>(
    [
      { id: 1, title: 'Zero-GC Scheduler', done: this.engine.signal(true, 'dom-jsx:302:item:1') },
      { id: 2, title: 'Fine-Grained DOM JSX', done: this.engine.signal(false, 'dom-jsx:302:item:2') },
      { id: 3, title: 'Scoped DI Tree', done: this.engine.signal(false, 'dom-jsx:302:item:3') },
    ],
    'dom-jsx:302:items'
  )

  public visibleItems = this.engine.computed<TaskRow[]>(() => {
    const mode = this.filter.value
    const all = this.items.value
    if (mode === 'all') return all
    return all.filter((item) => (mode === 'done' ? item.done.value : !item.done.value))
  }, 'dom-jsx:302:visibleItems')

  public statsText = this.engine.computed<string>(() => {
    const all = this.items.value
    const completed = all.filter((i) => i.done.value).length
    return `${completed} / ${all.length} completed`
  }, 'dom-jsx:302:stats')

  public setDraft = (val: string) => {
    this.draftTitle.value = val
  }

  public setFilter = (mode: 'all' | 'active' | 'done') => {
    this.filter.value = mode
  }

  public addTask = () => {
    const clean = this.draftTitle.value.trim()
    if (!clean) return
    const id = this.nextId++
    const nextRow: TaskRow = {
      id,
      title: clean,
      done: this.engine.signal(false, `dom-jsx:302:item:${id}`),
    }
    this.items.value = [...this.items.value, nextRow]
    this.draftTitle.value = ''
  }

  public toggleTask = (id: number) => {
    const target = this.items.value.find((i) => i.id === id)
    if (target) {
      target.done.value = !target.done.value
    }
  }

  public reverseOrder = () => {
    this.items.value = [...this.items.value].reverse()
  }

  public removeTask = (id: number) => {
    this.items.value = this.items.value.filter((i) => i.id !== id)
  }
}
