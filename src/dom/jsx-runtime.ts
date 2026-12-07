import { ReactiveEngineCore } from '../core'
import { h, type ComponentFn, type DomChild, type ElementProps } from './index'

export interface JsxProps extends ElementProps {
  children?: DomChild | DomChild[]
}

export function Fragment(props: { children?: DomChild | DomChild[] }): DomChild {
  return props.children ?? null
}

export function jsx<P extends Record<string, unknown> = JsxProps, E extends ReactiveEngineCore = ReactiveEngineCore>(type: string | ComponentFn<P, E> | typeof Fragment, props: P | null): Node {
  if (type === Fragment) {
    return h(
      (p: { children?: DomChild | DomChild[] }) => p.children ?? null,
      (props ?? {}) as { children?: DomChild | DomChild[] }
    )
  }

  if (!props || !('children' in props)) {
    return h(type as string | ComponentFn<P>, props)
  }

  const { children, ...rest } = props
  if (Array.isArray(children)) {
    return h(type as string | ComponentFn<P>, rest as P, ...children)
  }
  return h(type as string | ComponentFn<P>, rest as P, children as DomChild)
}

export const jsxs = jsx

export namespace JSX {
  export type Element = Node

  export interface ElementChildrenAttribute {
    children: {}
  }

  export interface IntrinsicAttributes {
    key?: string | number
  }

  export interface IntrinsicElements {
    [tagName: string]: ElementProps & { children?: DomChild | DomChild[] }
  }
}
