import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from './TopBar'
import { useAppStore } from '../store/useAppStore'

type ElectronApiMock = {
  checkUrls: ReturnType<typeof vi.fn>
  crawlSite: ReturnType<typeof vi.fn>
}

const INITIAL_STORE = useAppStore.getState()

function resetStore(partial?: Partial<ReturnType<typeof useAppStore.getState>>): void {
  useAppStore.setState(INITIAL_STORE, true)
  if (partial) {
    useAppStore.setState(partial)
  }
}

function createElectronApiMock(): ElectronApiMock {
  const checkUrls = vi.fn().mockResolvedValue(undefined)
  const crawlSite = vi.fn().mockResolvedValue(undefined)

  // Partial mock — the global `window.electronAPI` type requires the full
  // ElectronAPI shape, so cast to assign this subset of stubbed handlers.
  ;(window as any).electronAPI = {
    checkUrls,
    crawlSite,
    cancelCheck: vi.fn(),
    setPaused: vi.fn().mockResolvedValue(false),
    getPaused: vi.fn().mockResolvedValue(false),
    exportResults: vi.fn().mockResolvedValue(undefined),
    reloadWindow: vi.fn(),
    getScreenshot: vi.fn().mockResolvedValue(''),
    openExternal: vi.fn().mockResolvedValue(undefined),
    openScreenshotsFolder: vi.fn().mockResolvedValue(undefined),
    clearScreenshots: vi.fn().mockResolvedValue(undefined),
    onProgress: vi.fn().mockImplementation(() => () => {}),
    onResult: vi.fn().mockImplementation(() => () => {}),
    onStepUpdate: vi.fn().mockImplementation(() => () => {}),
    onExportStatus: vi.fn().mockImplementation(() => () => {}),
  }

  return { checkUrls, crawlSite }
}

describe('TopBar start flows', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    resetStore()
    vi.restoreAllMocks()
  })

  it('auto-adds textarea URLs and starts check when list is empty', async () => {
    const api = createElectronApiMock()
    resetStore({ mode: 'check', urls: [] })
    render(<TopBar />)

    fireEvent.change(screen.getByPlaceholderText('Paste URLs here (one per line)'), {
      target: { value: 'example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Check Links' }))

    await waitFor(() => {
      expect(api.checkUrls).toHaveBeenCalledWith(['https://example.com/'])
    })
    expect(useAppStore.getState().urls).toContain('https://example.com/')
  })

  it('shows inline error and does not start when no valid URLs are available', async () => {
    const api = createElectronApiMock()
    resetStore({ mode: 'check', urls: [] })
    render(<TopBar />)

    fireEvent.change(screen.getByPlaceholderText('Paste URLs here (one per line)'), {
      target: { value: 'bad input' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Check Links' }))

    expect(screen.getByRole('alert').textContent).toContain(
      'No valid URLs found. Add at least one valid http/https URL.'
    )
    expect(api.checkUrls).not.toHaveBeenCalled()
  })

  it('shows inline validation error for invalid crawl input', () => {
    const api = createElectronApiMock()
    resetStore({ mode: 'crawl', crawlDomain: '' })
    render(<TopBar />)

    fireEvent.change(screen.getByPlaceholderText('Enter domain to crawl (e.g. example.com)'), {
      target: { value: 'bad input' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start Crawl' }))

    expect(screen.getByRole('alert').textContent).toContain('Invalid URL')
    expect(api.crawlSite).not.toHaveBeenCalled()
  })

  it('shows inline error when crawl start fails immediately', async () => {
    const api = createElectronApiMock()
    api.crawlSite.mockRejectedValue(new Error('IPC down'))
    resetStore({ mode: 'crawl', crawlDomain: '' })
    render(<TopBar />)

    fireEvent.change(screen.getByPlaceholderText('Enter domain to crawl (e.g. example.com)'), {
      target: { value: 'example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start Crawl' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('IPC down')
    })
  })

  it('shows inline error when URL check start fails immediately', async () => {
    const api = createElectronApiMock()
    api.checkUrls.mockRejectedValue(new Error('IPC down'))
    resetStore({ mode: 'check', urls: [] })
    render(<TopBar />)

    fireEvent.change(screen.getByPlaceholderText('Paste URLs here (one per line)'), {
      target: { value: 'example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Check Links' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('IPC down')
    })
  })

  it('clears inline errors on input edits and mode switch', async () => {
    createElectronApiMock()
    resetStore({ mode: 'check', urls: [] })
    render(<TopBar />)

    const textarea = screen.getByPlaceholderText('Paste URLs here (one per line)')
    fireEvent.change(textarea, { target: { value: 'bad input' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check Links' }))
    expect(screen.getByRole('alert')).toBeTruthy()

    fireEvent.change(textarea, { target: { value: 'example.com' } })
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull()
    })

    fireEvent.change(textarea, { target: { value: 'still bad input' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check Links' }))
    expect(screen.getByRole('alert')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Check Website' }))
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })
})
