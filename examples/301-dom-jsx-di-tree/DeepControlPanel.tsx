/** @jsxImportSource @pravosleva/reactive-engine/dom */
import baseClasses from '~/ui.common.module.scss'
import btnClasses from '~/shared/Button/ui.button.module.scss'
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { inject } from '@pravosleva/reactive-engine/dom'
import clsx from 'clsx'
import { SharedSessionService } from './SharedSessionService'

export const DeepControlPanel = (_props: Record<string, unknown>, _engine: ReactiveEngine) => {
  const session = inject(SharedSessionService)
  // OR THIS: const session = engine.inject(SharedSessionService)

  return (
    <div className={baseClasses.catSection}>
      <button
        onClick={session.nextStep}
        className={clsx(
          btnClasses.neonBtn,
          btnClasses['neonBtn--primary'],
          btnClasses['neonBtn--outlined']
        )}
      >
        + Step
      </button>
    </div>
  )
}
