import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

export function Modal({ title, onClose, children, className = '' }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog className={'dialog ' + className} aria-labelledby={id} ref={ref}
      onCancel={e => { e.preventDefault(); onClose() }}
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
