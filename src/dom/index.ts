import type { CleanupFn, ISignalLike, Token } from '../core/types'
import { ReactiveEngineCore } from '../core/core'

export type ReactiveAccessor<T> = T | ISignalLike<T> | (() => T)

export type DomChild =
  | Node
  | string
  | number
  | boolean
  | null
  | undefined
  | ISignalLike<unknown>
  | (() => unknown)
  | DomChild[]

export type StyleValue = ReactiveAccessor<string | number | null | undefined>

export type StyleObject = {
  [K in keyof CSSStyleDeclaration]?: StyleValue
} & Record<string, StyleValue>

export interface ElementProps {
  class?: ReactiveAccessor<string | undefined | null>
  className?: ReactiveAccessor<string | undefined | null>
  style?: ReactiveAccessor<string | StyleObject | undefined | null>
  ref?: (el: HTMLElement) => void
  [key: string]: unknown
}

function applySingleStyleProp(
  el: HTMLElement,
  prop: string,
  rawStyleVal: StyleValue,
  scope: ScopeOwner
): void {
  const setStyle = (v: string | number | null | undefined): void => {
    if (v == null) {
      el.style.removeProperty(prop)
    } else if (prop.startsWith('--')) {
      el.style.setProperty(prop, String(v))
    } else {
      ;(el.style as unknown as Record<string, string>)[prop] = String(v)
    }
  }

  if (isDynamic(rawStyleVal)) {
    bindEffect(scope, () => {
      setStyle(readAccessor(rawStyleVal))
    })
  } else {
    setStyle(rawStyleVal)
  }
}

export type ComponentFn<
  P = Record<string, unknown>,
  E extends ReactiveEngineCore = ReactiveEngineCore
> = (props: P, engine: E) => DomChild

export interface ScopeOwner {
  engine: ReactiveEngineCore
  cleanups: Set<CleanupFn>
  parent: ScopeOwner | null
}

const ownerStack: ScopeOwner[] = []

const OWNER_SYM = Symbol.for('@pravosleva/reactive-engine/dom/currentOwner')
const globalOwnerStore = globalThis as Record<symbol, ScopeOwner | null>

export function getCurrentOwner(): ScopeOwner | null {
  return globalOwnerStore[OWNER_SYM] ?? null
}

function setCurrentOwner(owner: ScopeOwner | null): void {
  globalOwnerStore[OWNER_SYM] = owner
}

export function runInScope<T>(owner: ScopeOwner, fn: () => T): T {
  const prev = getCurrentOwner()
  setCurrentOwner(owner)
  try {
    return fn()
  } finally {
    setCurrentOwner(prev)
  }
}

export function useEngine<E extends ReactiveEngineCore = ReactiveEngineCore>(): E {
  const owner = getCurrentOwner()
  if (!owner) {
    throw new Error('[ReactiveDOM] useEngine() / inject() must be called inside a mounted component tree')
  }
  return owner.engine as E
}

export function inject<T, E extends ReactiveEngineCore = ReactiveEngineCore>(
  token: Token<T, E>
): T {
  return useEngine<E>().inject(token)
}

export function createScope(engine: ReactiveEngineCore): ScopeOwner {
  const parent = getCurrentOwner() ?? null
  const scope: ScopeOwner = {
    engine,
    cleanups: new Set(),
    parent,
  }
  if (parent) {
    parent.cleanups.add(() => disposeScope(scope))
  }
  return scope
}

// export function runInScope<T>(scope: ScopeOwner, fn: () => T): T {
//   ownerStack.push(scope)
//   try {
//     return fn()
//   } finally {
//     ownerStack.pop()
//   }
// }

export function disposeScope(scope: ScopeOwner): void {
  if (scope.cleanups.size === 0) return
  const fns = Array.from(scope.cleanups)
  scope.cleanups.clear()
  for (let i = fns.length - 1; i >= 0; i--) {
    fns[i]()
  }
}

function getRawCore(engine: ReactiveEngineCore): ReactiveEngineCore {
  const maybeWrapper = engine as unknown as { core?: ReactiveEngineCore }
  return maybeWrapper.core ?? engine
}

function bindEffect(scope: ScopeOwner, fn: () => void): CleanupFn {
  const dispose = getRawCore(scope.engine).effect(fn)
  scope.cleanups.add(dispose)
  return dispose
}

export function registerCleanup(scope: ScopeOwner, fn: CleanupFn): void {
  scope.cleanups.add(fn)
}

function isSignalLike(val: unknown): val is ISignalLike<unknown> {
  return (
    val !== null &&
    typeof val === 'object' &&
    'value' in val &&
    typeof (val as ISignalLike<unknown>).subscribe === 'function'
  )
}

function readAccessor<T>(val: ReactiveAccessor<T>): T {
  if (isSignalLike(val)) {
    return val.value
  }
  if (typeof val === 'function') {
    return (val as () => T)()
  }
  return val
}

function isDynamic(val: unknown): val is ISignalLike<unknown> | (() => unknown) {
  return isSignalLike(val) || typeof val === 'function'
}

const DOM_PROPERTY_KEYS = new Set([
  'value',
  'checked',
  'disabled',
  'selected',
  'indeterminate',
  'innerHTML',
  'textContent',
])

function applyProp(
  el: HTMLElement,
  key: string,
  rawVal: unknown,
  scope: ScopeOwner
): void {
  if (key === 'children' || key === 'key') return

  if (key === 'ref' && typeof rawVal === 'function') {
    ;(rawVal as (el: HTMLElement) => void)(el)
    return
  }

  if (key.startsWith('on') && key.length > 2 && typeof rawVal === 'function') {
    const eventName = key.slice(2).toLowerCase()
    const handler = rawVal as EventListener
    el.addEventListener(eventName, handler)
    registerCleanup(scope, () => el.removeEventListener(eventName, handler))
    return
  }

  if (key === 'style' && !isDynamic(rawVal) && rawVal !== null && typeof rawVal === 'object') {
    for (const [prop, styleVal] of Object.entries(rawVal as StyleObject)) {
      applySingleStyleProp(el, prop, styleVal, scope)
    }
    return
  }

  const update = (val: unknown): void => {
    if (key === 'class' || key === 'className') {
      el.className = val == null ? '' : String(val)
      return
    }

    if (key === 'style') {
      if (val == null) {
        el.removeAttribute('style')
      } else if (typeof val === 'string') {
        el.style.cssText = val
      } else if (typeof val === 'object') {
        for (const [prop, styleVal] of Object.entries(val as Record<string, unknown>)) {
          if (styleVal == null) {
            el.style.removeProperty(prop)
          } else if (prop.startsWith('--')) {
            el.style.setProperty(prop, String(styleVal))
          } else {
            ;(el.style as unknown as Record<string, string>)[prop] = String(styleVal)
          }
        }
      }
      return
    }

    if (DOM_PROPERTY_KEYS.has(key) && key in el) {
      ;(el as unknown as Record<string, unknown>)[key] = val ?? ''
      if (typeof val === 'boolean') {
        if (val) el.setAttribute(key, '')
        else el.removeAttribute(key)
      }
      return
    }

    if (val === false || val === null || val === undefined) {
      el.removeAttribute(key)
    } else if (val === true) {
      el.setAttribute(key, '')
    } else {
      el.setAttribute(key, String(val))
    }
  }

  if (isDynamic(rawVal)) {
    bindEffect(scope, () => {
      update(readAccessor(rawVal))
    })
  } else {
    update(rawVal)
  }
}

export function appendChildNormalized(
  parent: Node,
  child: DomChild,
  scope: ScopeOwner
): void {
  if (child === null || child === undefined || typeof child === 'boolean') {
    return
  }

  if (Array.isArray(child)) {
    for (let i = 0; i < child.length; i++) {
      appendChildNormalized(parent, child[i], scope)
    }
    return
  }

  if (child instanceof Node) {
    parent.appendChild(child)
    return
  }

  if (typeof child === 'string' || typeof child === 'number') {
    parent.appendChild(document.createTextNode(String(child)))
    return
  }

  if (isDynamic(child)) {
    const textNode = document.createTextNode('')
    parent.appendChild(textNode)
    bindEffect(scope, () => {
      const val = readAccessor(child)
      textNode.data = val == null || typeof val === 'boolean' ? '' : String(val)
    })
    return
  }

  parent.appendChild(document.createTextNode(String(child)))
}

export function h<
  P extends Record<string, unknown> = ElementProps,
  E extends ReactiveEngineCore = ReactiveEngineCore
>(
  tag: string | ComponentFn<P, E>,
  props?: P | null,
  ...children: DomChild[]
): Node {
  const owner = getCurrentOwner()
  if (!owner) {
    throw new Error('[ReactiveDOM] h() must be called inside mount(), Show(), or For()')
  }

  if (typeof tag === 'function') {
    const mergedProps = {
      ...(props ?? {}),
      ...(children.length === 1
        ? { children: children[0] }
        : children.length > 1
          ? { children }
          : {}),
    } as P
    const result = tag(mergedProps, owner.engine as E)
    if (result instanceof Node) return result
    const frag = document.createDocumentFragment()
    appendChildNormalized(frag, result, owner)
    return frag
  }

  const el = document.createElement(tag)
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      applyProp(el, key, val, owner)
    }
  }

  for (let i = 0; i < children.length; i++) {
    appendChildNormalized(el, children[i], owner)
  }

  return el
}

export interface ShowProps<T> {
  when: ReactiveAccessor<T | null | undefined | false>
  fallback?: DomChild | (() => DomChild)
  children: ((item: T) => DomChild) | DomChild
}

export function Show<T>(props: ShowProps<T>): DocumentFragment {
  const parentOwner = getCurrentOwner()
  if (!parentOwner) {
    throw new Error('[ReactiveDOM] Show() must be called inside a mounted tree')
  }

  const rawCore = getRawCore(parentOwner.engine)
  const frag = document.createDocumentFragment()
  const anchor = document.createComment('show')
  frag.appendChild(anchor)

  let branchScope: ScopeOwner | null = null
  let branchNodes: Node[] = []
  let lastTruthy: boolean | null = null

  const clearBranch = (): void => {
    if (branchScope) {
      disposeScope(branchScope)
      branchScope = null
    }
    for (let i = 0; i < branchNodes.length; i++) {
      const node = branchNodes[i]
      node.parentNode?.removeChild(node)
    }
    branchNodes = []
  }

  const insertContent = (content: DomChild, scope: ScopeOwner): void => {
    const temp = document.createDocumentFragment()
    appendChildNormalized(temp, content, scope)
    branchNodes = Array.from(temp.childNodes)
    anchor.parentNode?.insertBefore(temp, anchor.nextSibling)
  }

  const dispose = bindEffect(parentOwner, () => {
    const condValue = readAccessor(props.when)
    const isTruthy = Boolean(condValue)

    if (isTruthy === lastTruthy) return
    lastTruthy = isTruthy

    clearBranch()

    if (isTruthy) {
      const nextScope = createScope(parentOwner.engine)
      branchScope = nextScope
      const content = rawCore.untrack(() =>
        runInScope(nextScope, () =>
          typeof props.children === 'function'
            ? (props.children as (item: T) => DomChild)(condValue as T)
            : props.children
        )
      )
      insertContent(content, nextScope)
    } else if (props.fallback !== undefined) {
      const nextScope = createScope(parentOwner.engine)
      branchScope = nextScope
      const content = rawCore.untrack(() =>
        runInScope(nextScope, () =>
          typeof props.fallback === 'function'
            ? (props.fallback as () => DomChild)()
            : props.fallback
        )
      )
      insertContent(content, nextScope)
    }
  })

  registerCleanup(parentOwner, () => {
    dispose()
    clearBranch()
  })

  return frag
}

export interface ForProps<T, K extends string | number> {
  each: ReactiveAccessor<readonly T[]>
  keyFn: (item: T, index: number) => K
  children: (item: T, index: number) => DomChild
}

interface ForEntry<K> {
  key: K
  scope: ScopeOwner
  nodes: Node[]
}

function resolveItemNodes(content: DomChild, scope: ScopeOwner): Node[] {
  if (content === null || content === undefined || typeof content === 'boolean') {
    return []
  }
  if (content instanceof Node) {
    if (content.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */) {
      return Array.from(content.childNodes)
    }
    return [content]
  }
  if (typeof content === 'string' || typeof content === 'number') {
    return [document.createTextNode(String(content))]
  }
  if (isDynamic(content)) {
    const textNode = document.createTextNode('')
    bindEffect(scope, () => {
      const v = readAccessor(content)
      textNode.data = v == null || typeof v === 'boolean' ? '' : String(v)
    })
    return [textNode]
  }
  const temp = document.createDocumentFragment()
  appendChildNormalized(temp, content, scope)
  return Array.from(temp.childNodes)
}

export function For<T, K extends string | number>(props: ForProps<T, K>): DocumentFragment {
  const parentOwner = getCurrentOwner()
  if (!parentOwner) {
    throw new Error('[ReactiveDOM] For() must be called inside a mounted tree')
  }

  const rawCore = getRawCore(parentOwner.engine)
  const frag = document.createDocumentFragment()
  const anchor = document.createComment('for')
  frag.appendChild(anchor)

  let entries = new Map<K, ForEntry<K>>()

  const dispose = bindEffect(parentOwner, () => {
    const list = readAccessor(props.each)
    const parent = anchor.parentNode
    if (!parent) return

    // Быстрый путь 1: полная очистка непустого списка
    if (list.length === 0) {
      if (entries.size > 0) {
        for (const entry of entries.values()) {
          disposeScope(entry.scope)
        }
        entries.clear()
        if (parent.firstChild === anchor && !anchor.previousSibling) {
          parent.textContent = ''
          parent.appendChild(anchor)
        } else {
          let curr = anchor.nextSibling
          while (curr) {
            const next = curr.nextSibling
            parent.removeChild(curr)
            curr = next
          }
        }
      }
      return
    }

    const nextEntries = new Map<K, ForEntry<K>>()
    const orderedEntries: ForEntry<K>[] = new Array(list.length)

    // Быстрый путь 2: первичное заполнение пустого списка одним DocumentFragment
    if (entries.size === 0) {
      const batchFrag = document.createDocumentFragment()
      for (let i = 0; i < list.length; i++) {
        const item = list[i]
        const key = props.keyFn(item, i)
        const itemScope: ScopeOwner = {
          engine: parentOwner.engine,
          cleanups: new Set(),
          parent: null,
        }
        const content = rawCore.untrack(() =>
          runInScope(itemScope, () => props.children(item, i))
        )
        const nodes = resolveItemNodes(content, itemScope)
        for (let j = 0; j < nodes.length; j++) {
          batchFrag.appendChild(nodes[j])
        }
        const entry: ForEntry<K> = { key, scope: itemScope, nodes }
        nextEntries.set(key, entry)
        orderedEntries[i] = entry
      }
      parent.insertBefore(batchFrag, anchor.nextSibling)
      entries = nextEntries
      return
    }

    // Обычный diffing: собираем новые и переиспользуем существующие записи
    for (let i = 0; i < list.length; i++) {
      const item = list[i]
      const key = props.keyFn(item, i)
      let entry = entries.get(key)

      if (!entry) {
        const itemScope: ScopeOwner = {
          engine: parentOwner.engine,
          cleanups: new Set(),
          parent: null,
        }
        const content = rawCore.untrack(() =>
          runInScope(itemScope, () => props.children(item, i))
        )
        entry = {
          key,
          scope: itemScope,
          nodes: resolveItemNodes(content, itemScope),
        }
      }

      nextEntries.set(key, entry)
      orderedEntries[i] = entry
    }

    // Пакетное удаление отсутствующих элементов через Range для смежных диапазонов
    let rangeFirst: Node | null = null
    let rangeLast: Node | null = null
    const flushRange = () => {
      if (rangeFirst && rangeLast) {
        const range = document.createRange()
        range.setStartBefore(rangeFirst)
        range.setEndAfter(rangeLast)
        range.deleteContents()
        rangeFirst = null
        rangeLast = null
      }
    }

    for (const [oldKey, oldEntry] of entries) {
      if (!nextEntries.has(oldKey)) {
        disposeScope(oldEntry.scope)
        for (let i = 0; i < oldEntry.nodes.length; i++) {
          const n = oldEntry.nodes[i]
          if (!n.parentNode) continue
          if (!rangeFirst) {
            rangeFirst = n
            rangeLast = n
          } else if ((rangeLast as Node | null)?.nextSibling === n) {
            rangeLast = n
          } else {
            flushRange()
            rangeFirst = n
            rangeLast = n
          }
        }
      } else {
        flushRange()
      }
    }
    flushRange()

    // Выстраиваем DOM-узлы в актуальном порядке
    let cursor: Node | null = anchor.nextSibling
    for (let i = 0; i < orderedEntries.length; i++) {
      const entry = orderedEntries[i]
      for (let j = 0; j < entry.nodes.length; j++) {
        const node = entry.nodes[j]
        if (node !== cursor) {
          parent.insertBefore(node, cursor)
        } else {
          cursor = cursor.nextSibling
        }
      }
    }

    entries = nextEntries
  })

  registerCleanup(parentOwner, () => {
    dispose()
    for (const entry of entries.values()) {
      disposeScope(entry.scope)
      for (let i = 0; i < entry.nodes.length; i++) {
        const n = entry.nodes[i]
        n.parentNode?.removeChild(n)
      }
    }
    entries.clear()
  })

  return frag
}

export interface MountResult<E extends ReactiveEngineCore = ReactiveEngineCore> {
  engine: E
  unmount: () => void
}

export function mount(
  root: HTMLElement,
  app: ComponentFn<Record<string, unknown>, ReactiveEngineCore>
): MountResult<ReactiveEngineCore>
export function mount<E extends ReactiveEngineCore>(
  root: HTMLElement,
  app: ComponentFn<Record<string, unknown>, NoInfer<E>>,
  engine: E
): MountResult<E>
export function mount<E extends ReactiveEngineCore = ReactiveEngineCore>(
  root: HTMLElement,
  app: ComponentFn<Record<string, unknown>, NoInfer<E>>,
  engine?: E
): MountResult<E> {
  const activeEngine = (engine ?? new ReactiveEngineCore()) as E
  const rootScope = createScope(activeEngine)
  root.innerHTML = ''

  const rendered = runInScope(rootScope, () => app({}, activeEngine))
  appendChildNormalized(root, rendered, rootScope)

  return {
    engine: activeEngine,
    unmount: () => {
      disposeScope(rootScope)
      root.innerHTML = ''
    },
  }
}

export function domEffect(fn: () => void | CleanupFn): CleanupFn {
  const owner = getCurrentOwner()
  if (!owner) {
    throw new Error('[ReactiveDOM] domEffect() must be called inside a mounted component')
  }
  const dispose = bindEffect(owner, () => {
    const cleanup = fn()
    if (typeof cleanup === 'function') {
      registerCleanup(owner, cleanup)
    }
  })
  return dispose
}

export const domInject = inject

export function onCleanup(fn: CleanupFn): void {
  const owner = getCurrentOwner()
  if (!owner) {
    throw new Error('[ReactiveDOM] onCleanup() must be called inside a mounted component')
  }
  registerCleanup(owner, fn)
}

export function onMount(fn: () => void | CleanupFn): void {
  const owner = getCurrentOwner()
  if (!owner) {
    throw new Error('[ReactiveDOM] onMount() must be called inside a mounted component')
  }
  queueMicrotask(() => {
    const cleanup = fn()
    if (typeof cleanup === 'function') {
      registerCleanup(owner, cleanup)
    }
  })
}
