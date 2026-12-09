import { ReactiveEngine, ReactiveEngineCore } from '../index'
import type { ISignalLike } from '../core/types'
import {
  h,
  getCurrentOwner,
  createScope,
  disposeScope,
  runInScope,
  appendChildNormalized,
  registerCleanup,
  type ComponentFn,
  type DomChild,
  type ScopeOwner,
} from '../dom/index'

export type RouterMode = 'history' | 'hash'

export interface RouteDefinition {
  path: string
  component: ComponentFn<Record<string, unknown>>
  /** Опциональный guard: вернуть false или строку редиректа '/login' */
  beforeEnter?: (ctx: RouteContext) => boolean | string
}

export interface RouteContext {
  path: string
  params: Record<string, string>
  query: Record<string, string>
}

export interface MatchedRoute {
  route: RouteDefinition
  params: Record<string, string>
}

export interface RouterOptions {
  engine: ReactiveEngine | ReactiveEngineCore
  routes: RouteDefinition[]
  mode?: RouterMode
  /** Базовый префикс пути, например '/docs/_exp/radar' */
  base?: string
}

export interface ReactiveRouter {
  readonly mode: RouterMode
  readonly path: ISignalLike<string>
  readonly query: ISignalLike<Record<string, string>>
  readonly matched: ISignalLike<MatchedRoute | null>
  readonly params: ISignalLike<Record<string, string>>
  navigate: (to: string, options?: { replace?: boolean }) => void
  back: () => void
  isActive: (to: string, exact?: boolean) => boolean
  destroy: () => void
}

interface CompiledRoute {
  def: RouteDefinition
  keys: string[]
  regex: RegExp
  isWildcard: boolean
}

function normalizePath(raw: string): string {
  if (!raw) return '/'
  const clean = raw.split('?')[0].split('#')[0]
  const withSlash = clean.startsWith('/') ? clean : `/${clean}`
  return withSlash.length > 1 && withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash
}

function parseQuery(searchStr: string): Record<string, string> {
  const result: Record<string, string> = {}
  const idx = searchStr.indexOf('?')
  if (idx === -1) return result
  const params = new URLSearchParams(searchStr.slice(idx + 1))
  params.forEach((val, key) => {
    result[key] = val
  })
  return result
}

function compileRoutes(routes: RouteDefinition[]): CompiledRoute[] {
  return routes.map((def) => {
    const normalized = normalizePath(def.path)
    if (normalized === '*' || normalized === '/*') {
      return { def, keys: [], regex: /^.*$/, isWildcard: true }
    }
    const keys: string[] = []
    const pattern = normalized
      .split('/')
      .map((segment) => {
        if (segment.startsWith(':')) {
          keys.push(segment.slice(1))
          return '([^/]+)'
        }
        return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      })
      .join('/')

    return {
      def,
      keys,
      regex: new RegExp(`^${pattern}$`),
      isWildcard: false,
    }
  })
}

let activeRouterInstance: ReactiveRouter | null = null

export function useRouter(): ReactiveRouter {
  if (!activeRouterInstance) {
    throw new Error('[ReactiveRouter] No active router found. Call createRouter() first.')
  }
  return activeRouterInstance
}

export function createRouter(options: RouterOptions): ReactiveRouter {
  const mode: RouterMode = options.mode ?? 'history'
  const base = options.base ? normalizePath(options.base) : ''
  const compiled = compileRoutes(options.routes)

  const stripBase = (fullPath: string): string => {
    const norm = normalizePath(fullPath)
    if (base && base !== '/' && norm.startsWith(base)) {
      return normalizePath(norm.slice(base.length) || '/')
    }
    return norm
  }

  const readLocation = (): { path: string; rawSearch: string } => {
    if (typeof window === 'undefined') {
      return { path: '/', rawSearch: '' }
    }
    if (mode === 'hash') {
      const hash = window.location.hash.slice(1) || '/'
      return { path: normalizePath(hash), rawSearch: hash }
    }
    return {
      path: stripBase(window.location.pathname),
      rawSearch: window.location.search,
    }
  }

  const initial = readLocation()
  const pathSignal = options.engine.signal<string>(initial.path)
  const rawSearchSignal = options.engine.signal<string>(initial.rawSearch)

  const queryComputed = options.engine.computed<Record<string, string>>(() =>
    parseQuery(rawSearchSignal.value)
  )

  const matchedComputed = options.engine.computed<MatchedRoute | null>(() => {
    const currentPath = pathSignal.value
    for (let i = 0; i < compiled.length; i++) {
      const item = compiled[i]
      const match = item.regex.exec(currentPath)
      if (match) {
        const params: Record<string, string> = {}
        for (let k = 0; k < item.keys.length; k++) {
          params[item.keys[k]] = decodeURIComponent(match[k + 1] ?? '')
        }
        return { route: item.def, params }
      }
    }
    return null
  })

  const paramsComputed = options.engine.computed<Record<string, string>>(
    () => matchedComputed.value?.params ?? {}
  )

  const syncFromBrowser = (): void => {
    const next = readLocation()
    options.engine.batch(() => {
      pathSignal.value = next.path
      rawSearchSignal.value = next.rawSearch
    })
  }

  const navigate = (to: string, navOptions?: { replace?: boolean }): void => {
    const nextPath = normalizePath(to)
    const qIdx = to.indexOf('?')
    const nextSearch = qIdx !== -1 ? to.slice(qIdx) : ''
    const nextQuery = parseQuery(nextSearch)

    // Проверка beforeEnter guard перед переходом
    for (let i = 0; i < compiled.length; i++) {
      const item = compiled[i]
      const match = item.regex.exec(nextPath)
      if (match && item.def.beforeEnter) {
        const params: Record<string, string> = {}
        for (let k = 0; k < item.keys.length; k++) {
          params[item.keys[k]] = decodeURIComponent(match[k + 1] ?? '')
        }
        const guardResult = item.def.beforeEnter({
          path: nextPath,
          params,
          query: nextQuery,
        })
        if (guardResult === false) return
        if (typeof guardResult === 'string') {
          navigate(guardResult, { replace: true })
          return
        }
        break
      }
    }

    if (typeof window !== 'undefined') {
      if (mode === 'hash') {
        const targetHash = `#${nextPath}${nextSearch}`
        if (navOptions?.replace) {
          window.history.replaceState(null, '', targetHash)
        } else {
          window.location.hash = targetHash
        }
      } else {
        const fullUrl = `${base === '/' ? '' : base}${nextPath}${nextSearch}`
        if (navOptions?.replace) {
          window.history.replaceState(null, '', fullUrl)
        } else {
          window.history.pushState(null, '', fullUrl)
        }
      }
    }

    options.engine.batch(() => {
      pathSignal.value = nextPath
      rawSearchSignal.value = nextSearch
    })
  }

  const back = (): void => {
    if (typeof window !== 'undefined') {
      window.history.back()
    }
  }

  const isActive = (to: string, exact = false): boolean => {
    const target = normalizePath(to)
    const current = pathSignal.value
    if (exact) return current === target
    if (target === '/') return current === '/'
    return current === target || current.startsWith(`${target}/`)
  }

  const eventName = mode === 'hash' ? 'hashchange' : 'popstate'
  if (typeof window !== 'undefined') {
    window.addEventListener(eventName, syncFromBrowser)
  }

  const router: ReactiveRouter = {
    mode,
    path: pathSignal,
    query: queryComputed,
    matched: matchedComputed,
    params: paramsComputed,
    navigate,
    back,
    isActive,
    destroy: () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener(eventName, syncFromBrowser)
      }
      if (activeRouterInstance === router) {
        activeRouterInstance = null
      }
    },
  }

  activeRouterInstance = router
  return router
}

// =============================================================================
// Декларативные JSX / DOM компоненты роутера
// =============================================================================

export interface RouterViewProps {
  router?: ReactiveRouter
  fallback?: ComponentFn | DomChild
}

export function RouterView(props: RouterViewProps): DocumentFragment {
  const router = props.router ?? useRouter()
  const parentOwner = getCurrentOwner()
  if (!parentOwner) {
    throw new Error('[ReactiveRouter] <RouterView /> must be rendered inside mount()')
  }

  const frag = document.createDocumentFragment()
  const anchor = document.createComment('router-view')
  frag.appendChild(anchor)

  let branchScope: ScopeOwner | null = null
  let branchNodes: Node[] = []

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

  const renderBranch = (content: DomChild, scope: ScopeOwner): void => {
    const temp = document.createDocumentFragment()
    appendChildNormalized(temp, content, scope)
    branchNodes = Array.from(temp.childNodes)
    anchor.parentNode?.insertBefore(temp, anchor.nextSibling)
  }

  const dispose = parentOwner.engine.effect(() => {
    const matched = router.matched.value
    clearBranch()

    if (matched) {
      const nextScope = createScope(parentOwner.engine)
      branchScope = nextScope
      const content = parentOwner.engine.untrack(() =>
        runInScope(nextScope, () => matched.route.component(matched.params, parentOwner.engine))
      )
      renderBranch(content, nextScope)
    } else if (props.fallback !== undefined) {
      const nextScope = createScope(parentOwner.engine)
      branchScope = nextScope
      const content = parentOwner.engine.untrack(() =>
        runInScope(nextScope, () =>
          typeof props.fallback === 'function'
            ? (props.fallback as ComponentFn)({}, parentOwner.engine)
            : props.fallback
        )
      )
      renderBranch(content, nextScope)
    }
  })

  registerCleanup(parentOwner, () => {
    dispose()
    clearBranch()
  })

  return frag
}

export interface LinkProps {
  to: string
  router?: ReactiveRouter
  exact?: boolean
  activeClass?: string
  class?: string | (() => string) | ISignalLike<string>
  replace?: boolean
  children?: DomChild
  [key: string]: unknown
}

export function Link(props: LinkProps): HTMLAnchorElement {
  const {
    to,
    router: customRouter,
    exact,
    activeClass = 'active',
    class: rawClass,
    replace,
    children,
    ...restProps
  } = props

  const router = customRouter ?? useRouter()
  const href = router.mode === 'hash' ? `#${normalizePath(to)}` : normalizePath(to)

  const handleClick = (e: MouseEvent): void => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return
    }
    e.preventDefault()
    router.navigate(to, { replace })
  }

  return h(
    'a',
    {
      ...restProps,
      href,
      class: () => {
        const resolvedBase =
          typeof rawClass === 'function'
            ? (rawClass as () => string)()
            : rawClass && typeof rawClass === 'object' && 'value' in rawClass
              ? String((rawClass as ISignalLike<string>).value)
              : String(rawClass ?? '')
        const active = router.isActive(to, exact)
        return [resolvedBase, active ? activeClass : ''].filter(Boolean).join(' ')
      },
      onClick: handleClick,
    },
    children
  ) as HTMLAnchorElement
}
