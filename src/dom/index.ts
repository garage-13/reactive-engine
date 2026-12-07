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
    const dispose = scope.engine.effect(() => {
      setStyle(readAccessor(rawStyleVal))
    })
    registerCleanup(scope, dispose)
  } else {
    setStyle(rawStyleVal)
  }
}

export type ComponentFn<
  P = Record<string, unknown>,
  E extends ReactiveEngineCore = ReactiveEngineCore
> = (props: P, engine: E) => DomChild

interface ScopeOwner {
  engine: ReactiveEngineCore
  cleanups: CleanupFn[]
}

const ownerStack: ScopeOwner[] = []

function getCurrentOwner(): ScopeOwner | undefined {
  return ownerStack[ownerStack.length - 1]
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

function createScope(engine: ReactiveEngineCore): ScopeOwner {
  return { engine, cleanups: [] }
}

function runInScope<T>(scope: ScopeOwner, fn: () => T): T {
  ownerStack.push(scope)
  try {
    return fn()
  } finally {
    ownerStack.pop()
  }
}

function disposeScope(scope: ScopeOwner): void {
  const list = scope.cleanups
  for (let i = list.length - 1; i >= 0; i--) {
    list[i]()
  }
  list.length = 0
}

function registerCleanup(scope: ScopeOwner, fn: CleanupFn): void {
  scope.cleanups.push(fn)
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
    const dispose = scope.engine.effect(() => {
      update(readAccessor(rawVal))
    })
    registerCleanup(scope, dispose)
  } else {
    update(rawVal)
  }
}

function appendChildNormalized(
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

  if (isDynamic(child)) {
    const textNode = document.createTextNode('')
    parent.appendChild(textNode)
    const dispose = scope.engine.effect(() => {
      const resolved = readAccessor(child)
      textNode.data =
        resolved === null || resolved === undefined || typeof resolved === 'boolean'
          ? ''
          : String(resolved)
    })
    registerCleanup(scope, dispose)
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

  const dispose = parentOwner.engine.effect(() => {
    const condValue = readAccessor(props.when)
    const isTruthy = Boolean(condValue)

    if (isTruthy === lastTruthy) return
    lastTruthy = isTruthy

    clearBranch()

    if (isTruthy) {
      const nextScope = createScope(parentOwner.engine)
      branchScope = nextScope
      const content = parentOwner.engine.untrack(() =>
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
      const content = parentOwner.engine.untrack(() =>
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

export function For<T, K extends string | number>(props: ForProps<T, K>): DocumentFragment {
  const parentOwner = getCurrentOwner()
  if (!parentOwner) {
    throw new Error('[ReactiveDOM] For() must be called inside a mounted tree')
  }

  const frag = document.createDocumentFragment()
  const anchor = document.createComment('for')
  frag.appendChild(anchor)

  let entries = new Map<K, ForEntry<K>>()

  const dispose = parentOwner.engine.effect(() => {
    const list = readAccessor(props.each)
    const parent = anchor.parentNode
    if (!parent) return

    const nextEntries = new Map<K, ForEntry<K>>()
    const orderedEntries: ForEntry<K>[] = []

    for (let i = 0; i < list.length; i++) {
      const item = list[i]
      const key = props.keyFn(item, i)
      let entry = entries.get(key)

      if (!entry) {
        const itemScope = createScope(parentOwner.engine)
        const content = parentOwner.engine.untrack(() =>
          runInScope(itemScope, () => props.children(item, i))
        )
        const temp = document.createDocumentFragment()
        appendChildNormalized(temp, content, itemScope)
        entry = {
          key,
          scope: itemScope,
          nodes: Array.from(temp.childNodes),
        }
      }

      nextEntries.set(key, entry)
      orderedEntries.push(entry)
    }

    // Удаляем элементы, которых больше нет в списке, и освобождаем их скоупы
    for (const [oldKey, oldEntry] of entries) {
      if (!nextEntries.has(oldKey)) {
        disposeScope(oldEntry.scope)
        for (let i = 0; i < oldEntry.nodes.length; i++) {
          const n = oldEntry.nodes[i]
          n.parentNode?.removeChild(n)
        }
      }
    }

    // Выстраиваем DOM-узлы в актуальном порядке без пересоздания существующих элементов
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
