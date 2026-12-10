import { h, type ComponentFn, type DomChild } from './index'
export { Fragment, type JSX, type FragmentProps } from './jsx-runtime'

export function jsxDEV(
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
