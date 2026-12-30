import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getMeta: () => ipcRenderer.invoke('poster:getMeta'),
  pickFile: (filters?: { name: string; extensions: string[] }[]) =>
    ipcRenderer.invoke('dialog:pickFile', filters),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  readText: (filePath: string) => ipcRenderer.invoke('fs:readText', filePath),
  saveJson: (payload: { defaultName: string; content: string }) =>
    ipcRenderer.invoke('dialog:saveJson', payload),
  openUrl: (url: string) => ipcRenderer.invoke('shell:openUrl', url),
  getUpdaterStatus: () => ipcRenderer.invoke('updater:get-status'),
  checkForUpdate: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: (autoInstall = true) => ipcRenderer.invoke('updater:download', autoInstall),
  quitAndInstallUpdate: () => ipcRenderer.invoke('updater:quit-and-install'),
  onUpdaterStatusChanged: (callback: (status: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: unknown): void => {
      callback(status)
    }
    ipcRenderer.on('updater:status-changed', listener)
    return () => {
      ipcRenderer.removeListener('updater:status-changed', listener)
    }
  }
}

contextBridge.exposeInMainWorld('desktop', api)
