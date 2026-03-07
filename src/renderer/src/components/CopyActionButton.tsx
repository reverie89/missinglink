import { useEffect, useRef, useState, type MouseEvent } from 'react'
import styles from './CopyActionButton.module.css'

type CopyStatus = 'idle' | 'copied' | 'failed'

interface CopyActionButtonProps {
  value: string
  className?: string
  label?: string
  testIdPrefix?: string
  stopPropagation?: boolean
}

function CopyIcon({ testId }: { testId: string }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-testid={testId}
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function CopiedIcon({ testId }: { testId: string }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-testid={testId}
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below.
    }
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    textarea.style.pointerEvents = 'none'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const copied = document.execCommand('copy')
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

export function CopyActionButton({
  value,
  className,
  label = 'Copy',
  testIdPrefix = 'copy-action',
  stopPropagation = false,
}: CopyActionButtonProps) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle')
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const tooltip =
    copyStatus === 'copied'
      ? 'Copied!'
      : copyStatus === 'failed'
        ? 'Copy failed'
        : label

  useEffect(() => {
    setCopyStatus('idle')
  }, [value])

  useEffect(() => {
    return () => {
      if (copyResetTimer.current) {
        clearTimeout(copyResetTimer.current)
      }
    }
  }, [])

  function scheduleReset() {
    if (copyResetTimer.current) {
      clearTimeout(copyResetTimer.current)
    }
    copyResetTimer.current = setTimeout(() => {
      setCopyStatus('idle')
      copyResetTimer.current = null
    }, 1500)
  }

  async function handleCopyClick(e: MouseEvent<HTMLButtonElement>) {
    if (stopPropagation) {
      e.stopPropagation()
    }

    const copied = await copyText(value)
    setCopyStatus(copied ? 'copied' : 'failed')
    scheduleReset()
  }

  const buttonClassName = className
    ? `${styles.button} ${className}`
    : styles.button

  return (
    <button
      type="button"
      className={buttonClassName}
      onClick={handleCopyClick}
      title={tooltip}
      aria-label={tooltip}
      data-testid={`${testIdPrefix}-button`}
    >
      {copyStatus === 'copied' ? (
        <CopiedIcon testId={`${testIdPrefix}-copied-icon`} />
      ) : (
        <CopyIcon testId={`${testIdPrefix}-icon`} />
      )}
    </button>
  )
}
