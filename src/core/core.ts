import type {
  CleanupFn,
  EffectFn,
  Signal,
  Computed,
  IEffect,
  SignalOptions,
  EngineLoggerOptions,
  LogEventType,
  Token,
  Factory,
  Resource,
  ResourceOptions,
  ComputedOptions,
  WhenOptions
} from './types'
import { ReactiveDebounceLogger, queueLog } from './core.logger'
import { createReactive } from './core.method.reactive'
import { createResource } from './core.method.resource'

export type NodeState = 0 | 1 | 2

export class NodeLink {
  public source: ReactiveNode | null = null
  public target: ReactiveNode | null = null
  public nextSubscriber: NodeLink | null = null
  public prevSubscriber: NodeLink | null = null
  public nextDependency: NodeLink | null = null
  public prevDependency: NodeLink | null = null
  public version: number = 0

  public clear(): void {
    this.source = null
    this.target = null
    this.nextSubscriber = null
    this.prevSubscriber = null
    this.nextDependency = null
    this.prevDependency = null
    this.version = 0
  }
}

export class LinkPool {
  private static pool: NodeLink[] = []
  private static size = 0
  // Снижаем дефолтный потолок со 100_000 до 2_048 (~64–96 КБ в Old Space),
  // чтобы после пиковых перестроек графа лишние звенья собирались Scavenger'ом V8
  private static maxPoolSize = 2048

  public static configure(options: { maxPoolSize: number }): void {
    const nextMax = Math.max(0, Math.floor(options.maxPoolSize))
    this.maxPoolSize = nextMax
    if (this.size > nextMax) {
      this.pool.length = nextMax
      this.size = nextMax
    }
  }

  public static clear(): void {
    this.pool.length = 0
    this.size = 0
  }

  public static get stats(): { size: number; maxPoolSize: number } {
    return { size: this.size, maxPoolSize: this.maxPoolSize }
  }

  public static acquire(source: ReactiveNode, target: ReactiveNode): NodeLink {
    if (this.size > 0) {
      this.size--
      const link = this.pool[this.size]
      this.pool[this.size] = null as unknown as NodeLink
      link.source = source
      link.target = target
      return link
    }
    const link = new NodeLink()
    link.source = source
    link.target = target
    return link
  }

  public static release(link: NodeLink): void {
    // Всегда обнуляем ссылки (dep/sub/next/prev), даже если пул заполнен
    link.clear()
    if (this.size < this.maxPoolSize) {
      this.pool[this.size] = link
      this.size++
    }
  }
}

export class ReactiveNode {
  public id: string
  public type: 'signal' | 'computed' | 'effect'
  public version: number = 0
  public state: NodeState = 0
  public depth: number = 0
  public isQueued: boolean = false
  public subscribersHead: NodeLink | null = null
  public subscribersTail: NodeLink | null = null
  public dependenciesHead: NodeLink | null = null
  public dependenciesTail: NodeLink | null = null
  public depsCursor: NodeLink | null = null
  public _value: any
  public _wrapper: any = null
  // Интрузивный двусвязный список корневых узлов движка (вместо Set<ReactiveNode>)
  public prevEngineOwned: ReactiveNode | null = null
  public nextEngineOwned: ReactiveNode | null = null
  public fn: (() => any) | null = null
  public isDisposed: boolean = false

  // Интрузивный односвязный список дочерних эффектов (0 аллокаций при перезапуске)
  public firstOwned: ReactiveNode | null = null
  public nextOwned: ReactiveNode | null = null

  public engine: ReactiveEngineCore | null = null

  // Single-slot для одиночного cleanup + fallback-массив/Set для нескольких (0 аллокаций в 99% случаев)
  public _cleanupSingle: CleanupFn | null = null
  public _cleanupsList: CleanupFn[] | null = null
  public _cleanups: Set<CleanupFn> | null = null

  public _batchValue: any = undefined
  public _batchVersion: number = -1

  constructor(type: 'signal' | 'computed' | 'effect', id: string, initialValue?: any) {
    this.type = type
    this.id = id
    this._value = initialValue
  }

  public get _node(): ReactiveNode {
    return this
  }

  public get _engine(): ReactiveEngineCore | null {
    return this.engine
  }

  public get wrapper(): any {
    if (this._wrapper == null && this.type === 'effect' && this.engine != null) {
      const node = this
      const engine = this.engine
      this._wrapper = {
        id: engine.nextEffectId(),
        run: () => {
          engine.runEffectNode(node)
        },
        markDirty: () => {
          node.state = 2
          engine.scheduleEffect(node)
        },
        get cleanups() {
          return node.cleanups
        },
        label: node.id,
        get isDirty(): boolean {
          return node.state === 2
        },
        get isDisposed(): boolean {
          return node.isDisposed
        },
        _node: node,
      } satisfies IEffect
    }
    return this._wrapper
  }

  public set wrapper(v: any) {
    this._wrapper = v
  }

  public get subscribers(): Set<ReactiveNode> {
    const set = new Set<ReactiveNode>()
    let link = this.subscribersHead ?? null
    while (link != null) {
      if (link.target) set.add(link.target)
      link = link.nextSubscriber ?? null
    }
    return set
  }

  public get dependencies(): Set<any> {
    const set = new Set<any>()
    let link = this.dependenciesHead ?? null
    while (link != null) {
      if (link.source) {
        set.add(link.source.wrapper || link.source)
      }
      link = link.nextDependency ?? null
    }
    return set
  }

  public addCleanup(fn: CleanupFn): void {
    if (this._cleanups != null) {
      this._cleanups.add(fn)
      return
    }
    if (this._cleanupSingle == null && this._cleanupsList == null) {
      this._cleanupSingle = fn
      return
    }
    if (this._cleanupsList == null) {
      this._cleanupsList = [this._cleanupSingle!, fn]
      this._cleanupSingle = null
    } else {
      this._cleanupsList.push(fn)
    }
  }

  public get cleanups(): Set<CleanupFn> {
    if (this._cleanups == null) {
      this._cleanups = new Set<CleanupFn>()
      if (this._cleanupSingle != null) {
        this._cleanups.add(this._cleanupSingle)
        this._cleanupSingle = null
      }
      if (this._cleanupsList != null) {
        for (let i = 0; i < this._cleanupsList.length; i++) {
          this._cleanups.add(this._cleanupsList[i])
        }
        this._cleanupsList.length = 0
        this._cleanupsList = null
      }
    }
    return this._cleanups
  }
}
export class SignalNode<T> extends ReactiveNode implements Signal<T> {
  private validate?: (value: T) => boolean | string
  private isInternal: boolean
  public equals?: (prev: T, next: T) => boolean

  constructor(
    engine: ReactiveEngineCore,
    id: string,
    initialValue: T,
    validate?: (value: T) => boolean | string,
    isInternal: boolean = false,
    equals?: (prev: T, next: T) => boolean
  ) {
    super('signal', id, initialValue)
    this.engine = engine
    this.validate = validate
    this.isInternal = isInternal
    this.equals = equals
    this.wrapper = this
  }

  public get value(): T {
    const engine = this.engine
    if (engine != null && engine.activeConsumer != null) {
      engine.trackNode(this, engine.activeConsumer)
    }
    return this._value
  }

  public set value(newValue: T) {
    if (this.validate !== undefined) {
      const validationResult = this.validate(newValue)
      if (validationResult === false || typeof validationResult === 'string') {
        console.error(`[Validation Error] Invalid value supplied to signal "${this.id}": ${validationResult}`)
        return
      }
    }

    if (this.equals !== undefined) {
      if (this.equals(this._value, newValue)) return
    } else {
      const isObj = newValue !== null && typeof newValue === 'object'
      if (Object.is(this._value, newValue) && !isObj) return
    }

    const engine = this.engine
    if (engine == null) return

    const oldVal = this._value

    if (engine.batchDepth > 0 && this._batchVersion === -1) {
      this._batchValue = oldVal
      this._batchVersion = this.version
      engine.batchedSignals[engine.batchedCount++] = this
    }

    this._value = newValue
    this.version++

    if (engine.logger.isEnabled) {
      engine.log({ type: 'signal', label: this.id, details: { from: oldVal, to: newValue }, isInternalCoreSignal: this.isInternal })
    }

    engine.notifySubscribers(this, 2)

    if (engine.activeConsumer == null) {
      // Флушим эффекты только на верхнем уровне, не прерывая текущее вычисление computed/effect (#186)
      engine.flushEffects()
    }
  }

  public get valueWithoutTracking(): T {
    return this._value
  }

  public subscribe(cb: (v: T) => void): CleanupFn {
    return this.engine!.effect(() => {
      cb(this.value)
    })
  }

  public destroy(): void {
    this.engine?.disposeNode(this)
  }
}

export class ComputedNode<T> extends ReactiveNode implements Computed<T> {
  public isEvaluating: boolean = false
  public hasValue: boolean = false
  public equals?: (prev: T, next: T) => boolean

  constructor(
    engine: ReactiveEngineCore,
    id: string,
    fn: () => T,
    equals?: (prev: T, next: T) => boolean
  ) {
    super('computed', id)
    this.engine = engine
    this.fn = fn
    this.state = 2
    this.wrapper = this
    this.equals = equals
  }

  public get value(): T {
    if (this.isEvaluating) {
      throw new Error(`[Graph Error] Cyclic dependency detected in computed "${this.id}"`)
    }

    const engine = this.engine
    if (engine == null) {
      return this._value
    }

    if (this.state === 1) {
      if (engine.checkNeedsUpdate(this)) {
        this.state = 2
      } else {
        this.state = 0
      }
    }
    if (this.state === 2) {
      engine.evaluateComputed(this)
    }
    if (engine.activeConsumer != null) {
      engine.trackNode(this, engine.activeConsumer)
    }
    return this._value
  }

  public get valueWithoutTracking(): T {
    if (this.isEvaluating) {
      throw new Error(`[Graph Error] Cyclic dependency detected in computed "${this.id}"`)
    }
    return this._value
  }

  public subscribe(cb: (v: T) => void): CleanupFn {
    if (this.engine == null) return () => {}
    return this.engine.effect(() => {
      cb(this.value)
    })
  }

  public destroy(): void {
    this.engine?.disposeNode(this)
  }

  public _isDirty(): boolean {
    return this.state === 2
  }
}

export class EffectScheduler {
  private buckets: ReactiveNode[][] = []
  private bucketLengths: number[] = []
  private workBuffer: ReactiveNode[] = []
  private maxDepth = -1
  private isFlushing = false

  public schedule(node: ReactiveNode): void {
    if (node.isQueued || node.isDisposed) return
    node.isQueued = true

    const d = node.depth
    let bucket = this.buckets[d]
    if (!bucket) {
      bucket = []
      this.buckets[d] = bucket
      this.bucketLengths[d] = 0
    }
    const len = this.bucketLengths[d]
    bucket[len] = node
    this.bucketLengths[d] = len + 1
    if (d > this.maxDepth) this.maxDepth = d
  }

  public clearAll(): void {
    for (let d = 0; d <= this.maxDepth; d++) {
      const len = this.bucketLengths[d] || 0
      if (len > 0) {
        const bucket = this.buckets[d]
        for (let i = 0; i < len; i++) {
          const node = bucket[i]
          node.isQueued = false
          node.state = 0
          bucket[i] = null as unknown as ReactiveNode // Не удерживаем ссылку для GC
        }
        this.bucketLengths[d] = 0
      }
    }
    this.maxDepth = -1
  }

  public flush(engine: ReactiveEngineCore): void {
    // Защита от реентерабельного вложенного flush (гарантирует топологический порядок #95)
    if (this.isFlushing) return
    this.isFlushing = true

    const prevConsumer = engine.activeConsumer
    try {
      let iterations = 0
      let d = 0
      while (d <= this.maxDepth) {
        if (++iterations > 10000) {
          this.clearAll()
          throw new Error('[Graph Error] Infinite reactive loop detected')
        }

        const len = this.bucketLengths[d] || 0
        if (len === 0) {
          d++
          continue
        }

        // Перекладываем текущий бакет в переиспользуемый workBuffer без аллокации нового массива
        const bucket = this.buckets[d]
        const work = this.workBuffer
        for (let i = 0; i < len; i++) {
          const n = bucket[i]
          n.isQueued = false
          work[i] = n
          bucket[i] = null as unknown as ReactiveNode
        }
        this.bucketLengths[d] = 0

        // Сортировка вставками по убыванию depth (на случай, если глубина узла выросла динамически)
        // — 0 замыканий, 0 аллокаций и O(N) на уже отсортированном бакете
        for (let i = 1; i < len; i++) {
          const current = work[i]
          const currentDepth = current.depth
          let j = i - 1
          while (j >= 0 && work[j].depth < currentDepth) {
            work[j + 1] = work[j]
            j--
          }
          work[j + 1] = current
        }

        for (let i = 0; i < len; i++) {
          const node = work[i]
          work[i] = null as unknown as ReactiveNode
          if (node.isDisposed || node.state === 0) continue

          if (node.state === 1) {
            if (engine.checkNeedsUpdate(node)) {
              node.state = 2
            } else {
              node.state = 0
            }
          }

          if (node.state === 2) {
            try {
              engine.runEffectNode(node)
            } catch (err) {
              this.clearAll()
              throw err
            }
          }
        }

        let hasTasks = false
        for (let i = 0; i <= this.maxDepth; i++) {
          if ((this.bucketLengths[i] || 0) > 0) {
            d = i
            hasTasks = true
            break
          }
        }
        if (!hasTasks) d++
      }
    } finally {
      engine.activeConsumer = prevConsumer
      this.maxDepth = -1
      this.isFlushing = false
    }
  }
}

export class ReactiveEngineCore {
  public activeConsumer: ReactiveNode | null = null
  public batchDepth = 0
  public batchedSignals: ReactiveNode[] = []
  public batchedCount = 0
  // public batchInitialValues = new Map<ReactiveNode, { value: any; version: number }>()
  public computedCache = new WeakMap<Function, any>()
  public logger: EngineLoggerOptions

  public proxyCache = new WeakMap<object, any>()
  public proxyTargets = new WeakSet<object>()
  public reactiveSignals = new WeakMap<object, Map<string | symbol, any>>()

  private scheduler = new EffectScheduler()
  private currentOwner: ReactiveNode | null = null
  private effectIdCounter = 0

  private diRegistry = new Map<unknown, unknown>()
  private diCache = new Map<unknown, unknown>()
  private cycleDetectionStack = new Set<unknown>()

  // public isCleaningUp = false

  constructor(options?: { logger?: EngineLoggerOptions }) {
    this.logger = options?.logger || { isEnabled: false }
  }

  private disposeOwnedEffects(node: ReactiveNode): void {
    let child = node.firstOwned
    node.firstOwned = null
    while (child != null) {
      const next = child.nextOwned
      child.nextOwned = null
      this.disposeNode(child)
      child = next
    }
  }

  public log(params: { type: LogEventType; label: string; details?: { from?: unknown; to?: unknown; payload?: unknown }; isInternalCoreSignal?: boolean }): void {
    if (!this.logger || !this.logger.isEnabled) return
    ReactiveDebounceLogger.processLog(this.logger, queueLog, params)
  }

  public signal<T>(initialValue: T, optionsOrName?: string | SignalOptions<T>): Signal<T> {
    let name = 'signal'
    let validate: ((value: T) => boolean | string) | undefined
    let isInternal = false
    let equals: ((prev: T, next: T) => boolean) | undefined

    if (typeof optionsOrName === 'string') {
      name = optionsOrName
    } else if (optionsOrName !== undefined) {
      if (optionsOrName.name !== undefined) name = optionsOrName.name
      validate = optionsOrName.validate
      isInternal = Boolean(optionsOrName.isInternalCoreSignal)
      equals = optionsOrName.equals
    }

    if (this.logger.isEnabled) {
      this.log({ type: 'signal', label: name, details: { to: initialValue }, isInternalCoreSignal: isInternal })
    }

    return new SignalNode<T>(this, name, initialValue, validate, isInternal, equals)
  }

  public notifySubscribers(node: ReactiveNode, state: NodeState): void {
    let link = node.subscribersHead ?? null
    while (link != null) {
      // Сохраняем ссылку на следующий узел ДО рекурсии, чтобы отвязка и clear()
      // текущего звена во время обхода не оборвали цикл
      const next = link.nextSubscriber ?? null
      const target = link.target
      if (target == null || target === this.activeConsumer) {
        link = next
        continue
      }

      if (target.state < state) {
        target.state = state
        if (target.type === 'effect') {
          this.scheduler.schedule(target)
        } else {
          this.notifySubscribers(target, 1)
        }
      }
      link = next
    }
  }

  public computed<T>(fn: () => T, optionsOrName?: string | ComputedOptions<T>): Computed<T> {
    let name = 'computed'
    let equals: ((prev: T, next: T) => boolean) | undefined

    if (typeof optionsOrName === 'string') {
      name = optionsOrName
    } else if (optionsOrName !== undefined) {
      if (optionsOrName.name !== undefined) name = optionsOrName.name
      equals = optionsOrName.equals
    }

    const node = new ComputedNode<T>(this, name, fn, equals)
    if (this.batchDepth === 0) {
      this.computedCache.set(fn, node)
    }
    return node
  }

  public effect(fn: EffectFn, effectName?: string): () => void {
    const name = effectName || 'effect'
    const node = new ReactiveNode('effect', name)
    node.engine = this
    node.state = 2
    node.depth = this.currentOwner ? this.currentOwner.depth + 1 : 0
    node.fn = fn

    if (this.currentOwner) {
      node.nextOwned = this.currentOwner.firstOwned
      this.currentOwner.firstOwned = node
    } else {
      this.trackEngineOwned(node)
    }

    this.runEffectNode(node)

    if (this.activeConsumer == null && this.batchDepth === 0) {
      this.flushEffects()
    }

    const disposeFn = () => {
      this.disposeNode(node)
    }
    ;(disposeFn as any)._node = node
    return disposeFn
  }

  public resource<T, S = void>(
    fetcher: (source: S, signal: AbortSignal) => Promise<T>,
    source?: { value: S },
    optionsOrName?: string | ResourceOptions<T, S>
  ): Resource<T> {
    const res = createResource<T, S>(this, fetcher, source, optionsOrName)
    const resNode = (res as unknown as { _node?: ReactiveNode })._node
    if (resNode) {
      this.trackEngineOwned(resNode)
    }
    return res
  }

  public batch<T>(fn: () => T): T {
    this.batchDepth++
    try {
      return fn()
    } finally {
      this.batchDepth--
      if (this.batchDepth === 0) {
        // Проверка Net-Zero откатов (#147) без сброса capacity массива (Issue #2)
        const batched = this.batchedSignals
        const count = this.batchedCount
        for (let i = 0; i < count; i++) {
          const sig = batched[i]
          batched[i] = null as unknown as ReactiveNode
          const initVer = sig._batchVersion
          sig._batchVersion = -1
          const isObj = sig._value != null && typeof sig._value === 'object'
          if (!isObj && Object.is(sig._value, sig._batchValue)) {
            sig.version = initVer
            this.resetCleanState(sig)
          }
          sig._batchValue = undefined
        }
        this.batchedCount = 0
        this.flushEffects()
      }
    }
  }

  private resetCleanState(node: ReactiveNode): void {
    let link = node.subscribersHead ?? null
    while (link != null) {
      const next = link.nextSubscriber ?? null
      const target = link.target
      if (target != null && target.state > 0 && !this.checkNeedsUpdate(target)) {
        target.state = 0
        this.resetCleanState(target)
      }
      link = next
    }
  }

  public untrack<T>(fn: () => T): T {
    const prevConsumer = this.activeConsumer
    const prevOwner = this.currentOwner
    this.activeConsumer = null
    this.currentOwner = null
    try {
      return fn()
    } finally {
      this.activeConsumer = prevConsumer
      this.currentOwner = prevOwner
    }
  }
  public flushEffects(): void {
    if (this.batchDepth === 0) {
      this.scheduler.flush(this)
    }
  }

  public trackNode(source: ReactiveNode, target: ReactiveNode): void {
    if (!target || target.isDisposed) return

    const cursor = target.depsCursor ?? null
    // FAST PATH (O(1)): зависимость совпала с текущей позицией курсора
    if (cursor != null && cursor.source === source) {
      cursor.version = source.version
      target.depsCursor = cursor.nextDependency ?? null
      return
    }

    this.trackNodeSlowPath(source, target, cursor)
  }

  private trackNodeSlowPath(
    source: ReactiveNode,
    target: ReactiveNode,
    initialCursor: NodeLink | null
  ): void {
    let cursor = initialCursor

    // 1. Проверяем, нет ли уже этого source среди уже пройденных (от head до cursor)
    let link = target.dependenciesHead ?? null
    while (link != null && link !== cursor) {
      if (link.source === source) {
        link.version = source.version
        return
      }
      link = link.nextDependency ?? null
    }

    // Если дошли до конца списка (link == null), а cursor был не null — значит cursor отсоединён
    if (link == null && cursor != null) {
      cursor = null
      target.depsCursor = null
    }

    // 2. Проверяем, не встречается ли source дальше по списку (после cursor)
    let ahead = cursor != null ? (cursor.nextDependency ?? null) : null
    while (ahead != null) {
      if (ahead.source === source) {
        if (ahead.prevDependency != null) {
          ahead.prevDependency.nextDependency = ahead.nextDependency ?? null
        }
        if (ahead.nextDependency != null) {
          ahead.nextDependency.prevDependency = ahead.prevDependency ?? null
        } else {
          target.dependenciesTail = ahead.prevDependency ?? null
        }

        ahead.version = source.version
        this.insertLinkBeforeCursor(target, ahead, cursor!)
        return
      }
      ahead = ahead.nextDependency ?? null
    }

    // 3. Совершенно новая зависимость — берём из пула
    const newLink = LinkPool.acquire(source, target)
    newLink.version = source.version

    if (target.depth <= source.depth) {
      target.depth = source.depth + 1
    }

    // Вставляем в хвост подписчиков source
    if (source.subscribersTail != null) {
      source.subscribersTail.nextSubscriber = newLink
      newLink.prevSubscriber = source.subscribersTail
      source.subscribersTail = newLink
    } else {
      source.subscribersHead = newLink
      source.subscribersTail = newLink
    }

    // Вставляем в список зависимостей target строго перед cursor (или в хвост, если cursor == null)
    if (cursor != null) {
      this.insertLinkBeforeCursor(target, newLink, cursor)
    } else {
      if (target.dependenciesTail != null) {
        target.dependenciesTail.nextDependency = newLink
        newLink.prevDependency = target.dependenciesTail
        target.dependenciesTail = newLink
      } else {
        target.dependenciesHead = newLink
        target.dependenciesTail = newLink
      }
    }
  }

  private insertLinkBeforeCursor(target: ReactiveNode, link: NodeLink, cursor: NodeLink): void {
    const prev = cursor.prevDependency ?? null
    link.prevDependency = prev
    link.nextDependency = cursor
    cursor.prevDependency = link
    if (prev != null) {
      prev.nextDependency = link
    } else {
      target.dependenciesHead = link
    }
  }

  private endTracking(target: ReactiveNode): void {
    let link = target.depsCursor ?? null
    target.depsCursor = null

    if (link == null) return

    // Отрезаем неиспользованный хвост начиная с link
    const prev = link.prevDependency ?? null
    if (prev != null) {
      prev.nextDependency = null
      target.dependenciesTail = prev
    } else {
      target.dependenciesHead = null
      target.dependenciesTail = null
    }

    while (link != null) {
      const next: NodeLink | null = link.nextDependency ?? null
      const source = link.source
      if (source != null) {
        if (link.prevSubscriber != null) {
          link.prevSubscriber.nextSubscriber = link.nextSubscriber ?? null
        } else {
          source.subscribersHead = link.nextSubscriber ?? null
        }
        if (link.nextSubscriber != null) {
          link.nextSubscriber.prevSubscriber = link.prevSubscriber ?? null
        } else {
          source.subscribersTail = link.prevSubscriber ?? null
        }
      }

      LinkPool.release(link)
      link = next
    }
  }

  public unlinkDependencies(target: ReactiveNode, cascadeOrphans = false): void {
    let link = target.dependenciesHead ?? null
    target.dependenciesHead = null
    target.dependenciesTail = null
    while (link != null) {
      const next = link.nextDependency ?? null
      const source = link.source
      if (source != null) {
        if (link.prevSubscriber != null) {
          link.prevSubscriber.nextSubscriber = link.nextSubscriber ?? null
        } else {
          source.subscribersHead = link.nextSubscriber ?? null
        }
        if (link.nextSubscriber != null) {
          link.nextSubscriber.prevSubscriber = link.prevSubscriber ?? null
        } else {
          source.subscribersTail = link.prevSubscriber ?? null
        }
      }
      LinkPool.release(link)

      if (
        cascadeOrphans &&
        target.isDisposed &&
        target.type === 'computed' &&
        source != null &&
        source.type === 'computed' &&
        source.subscribersHead == null
      ) {
        this.disposeNode(source)
      }
      link = next
    }
  }

  public checkNeedsUpdate(node: ReactiveNode): boolean {
    let link = node.dependenciesHead ?? null
    while (link != null) {
      const source = link.source
      if (source != null) {
        if (source.state === 1) {
          if (this.checkNeedsUpdate(source)) {
            source.state = 2
          } else {
            source.state = 0
          }
        }
        if (source.state === 2) {
          this.evaluateComputed(source)
        }
        if (link.version !== source.version) {
          link.version = source.version
          return true
        }
      }
      link = link.nextDependency ?? null
    }
    return false
  }

  public evaluateComputed(node: ReactiveNode): void {
    if (node.firstOwned != null) {
      this.disposeOwnedEffects(node)
    }


    node.depsCursor = node.dependenciesHead ?? null
    ;(node as ComputedNode<unknown>).isEvaluating = true
    node.state = 0 // Сбрасываем состояние ДО вызова fn()

    const prevConsumer = this.activeConsumer
    const prevOwner = this.currentOwner
    this.activeConsumer = node
    this.currentOwner = node
    const oldVal = node._value
    try {
      const newValue = node.fn!()
      const comp = node as ComputedNode<unknown>
      const isSame =
        comp.hasValue &&
        (comp.equals !== undefined
          ? comp.equals(node._value, newValue)
          : Object.is(node._value, newValue))

      if (!isSame) {
        node._value = newValue
        comp.hasValue = true
        node.version++
      }
      if (this.logger.isEnabled) {
        this.log({ type: 'computed', label: node.id, details: { from: oldVal, to: node._value } })
      }
    } catch (err) {
      node.state = 2 // При ошибке оставляем узел dirty для пересчёта при следующем чтении (#84, #93)
      throw err
    } finally {
      ;(node as ComputedNode<unknown>).isEvaluating = false
      this.endTracking(node)
      this.activeConsumer = prevConsumer
      this.currentOwner = prevOwner
      if (this.activeConsumer == null && this.batchDepth === 0) {
        this.flushEffects()
      }
    }
  }

  private executeCleanups(node: ReactiveNode): void {
    // 1. Fast path (0 аллокаций, 0 замыканий): одиночный cleanup-слот
    const single = node._cleanupSingle
    if (single != null) {
      node._cleanupSingle = null
      this.untrack(single)
      return
    }

    // 2. Fallback массив нескольких cleanup-функций (сохраняем capacity массива)
    const list = node._cleanupsList
    if (list !== null && list.length > 0) {
      const len = list.length
      let firstError: unknown = null
      for (let i = 0; i < len; i++) {
        const cleanup = list[i]
        list[i] = null as unknown as CleanupFn
        try {
          this.untrack(cleanup)
        } catch (err) {
          if (firstError == null) firstError = err
        }
      }
      list.length = 0
      if (firstError != null) throw firstError
      return
    }

    // 3. Совместимость с публичным геттером IEffect.cleanups (Set)
    if (node._cleanups != null && node._cleanups.size > 0) {
      const cleanupsList = Array.from(node._cleanups)
      node._cleanups.clear()
      let firstError: unknown = null
      for (let i = 0; i < cleanupsList.length; i++) {
        try {
          this.untrack(cleanupsList[i])
        } catch (err) {
          if (firstError == null) firstError = err
        }
      }
      if (firstError != null) throw firstError
    }
  }

  public runEffectNode(node: ReactiveNode): void {
    if (node.isDisposed) return

    if (node.firstOwned != null) {
      this.disposeOwnedEffects(node)
    }

    const fn = node.fn
    try {
      this.executeCleanups(node)
    } catch (e) {
      node.state = 0
      throw e
    }

    node.depsCursor = node.dependenciesHead ?? null
    node.state = 0 // Сбрасываем состояние ДО вызова fn(), чтобы не затереть побочные инвалидации (#186)

    const prevConsumer = this.activeConsumer
    const prevOwner = this.currentOwner
    this.activeConsumer = node
    this.currentOwner = node
    try {
      if (this.logger.isEnabled) {
        this.log({ type: 'effect', label: node.id })
      }
      const res = fn?.()
      if (typeof res === 'function') {
        node.addCleanup(res)
      }
    } finally {
      this.endTracking(node)
      this.activeConsumer = prevConsumer
      this.currentOwner = prevOwner
      if (node.isDisposed) {
        this.unlinkDependencies(node, true)
      }
    }
  }

  public disposeNode(node: ReactiveNode): void {
    if (node.isDisposed) return
    node.isDisposed = true
    this.untrackEngineOwned(node)
    node.state = 0
    node.depsCursor = null

    if (node.firstOwned != null) {
      this.disposeOwnedEffects(node)
    }

    try {
      this.executeCleanups(node)
    } catch (e) {}

    this.unlinkDependencies(node, true)

    let link = node.subscribersHead ?? null
    node.subscribersHead = null
    node.subscribersTail = null
    while (link != null) {
      const next = link.nextSubscriber ?? null
      const target = link.target
      if (target != null) {
        if (link.prevDependency != null) {
          link.prevDependency.nextDependency = link.nextDependency ?? null
        } else {
          target.dependenciesHead = link.nextDependency ?? null
        }
        if (link.nextDependency != null) {
          link.nextDependency.prevDependency = link.prevDependency ?? null
        } else {
          target.dependenciesTail = link.prevDependency ?? null
        }
      }
      LinkPool.release(link)
      link = next
    }
    node.fn = null
    node._value = undefined
    node._batchValue = undefined
    node.engine = null
  }

  public reactive<T extends object>(target: T, name?: string): T {
    return createReactive<T>(this, target, name)
  }
  public delay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        return reject(new DOMException('Aborted', 'AbortError'))
      }
      const timeoutId = setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      const onAbort = () => {
        clearTimeout(timeoutId)
        reject(new DOMException('Aborted', 'AbortError'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }
  public provide<T>(token: Token<T, this>, valueOrFactory: T | Factory<T>): void {
    this.diRegistry.set(token, valueOrFactory)
    this.diCache.delete(token)
  }
  public inject<T>(token: Token<T, this>): T {
    if (token === undefined || token === null) {
      throw new Error('[DI Error] Token is empty')
    }
    if (this.diCache.has(token)) {
      return this.diCache.get(token) as T
    }
    if (this.cycleDetectionStack.has(token)) {
      throw new Error('[DI Error] Cyclic dependency detected')
    }
    this.cycleDetectionStack.add(token)
    try {
      if (this.diRegistry.has(token)) {
        const entry = this.diRegistry.get(token)
        if (typeof entry === 'function') {
          if ((entry as any)._isMockFunction) {
            const mockRes = (entry as Function)(this)
            if (mockRes !== undefined) {
              this.diCache.set(token, mockRes)
              return mockRes as T
            }
            return entry as unknown as T
          }
          const str = entry.toString()
          const isClass = str.startsWith('class ') ||
str.startsWith('class{') ||
(entry.prototype && entry.prototype.constructor === entry && !str.startsWith('function') && !str.includes('=>'))
          if (!isClass) {
            const resolved = (entry as Factory<T>)(this)
            this.diCache.set(token, resolved)
            return resolved
          }
          return entry as unknown as T
        }
        return entry as T
      }
      if (typeof token === 'function') {
        const resolved = new (token as any)(this)
        this.diCache.set(token, resolved)
        return resolved
      }
      throw new Error('[DI Error] Token not found')
    } finally {
      this.cycleDetectionStack.delete(token)
    }
  }

  /**
   * Асинхронно ожидает, пока реактивный предикат вернёт `true`.
   * Автоматически отписывается от графа сразу после выполнения условия, при ошибке или таймауте.
   */
  public when(predicate: () => boolean, options?: WhenOptions): Promise<void> {
    if (options?.signal?.aborted) {
      return Promise.reject(options.signal.reason ?? new Error('ReactiveEngine.when() was aborted'))
    }

    // Быстрый путь (fast path): условие уже выполнено синхронно — эффект не создаётся
    try {
      if (predicate()) return Promise.resolve()
    } catch (err) {
      return Promise.reject(err)
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let disposeEffect: (() => void) | undefined

      const cleanup = () => {
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = undefined
        }
        if (options?.signal && onAbort) {
          options.signal.removeEventListener('abort', onAbort)
        }
        if (disposeEffect) {
          disposeEffect()
          disposeEffect = undefined
        }
      }

      const onAbort = () => {
        if (settled) return
        settled = true
        cleanup()
        reject(options?.signal?.reason ?? new Error('ReactiveEngine.when() was aborted'))
      }

      if (options?.signal) {
        options.signal.addEventListener('abort', onAbort, { once: true })
      }

      if (options?.timeoutMs !== undefined && options.timeoutMs > 0) {
        timer = setTimeout(() => {
          if (settled) return
          settled = true
          cleanup()
          reject(new Error(`ReactiveEngine.when() timed out after ${options.timeoutMs}ms`))
        }, options.timeoutMs)
      }

      disposeEffect = this.effect(() => {
        if (settled) return
        try {
          if (predicate()) {
            settled = true
            // Если сработало синхронно в момент инициализации effect(), откладываем cleanup
            // в микрозадачу, чтобы ссылка disposeEffect уже была присвоена
            if (disposeEffect) cleanup()
            else queueMicrotask(cleanup)
            resolve()
          }
        } catch (err) {
          settled = true
          if (disposeEffect) cleanup()
          else queueMicrotask(cleanup)
          reject(err)
        }
      })
    })
  }

  /**
   * Удобная обёртка над `when()` для ожидания завершения загрузки одного или нескольких `Resource`.
   * Полезно в SSR перед снятием снимка состояния (`exportSnapshot`) и в интеграционных тестах.
   */
  public settleResources(
    resources: ReadonlyArray<{ readonly isLoading: { readonly value: boolean } }>,
    options?: WhenOptions
  ): Promise<void> {
    return this.when(
      () => resources.every((res) => !res.isLoading.value),
      options
    )
  }

  private engineOwnedHead: ReactiveNode | null = null

  public nextEffectId(): number {
    return ++this.effectIdCounter
  }

  public scheduleEffect(node: ReactiveNode): void {
    this.scheduler.schedule(node)
  }

  private trackEngineOwned(node: ReactiveNode): void {
    node.nextEngineOwned = this.engineOwnedHead
    if (this.engineOwnedHead != null) {
      this.engineOwnedHead.prevEngineOwned = node
    }
    this.engineOwnedHead = node
  }

  private untrackEngineOwned(node: ReactiveNode): void {
    const prev = node.prevEngineOwned
    const next = node.nextEngineOwned
    if (prev != null) {
      prev.nextEngineOwned = next
    } else if (this.engineOwnedHead === node) {
      this.engineOwnedHead = next
    }
    if (next != null) {
      next.prevEngineOwned = prev
    }
    node.prevEngineOwned = null
    node.nextEngineOwned = null
  }

  public destroy(): void {
    this.scheduler.clearAll()
    this.batchedSignals.length = 0

    while (this.engineOwnedHead != null) {
      this.disposeNode(this.engineOwnedHead)
    }

    if (this.diCache.size > 0) {
      for (const instance of this.diCache.values()) {
        if (instance && typeof instance === 'object') {
          if (typeof (instance as { destroy?: () => void }).destroy === 'function') {
            ;(instance as { destroy: () => void }).destroy()
          } else if (typeof (instance as { dispose?: () => void }).dispose === 'function') {
            ;(instance as { dispose: () => void }).dispose()
          }
        }
      }
      this.diCache.clear()
    }

    this.diRegistry.clear()
    this.cycleDetectionStack.clear()
  }

  public dispose(): void {
    this.destroy()
  }
}

export let currentEngineInstance = new ReactiveEngineCore()
export function resetGlobalReactiveEngine(): void {
  currentEngineInstance = new ReactiveEngineCore()
}

export { ReactiveEngineCore as ReactiveEngine, ReactiveEngineCore as ReactiveEngineAutomatic }
