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
}

declare global {
  interface Window {
    desktop: DesktopBridge
  }
}
