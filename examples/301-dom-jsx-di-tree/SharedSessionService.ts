import { AbstractService } from '@pravosleva/reactive-engine'

export class SharedSessionService extends AbstractService {
  public steps = this.engine.signal<number>(0, 'dom-jsx:301:steps')
  public status = this.engine.computed<string>(
    () => (this.steps.value === 0 ? 'Idle' : `Active (${this.steps.value} steps)`),
    'dom-jsx:301:status'
  )

  public nextStep = () => {
    this.steps.value += 1
  }

  public reset = () => {
    this.steps.value = 0
  }
}
