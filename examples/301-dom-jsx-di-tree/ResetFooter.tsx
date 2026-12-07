/** @jsxImportSource @pravosleva/reactive-engine/dom */
import baseClasses from '~/ui.common.module.scss'
import btnClasses from '~/shared/Button/ui.button.module.scss'
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { Show, inject } from '@pravosleva/reactive-engine/dom'
import clsx from 'clsx'
import { SharedSessionService } from './SharedSessionService'

export const ResetFooter = (_props: Record<string, unknown>, engine: ReactiveEngine) => {
  const session = inject(SharedSessionService)
  // OR THIS: const session = engine.inject(SharedSessionService)

  return (
    <Show when={() => session.steps.value > 0}>
      <div className={baseClasses.catSection}>
        <button
          onClick={session.reset}
          className={clsx(btnClasses.neonBtn, btnClasses['neonBtn--outlined'])}
        >
          Reset ({session.steps})
        </button>
      </div>
    </Show>
  )
}
