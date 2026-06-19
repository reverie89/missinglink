import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCategory, type LinkCheckResult } from '../../../shared/types'
import { useAppStore } from '../store/useAppStore'
import { getResultKey } from '../utils/results'
import { ScreenshotModal } from './ScreenshotModal'
import styles from './ScreenshotModal.module.css'

const LONG_URL =
  'https://example.com/really/long/path/that/keeps/going/and/going/and/going/for/testing/screenshot/modal/url/rendering?with=query&and=more&parameters=to-force-overflow'

const BASE_RESULT: LinkCheckResult = {
  url: LONG_URL,
  status: 404,
  statusText: 'Not Found',
  responseTime: 123,
  errorCategory: ErrorCategory.NOT_FOUND,
  errorDetails: {
    specificError: '404 Not Found',
    description: 'Link returned not found',
    suggestedAction: 'Update URL',
    isRetryable: false,
  },
  screenshotPath: '/tmp/screenshot.png',
  checkedAt: '2026-03-07T00:00:00.000Z',
}

function setSelectedResult(url: string = LONG_URL): void {
  // The modal derives its row from the live results array via selectedResultKey,
  // so the result must be present in crawlResults (the active mode's array) and
  // the key set to match.
  const result: LinkCheckResult = { ...BASE_RESULT, url }
  useAppStore.setState({
    mode: 'crawl',
    crawlResults: [result],
    selectedResultKey: getResultKey(result),
  })
}

function setClipboardWriteText(mock: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: mock,
    },
  })
}

function setExecCommand(mock: ReturnType<typeof vi.fn>): void {
  // `execCommand` is deprecated and absent from the TS DOM lib, so cast to assign the mock.
  ;(document as any).execCommand = mock
}

describe('ScreenshotModal', () => {
  beforeEach(() => {
    vi.useRealTimers()
    useAppStore.setState({ selectedResultKey: null, crawlResults: [] })
    // Partial mock — only the IPC surface this component touches. Cast because
    // the global `window.electronAPI` type requires the full ElectronAPI shape.
    ;(window as any).electronAPI = {
      getScreenshot: vi.fn().mockImplementation(() => new Promise<string>(() => {})),
    }
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState({ selectedResultKey: null, crawlResults: [] })
    vi.clearAllMocks()
  })

  it('renders URL in a dedicated scrollable header container and icon-only copy control', () => {
    setSelectedResult()
    render(<ScreenshotModal />)

    const urlEl = screen.getByTitle(LONG_URL)
    expect(urlEl.className).toContain(styles.url)

    const copyBtn = screen.getByRole('button', { name: 'Copy URL' })
    expect(copyBtn.getAttribute('title')).toBe('Copy URL')
    expect(screen.getByTestId('screenshot-url-copy-icon')).toBeTruthy()
  })

  it('copies URL using clipboard API and resets tooltip label after timeout', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)
    setSelectedResult()
    render(<ScreenshotModal />)

    const copyBtn = screen.getByRole('button', { name: 'Copy URL' })
    fireEvent.click(copyBtn)

    await act(async () => {
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(LONG_URL)
    expect(copyBtn.getAttribute('title')).toBe('Copied!')
    expect(copyBtn.getAttribute('aria-label')).toBe('Copied!')
    expect(screen.getByTestId('screenshot-url-copy-copied-icon')).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(copyBtn.getAttribute('title')).toBe('Copy URL')
  })

  it('falls back to execCommand when clipboard API fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('permission denied'))
    const execCommand = vi.fn().mockReturnValue(true)
    setClipboardWriteText(writeText)
    setExecCommand(execCommand)
    setSelectedResult()
    render(<ScreenshotModal />)

    const copyBtn = screen.getByRole('button', { name: 'Copy URL' })
    fireEvent.click(copyBtn)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(LONG_URL)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(copyBtn.getAttribute('title')).toBe('Copied!')
    expect(screen.getByTestId('screenshot-url-copy-copied-icon')).toBeTruthy()
  })

  it('copies Found On fallback value from metadata', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)
    setSelectedResult()
    render(<ScreenshotModal />)

    const foundOnCopyBtn = screen.getByRole('button', { name: 'Copy Found On' })
    fireEvent.click(foundOnCopyBtn)

    await act(async () => {
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledWith('Direct URL check')
    expect(foundOnCopyBtn.getAttribute('title')).toBe('Copied!')
  })

  it('shows temporary failure feedback when clipboard and fallback fail', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockRejectedValue(new Error('permission denied'))
    const execCommand = vi.fn().mockReturnValue(false)
    setClipboardWriteText(writeText)
    setExecCommand(execCommand)
    setSelectedResult()
    render(<ScreenshotModal />)

    const copyBtn = screen.getByRole('button', { name: 'Copy URL' })
    fireEvent.click(copyBtn)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(copyBtn.getAttribute('title')).toBe('Copy failed')
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy failed')
    expect(screen.getByTestId('screenshot-url-copy-icon')).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(copyBtn.getAttribute('title')).toBe('Copy URL')
  })
})
