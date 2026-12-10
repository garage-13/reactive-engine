import { h, type ComponentFn, type DomChild } from './index'

export interface FragmentProps {
  children?: DomChild
}

export function Fragment(props: FragmentProps): Node {
  const frag = document.createDocumentFragment()
  const children = props?.children
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      const c = children[i]
      if (c instanceof Node) frag.appendChild(c)
      else if (c != null && typeof c !== 'boolean') {
        frag.appendChild(document.createTextNode(String(c)))
      }
    }
  } else if (children instanceof Node) {
    frag.appendChild(children)
  } else if (children != null && typeof children !== 'boolean') {
    frag.appendChild(document.createTextNode(String(children)))
  }
  return frag
}

export function jsx(
  type: string | ComponentFn,
  props: Record<string, unknown> | null,
  key?: string | number
): Node {
  const { children, ...rest } = props ?? {}
  const finalProps = key !== undefined ? { ...rest, key } : rest
  return Array.isArray(children)
    ? h(type, finalProps, ...(children as DomChild[]))
    : children !== undefined
      ? h(type, finalProps, children as DomChild)
      : h(type, finalProps)
}

export const jsxs = jsx

export namespace JSX {
  export type Element = Node
  export interface ElementChildrenAttribute {
    children: {}
  }
  export interface IntrinsicElements {
    [elemName: string]: Record<string, unknown>
  }
}

declare global {
  namespace JSX {
    interface Element extends Node {}
    interface ElementChildrenAttribute {
      children: {}
    }
    interface IntrinsicElements {
      [elemName: string]: Record<string, unknown>
    }
  }
}
