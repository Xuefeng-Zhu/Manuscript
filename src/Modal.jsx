import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

export function Modal({ title, onClose, children, className = '' }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current
    const opener = document.activeElement
    el.showModal()
    return () => {
      el.close()
      // The dialog is already detached here, so return focus explicitly.
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return (
    <dialog className={'dialog ' + className} aria-labelledby={id} ref={ref}
      onCancel={e => { e.preventDefault(); onClose() }}
      // A repeated Escape can close the dialog without a cancel event.
      onClose={e => { if (e.target === ref.current && !ref.current.open) onClose() }}
      onClick={e => { if (e.target === ref.current) onClose() }}>
      <div>
        <div className="dialogTop">
          <h2 id={id}>{title}</h2>
          <button className="icon" aria-label="Close" onClick={onClose}><X /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
