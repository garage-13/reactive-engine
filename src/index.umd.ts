export * from './index'
export {
  h,
  Show,
  For,
  inject,
  inject as domInject,
  useEngine,
  onMount,
  onCleanup,
  mount,
  type DomChild,
  type ComponentFn,
  type MountResult,
} from './dom/index'

export { Fragment } from './dom/jsx-runtime'

export {
  createRouter,
  useRouter,
  RouterView,
  Link,
  type RouterMode,
  type RouteDefinition,
  type RouteContext,
  type MatchedRoute,
  type RouterOptions,
  type ReactiveRouter,
  type RouterViewProps,
  type LinkProps,
} from './router/index'
