export type UpdaterPhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'dev-disabled'

export interface UpdaterStatus {
  phase: UpdaterPhase
  currentVersion: string
  availableVersion: string | null
  releaseNotes: string | null
  releaseDate: string | null
  releaseUrl: string
  percent: number
  transferredBytes: number
  totalBytes: number
  bytesPerSecond: number
  error: string | null
  autoInstallAfterDownload: boolean
}

export interface DesktopBridge {
  getMeta(): Promise<{
    apiBase: string
    port: number
    version: string
    dataDir: string
  }>
  pickFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>
  pickFolder(): Promise<string | null>
  readText(filePath: string): Promise<string>
  saveJson(payload: { defaultName: string; content: string }): Promise<string | null>
  openUrl(url: string): Promise<void>
  getUpdaterStatus(): Promise<UpdaterStatus>
  checkForUpdate(): Promise<UpdaterStatus>
  downloadUpdate(autoInstall?: boolean): Promise<boolean>
  quitAndInstallUpdate(): Promise<boolean>
  onUpdaterStatusChanged(callback: (status: UpdaterStatus) => void): () => void
}

declare global {
  interface Window {
    desktop: DesktopBridge
  }
}
