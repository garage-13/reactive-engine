/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { inject } from '@pravosleva/reactive-engine/dom'
import { SharedSessionService } from './SharedSessionService'

export const HeaderStatus = (_props: Record<string, unknown>, _engine: ReactiveEngine) => {
  const session = inject(SharedSessionService)
  // OR THIS: const session = engine.inject(SharedSessionService)

  return (
    <div>
      <strong>Status:</strong> <code>{session.status}</code>
    </div>
  )
}
