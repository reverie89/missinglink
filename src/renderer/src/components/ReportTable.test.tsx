import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCategory, type LinkCheckResult } from '../../../shared/types'
import { useAppStore } from '../store/useAppStore'
import { ReportTable } from './ReportTable'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 40,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 40,
      })),
  }),
}))

const INITIAL_STORE = useAppStore.getState()

const PAGE_URL = 'https://example.com/articles/123'
const LINK_URL = 'https://broken.example.com/target'
const DIRECT_LINK_URL = 'https://example.com/direct-check'

const RESULT: LinkCheckResult = {
  sn: 1,
  url: LINK_URL,
  status: 404,
  statusText: 'Not Found',
  responseTime: 210,
  errorCategory: ErrorCategory.NOT_FOUND,
  errorDetails: {
    specificError: '404 Not Found',
    description: 'Missing resource',
    suggestedAction: 'Update the link',
    isRetryable: false,
  },
  checkedAt: '2026-03-08T00:00:00.000Z',
  foundOnPage: PAGE_URL,
}

const DIRECT_RESULT: LinkCheckResult = {
  sn: 2,
  url: DIRECT_LINK_URL,
  status: 500,
  statusText: 'Server Error',
  responseTime: 99,
  errorCategory: ErrorCategory.SERVER_ERROR,
  errorDetails: {
    specificError: '500 Internal Server Error',
    description: 'Server failed',
    suggestedAction: 'Retry later',
    isRetryable: true,
  },
  checkedAt: '2026-03-08T00:01:00.000Z',
}

function setClipboardWriteText(mock: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: mock,
    },
  })
}

describe('ReportTable copy actions', () => {
  function setBaseStore(result: LinkCheckResult): void {
    useAppStore.setState(INITIAL_STORE, true)
    useAppStore.setState({
      mode: 'crawl',
      crawlResults: [result],
      urlCheckResults: [],
      showFilter: 'all',
      searchQuery: '',
      sortColumn: null,
      sortDirection: 'asc',
      checkedRows: new Set<string>(),
    })
  }

  beforeEach(() => {
    vi.useRealTimers()
    setBaseStore(RESULT)
    // Partial mock — only the IPC surface this component touches. Cast because
    // the global `window.electronAPI` type requires the full ElectronAPI shape.
    ;(window as any).electronAPI = {
      openExternal: vi.fn(),
      openScreenshotsFolder: vi.fn(),
    }
  })

  it('renders page/link copy controls and does not expand group when page copy is clicked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)
    render(<ReportTable />)

    const pageCopyBtn = screen.getByRole('button', { name: 'Copy Page URL' })
    fireEvent.click(pageCopyBtn)

    await act(async () => {
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledWith(PAGE_URL)
    expect(screen.queryByRole('button', { name: 'Copy Link URL' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: `Expand ${PAGE_URL}` }))
    expect(screen.getByRole('button', { name: 'Copy Link URL' })).toBeTruthy()
  })

  it('hides page copy control for Direct URL Checks group and keeps link copy working', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)
    setBaseStore(DIRECT_RESULT)
    render(<ReportTable />)

    expect(screen.queryByRole('button', { name: 'Copy Page URL' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Copy Page' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Expand Direct URL Checks' }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy Link URL' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledWith(DIRECT_LINK_URL)
  })

  it('copies page and link URLs without breaking existing open-link actions', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeText)
    const openExternal = vi.fn()
    // Partial mock — only the IPC surface this test exercises (see note above).
    ;(window as any).electronAPI = {
      openExternal,
      openScreenshotsFolder: vi.fn(),
    }

    render(<ReportTable />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy Page URL' }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(PAGE_URL)
    expect(openExternal).toHaveBeenCalledTimes(0)

    fireEvent.click(screen.getByRole('button', { name: `Expand ${PAGE_URL}` }))
    fireEvent.click(screen.getByRole('button', { name: LINK_URL }))
    expect(openExternal).toHaveBeenCalledWith(LINK_URL)

    fireEvent.click(screen.getByRole('button', { name: 'Copy Link URL' }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(LINK_URL)
    expect(openExternal).toHaveBeenCalledTimes(1)
  })
})
