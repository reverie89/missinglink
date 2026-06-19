import { useEffect, useRef } from 'react'
import { GoCheck, GoAlert, GoFlame, GoX } from 'react-icons/go'
import { useAppStore, type Toast as ToastData } from '../store/useAppStore'
import styles from './Toast.module.css'

const AUTO_DISMISS_MS = 8000

export function Toast() {
  const toasts = useAppStore((s) => s.toasts)

  return (
    <div className={styles.layer} aria-live="polite">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  )
}

function ToastItem({ toast }: { toast: ToastData }) {
  const dismiss = useAppStore((s) => s.dismissToast)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pausedRef = useRef(false)

  useEffect(() => {
    function schedule() {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        if (!pausedRef.current) dismiss(toast.id)
        else schedule()
      }, AUTO_DISMISS_MS)
    }
    schedule()
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [toast.id, dismiss])

  const role = toast.variant === 'error' ? 'alert' : 'status'

  return (
    <div
      className={`${styles.toast} ${styles[toast.variant]}`}
      role={role}
      onMouseEnter={() => {
        pausedRef.current = true
      }}
      onMouseLeave={() => {
        pausedRef.current = false
      }}
      onClick={() => dismiss(toast.id)}
    >
      <span className={styles.icon}>
        {toast.variant === 'success' ? (
          <GoCheck size={18} />
        ) : toast.variant === 'warning' ? (
          <GoAlert size={18} />
        ) : (
          <GoFlame size={18} />
        )}
      </span>
      <div className={styles.body}>
        <p className={styles.title}>{toast.title}</p>
        {toast.message && <p className={styles.message}>{toast.message}</p>}
        {toast.detail && <p className={styles.detail}>{toast.detail}</p>}
      </div>
      <button
        type="button"
        className={styles.closeBtn}
        aria-label="Dismiss notification"
        onClick={(e) => {
          e.stopPropagation()
          dismiss(toast.id)
        }}
      >
        <GoX size={16} />
      </button>
    </div>
  )
}
