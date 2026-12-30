import { existsSync } from 'fs'
import { join } from 'path'

/**
 * Auto-detects the installed Google Chrome binary path across Windows, macOS, and Linux.
 * Prefers real Google Chrome for stable profile persistence and H.264/MP4 codec support.
 */
export function findGoogleChromePath(customPath?: string): string | null {
  if (customPath && customPath.trim() && existsSync(customPath.trim())) {
    return customPath.trim()
  }

  const candidates: string[] = []
  const platform = process.platform

  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || ''
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files'
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)'
    candidates.push(
      join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    )
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    )
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium'
    )
  }

  for (const path of candidates) {
    if (path && existsSync(path)) {
      return path
    }
  }
  return null
}
