/** @jsxImportSource @pravosleva/reactive-engine/dom */
import baseClasses from '~/ui.common.module.scss'
import clsx from 'clsx'
import { HeaderStatus } from './HeaderStatus'
import { DeepControlPanel } from './DeepControlPanel'
import { ResetFooter } from './ResetFooter'

export const Example301 = () => {
  return (
    <div className={clsx(baseClasses.unit, baseClasses.stack2)}>
      <div className={baseClasses.absoluteUnitLabel}>DI 3-Level Tree (No Props)</div>
      <HeaderStatus />
      <div style={{ paddingLeft: '12px', borderLeft: '2px solid rgba(148, 163, 184, 0.35)' }}>
        <DeepControlPanel />
        <div style={{ paddingLeft: '12px', borderLeft: '2px solid rgba(148, 163, 184, 0.35)' }}>
          <ResetFooter />
        </div>
      </div>
    </div>
  )
}
