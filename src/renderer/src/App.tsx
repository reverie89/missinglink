import { ErrorBoundary } from './components/ErrorBoundary'
import { TopBar } from './components/TopBar'
import { ReportTable } from './components/ReportTable'
import { ScreenshotModal } from './components/ScreenshotModal'
import styles from './App.module.css'

export function App() {
  return (
    <ErrorBoundary>
      <div className={styles.layout}>
        <TopBar />
        <ReportTable />
        <ScreenshotModal />
      </div>
    </ErrorBoundary>
  )
}
