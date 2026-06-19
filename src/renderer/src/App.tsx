import { ErrorBoundary } from './components/ErrorBoundary'
import { TopBar } from './components/TopBar'
import { ReportTable } from './components/ReportTable'
import { ScreenshotModal } from './components/ScreenshotModal'
import { Toast } from './components/Toast'
import styles from './App.module.css'

export function App() {
  return (
    <ErrorBoundary>
      <div className={styles.layout}>
        <TopBar />
        <ReportTable />
        <Toast />
        <ScreenshotModal />
      </div>
    </ErrorBoundary>
  )
}
