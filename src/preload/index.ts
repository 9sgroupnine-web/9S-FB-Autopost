import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getMeta: () => ipcRenderer.invoke('poster:getMeta'),
  pickFile: (filters?: { name: string; extensions: string[] }[]) =>
    ipcRenderer.invoke('dialog:pickFile', filters),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  readText: (filePath: string) => ipcRenderer.invoke('fs:readText', filePath),
  saveJson: (payload: { defaultName: string; content: string }) =>
    ipcRenderer.invoke('dialog:saveJson', payload),
  openUrl: (url: string) => ipcRenderer.invoke('shell:openUrl', url)
}

contextBridge.exposeInMainWorld('desktop', api)
