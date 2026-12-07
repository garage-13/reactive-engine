/** @jsxImportSource @pravosleva/reactive-engine/dom */
import baseClasses from './ui.common.module.scss'
import clsx from 'clsx'
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { mount } from '@pravosleva/reactive-engine/dom'
import { Example300 } from './300-dom-jsx/Example300'
import { Example301 } from './301-dom-jsx-di-tree/Example301'
import { Example302 } from './302-dom-jsx-list/Example302'

export const App = (_props: Record<string, unknown>, _engine: ReactiveEngine) => {
  return (
    <div className={clsx(baseClasses.stack4, baseClasses.appWrapper)}>
      <div className={baseClasses.stack0}>
        <h2>(ReactiveEngine DOM JSX) Fine-Grained UI</h2>
        <div className={clsx(baseClasses.unitsWrapper)}>
          <Example300 />
          <Example301 />
          <Example302 />
        </div>
      </div>
    </div>
  )
}

export function initReactiveEngineApp(containerId: string): void {
  const container = document.getElementById(containerId)
  if (!container) return

  const engine = new ReactiveEngine({
    logger: {
      isEnabled: true,
      traceTime: true,
      filter: /^dom-jsx*/,
    },
  })

  mount(container, App, engine)
}
