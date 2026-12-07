/** @jsxImportSource @pravosleva/reactive-engine/dom */
import baseClasses from '~/ui.common.module.scss'
import btnClasses from '~/shared/Button/ui.button.module.scss'
import { AbstractService, ReactiveEngine } from '@pravosleva/reactive-engine'
import { inject } from '@pravosleva/reactive-engine/dom'
import clsx from 'clsx'

class DomCounterLogic extends AbstractService {
  public counter = this.engine.signal<number>(0, 'dom-jsx:signal:counter')
  public doubledCounter = this.engine.computed<number>(
    () => this.counter.value * 2,
    'dom-jsx:computed:counter'
  )

  public inc = () => {
    this.counter.value += 1
  }
}

export const Example300 = (_props: Record<string, unknown>, _engine: ReactiveEngine) => {
  // const logic = engine.inject(DomCounterLogic)
  const logic = inject(DomCounterLogic)

  return (
    <div className={clsx(baseClasses.unit, baseClasses.stack2)}>
      <div className={baseClasses.absoluteUnitLabel}>Example 300: Fine-Grained DOM JSX</div>
      <code>
        {logic.counter} | x2 = {logic.doubledCounter}
      </code>
      <div className={baseClasses.catSection}>
        <button
          onClick={logic.inc}
          className={clsx(
            btnClasses.neonBtn,
            btnClasses['neonBtn--primary'],
            btnClasses['neonBtn--outlined']
          )}
        >
          INC
        </button>
      </div>
    </div>
  )
}
