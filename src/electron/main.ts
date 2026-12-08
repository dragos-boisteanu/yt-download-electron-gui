import {
  app,
  BrowserWindow,
  shell,
  dialog,
  ipcMain,
  IpcMainEvent,
  Notification,
  Menu,
  IpcMainInvokeEvent,
} from 'electron'
import electronUpdater, { type AppUpdater, UpdateInfo } from 'electron-updater'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { VideoInfo } from '@/types/VideoInfo'
import fs from 'node:fs'
import fsPromises from 'fs/promises'
import { NotificationPayload } from '@/types/NotificationPayload'
import { DownloadItem } from '@/types/DownloadItem'
import sanitizeVideoTitle from '../helpers/sanitizeVideoTitle.js'
import { WatchEventType } from 'fs'
import { WatchFilePayload } from '@/types/WatchFilePayload'
import crypto from 'node:crypto'
import { ProgressInfo } from 'electron-builder'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const YT_DLP_PATH_KEY = 'ytDlpPath'
const DOWNLOADS_PATH_KEY = 'downloadsPath'
const DEFAULT_CONFIG: Record<string, string> = {
  theme: 'system',
  ytDlpPath: '',
  downloadsPath: '',
}
const EXTENSION = 'mp4'

const dataPath = app.getPath('userData')
const configFilePath = path.join(dataPath, 'config.json')
const isDev = process.env.npm_lifecycle_event === 'desktop:dev'

async function writeConfigData(key: string, value: string | boolean) {
  const content = await parseConfigData()
  content[key] = value
  const tempFilePath = `${configFilePath}.tmp`
  const jsonString = JSON.stringify(content, null, 2)

  // Write to temp file first, then atomically replace actual file
  await fsPromises.writeFile(tempFilePath, jsonString, 'utf8')
  await fsPromises.rename(tempFilePath, configFilePath)
}

async function readConfigData(key: string): Promise<string | boolean | undefined> {
  const content = await parseConfigData()
  return content[key]
}

async function parseConfigData(): Promise<Record<string, string | boolean>> {
  if (!fs.existsSync(configFilePath)) {
    const dirPath = path.dirname(configFilePath)
    await fsPromises.mkdir(dirPath, { recursive: true })
    await fsPromises.writeFile(configFilePath, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8')
    return { ...DEFAULT_CONFIG }
  }

  try {
    const dataFromFile = await fsPromises.readFile(configFilePath, 'utf8')
    return JSON.parse(dataFromFile)
  } catch (error) {
    console.error('Failed to parse config file, using defaults:', error)
    return { ...DEFAULT_CONFIG }
  }
}

let ytDlpPath: string = ''
try {
  const path = await readConfigData(YT_DLP_PATH_KEY)
  if (typeof path === 'string') {
    ytDlpPath = path
  }
} catch (error) {
  console.error(error)
}

let downloadsFolder = ''
try {
  const path = await readConfigData(DOWNLOADS_PATH_KEY)
  if (typeof path === 'string' && path) {
    downloadsFolder = path
  } else {
    downloadsFolder = app.getPath('downloads')
  }
} catch (error) {
  console.error(error)
  downloadsFolder = app.getPath('downloads')
}

const initContextMenu = (mainWindow: BrowserWindow): Menu => {
  const menu = Menu.buildFromTemplate([
    { role: 'copy' },
    { role: 'cut' },
    { role: 'paste' },
    { role: 'selectAll' },
  ])

  mainWindow.webContents.on('context-menu', (_event, params) => {
    // only show the context menu if the element is editable
    if (params.isEditable) {
      menu.popup()
    }
  })

  return menu
}

let mainWindow: BrowserWindow | null = null
const createMainWindow = () => {
  return new Promise((resolve, reject) => {
    try {
      mainWindow = new BrowserWindow({
        width: 1280,
        height: 720,
        minWidth: 480,
        minHeight: 680,
        frame: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          nodeIntegration: false,
          contextIsolation: true,
        },
      })

      initContextMenu(mainWindow)

      if (isDev) {
        mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
      } else {
        mainWindow.loadFile(path.join(__dirname, '../index.html'))
      }

      // mainWindow.webContents.openDevTools()

      mainWindow.on('maximize', () => {
        if (!mainWindow) {
          return
        }

        mainWindow.webContents.send('app', {
          type: 'maximize',
        })
      })

      mainWindow.on('unmaximize', () => {
        if (!mainWindow) {
          return
        }

        mainWindow.webContents.send('app', {
          type: 'unmaximize',
        })
      })

      mainWindow.on('ready-to-show', () => {
        resolve(true)
      })
    } catch (error) {
      reject(error)
    }
  })
}

app.name = 'YT Download GUI'

if (process.platform === 'win32') {
  // In dev use a different AppUserModelId: if dev and the installed app share one, Windows
  // routes toast clicks to whichever exe registered it last (node_modules electron.exe).
  app.setAppUserModelId(
    app.isPackaged ? 'com.dragos.ytdownloadgui' : 'com.dragos.ytdownloadgui.dev',
  )
}

export function getAutoUpdater(): AppUpdater {
  // Using destructuring to access autoUpdater due to the CommonJS module of 'electron-updater'.
  // It is a workaround for ESM compatibility issues, see https://github.com/electron-userland/electron-builder/issues/7976.
  const { autoUpdater } = electronUpdater
  return autoUpdater
}
let autoUpdater: null | AppUpdater = null

function loadAutoUpdater() {
  autoUpdater = getAutoUpdater()

  autoUpdater.autoDownload = true

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    console.log('updateAvailable', info)
  })

  autoUpdater.on('update-not-available', (info: UpdateInfo) => {
    console.log('updateNotAvailable', info)
  })

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    console.log('updateDownloaded', info)
  })

  autoUpdater.on('download-progress', (progress: ProgressInfo) => {
    console.log('downloadProgress', progress)
  })

  autoUpdater.on('checking-for-update', () => {
    console.log('checkingForUpdate')
  })

  autoUpdater.on('error', (error: Error) => {
    console.error('autoUpdater error:', error)
  })
  autoUpdater
    .checkForUpdates()
    .catch((error) => console.error('autoUpdate - checkForUpdateAndNotify', error))
}

const gotTheLock = app.requestSingleInstanceLock()
if (gotTheLock) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }

      mainWindow.setSkipTaskbar(false)
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    try {
      await createMainWindow()
      loadAutoUpdater()
      setInterval(
        () =>
          autoUpdater
            .checkForUpdates()
            .catch((error) => console.error('autoUpdate - checkForUpdateAndNotify', error)),
        7_200_000,
      )
    } catch (error) {
      console.error(error)
      app.quit()
    }
  })
} else {
  app.quit()
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

ipcMain.handle('getVideoInfo', async (event, url): Promise<VideoInfo> => {
  return new Promise((resolve, reject) => {
    if (!ytDlpPath) {
      //TODO: better handling case when ytDlpPath is not set
      reject(new Error('No path specified for yt-dlp'))
      return
    }

    const ytDlp = spawn(ytDlpPath, ['--dump-json', '--no-playlist', url])

    let rawData = ''
    let errorData = ''

    ytDlp.stdout.on('data', (data) => {
      rawData += data.toString()
    })
    ytDlp.stderr.on('data', (data) => {
      errorData += data.toString()
    })

    ytDlp.on('close', (code) => {
      if (code === 0) {
        try {
          const metadata = JSON.parse(rawData)

          // Sanitize the title right here in JavaScript to replace colons with dashes
          if (metadata.title) {
            metadata.title = sanitizeVideoTitle(metadata.title)
          }

          resolve(metadata)
        } catch (e) {
          reject(new Error('Failed to parse metadata JSON'))
        }
      } else {
        reject(new Error(errorData || `Process exited with code ${code}`))
      }
    })
  })
})

ipcMain.handle('setDownloadsPath', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Select downloads location',
    properties: ['openDirectory'],
  })

  if (canceled || filePaths.length === 0) {
    return null
  }

  downloadsFolder = filePaths[0]
  writeConfigData(DOWNLOADS_PATH_KEY, downloadsFolder).catch((error) =>
    console.error('saveDownloadsPathToConfig', error),
  )

  return downloadsFolder
})

ipcMain.handle('setYtDlpPath', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Select yt-dl executable',
    properties: ['openFile'],
    filters: [{ name: 'exe', extensions: ['exe'] }],
  })

  // 1. User canceled or closed the dialog
  if (canceled || filePaths.length === 0) {
    return null
  }

  const selectedPath = filePaths[0]
  const fileName = path.basename(selectedPath).toLowerCase()

  // 2. Strict validation: Only return path if the selected file is yt-dlp.exe
  if (fileName === 'yt-dlp.exe' || fileName === 'yt-dlp_x86.exe') {
    writeConfigData(YT_DLP_PATH_KEY, selectedPath).catch((error) =>
      console.error('saveYtDlPathToConfig', error),
    )
    ytDlpPath = selectedPath
    return selectedPath
  }

  return null
})

ipcMain.handle('getYtDlpPath', () => ytDlpPath)
ipcMain.handle('getDownloadsPath', () => downloadsFolder)

const getDownloadedFilePath = (title: string) => {
  return path.join(downloadsFolder, `${title}.${EXTENSION}`)
}

const notifications = new Map<string, Notification>()
function getNotificationId(fileName: string, length = 16) {
  return crypto.createHash('sha256').update(fileName).digest('hex').slice(0, length)
}

ipcMain.on('showNotification', (_event: IpcMainEvent, payload: NotificationPayload): void => {
  const id = getNotificationId(payload.fileName)
  const existingNotification = notifications.get(id)
  if (existingNotification) {
    existingNotification.close()
    notifications.delete(id)
  }

  const notification = new Notification({
    title: payload.title,
    body: payload.body,
    id,
  })

  notification.on('click', () => {
    notifications.delete(id)

    if (payload.openApp) {
      if (mainWindow) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore()
        }
        mainWindow.focus()
      }
      return
    }

    if (payload.openFolder) {
      shell.showItemInFolder(getDownloadedFilePath(payload.fileName))
    }
  })

  notifications.set(id, notification)
  notification.show()
})

ipcMain.handle('checkFile', (_event: IpcMainInvokeEvent, title: string) => {
  return fs.existsSync(getDownloadedFilePath(title))
})

const getFileWatchAbortControllersKey = (payload: WatchFilePayload) =>
  `${payload.id}-${payload.title}`
const fileWatchAbortControllers = new Map<string, AbortController>()
ipcMain.on('watchFile', (_event: IpcMainEvent, payload: WatchFilePayload) => {
  const key = getFileWatchAbortControllersKey(payload)

  if (fileWatchAbortControllers.has(key)) {
    fileWatchAbortControllers.get(key).abort()
    fileWatchAbortControllers.delete(key)
  }

  const abortController = new AbortController()
  const filePath = getDownloadedFilePath(payload.title)

  fs.watch(
    filePath,
    {
      signal: abortController.signal,
    },
    (eventType: WatchEventType) => {
      if (eventType === 'rename' && fs.existsSync(filePath)) {
        return
      }

      if (!mainWindow) {
        return
      }

      mainWindow.webContents.send('app', {
        type: 'fileRemoved',
        payload: {
          id: payload.id,
        },
      })

      abortController.abort()
      fileWatchAbortControllers.delete(key)
    },
  )

  fileWatchAbortControllers.set(key, abortController)
})

ipcMain.on('unWatchFile', (_event: IpcMainEvent, payload: WatchFilePayload) => {
  const key = getFileWatchAbortControllersKey(payload)

  const abortController = fileWatchAbortControllers.get(key)
  if (!abortController) {
    return
  }

  abortController.abort()
  fileWatchAbortControllers.delete(key)
})

ipcMain.on('openInFolder', (_event: IpcMainEvent, title: string) => {
  shell.showItemInFolder(getDownloadedFilePath(title))
})

ipcMain.on('openInBrowser', (_event: IpcMainEvent, url: string) => {
  shell.openExternal(url).catch((error) => {
    console.error('openExternal', error)
  })
})

ipcMain.on('downloadVideo', (event, payload: DownloadItem) => {
  if (!ytDlpPath) {
    //TODO: better handling case when ytDlpPath is not set
    event.sender.send('downloadProgress', {
      status: 'error',
      message: `Download failed. The yt-dlp.exe path is not set`,
      percentage: 0,
      item: payload,
    })

    return
  }

  let currentPhase = 'video' // 'video' | 'audio' | 'merging'
  let lastReportedRawPercentage = 0
  let lastReportedFloor = -1

  const formatSelection = `${payload.videoId}+${payload.audioId}` // e.g., "313+251"
  const outputTemplate = path.join(downloadsFolder, `${payload.fileName}.${EXTENSION}`)

  const args = [
    '-f',
    formatSelection,
    '--merge-output-format',
    EXTENSION,
    '-o',
    outputTemplate,
    '--newline', // Forces output on new lines for easier parsing
    '--windows-filenames',
    payload.url,
  ]

  const process = spawn(ytDlpPath, args)

  process.stdout.on('data', (data) => {
    const output = data.toString()

    // Detect Merging Phase (FFmpeg phase)
    if (output.includes('[Merger]')) {
      if (currentPhase !== 'merging') {
        currentPhase = 'merging'
        event.sender.send('downloadProgress', {
          status: 'processing',
          message: 'Combining video and audio... please wait.',
          percentage: 99,
          size: 'N/A',
          speed: 'N/A',
          eta: 'N/A',
        })
      }
      return
    }

    // Parse download progress lines
    const progressRegex =
      /\[download\]\s+([\d\.]+)%\s+of\s+([^\s]+)\s+at\s+([^\s]+)\s+ETA\s+([^\s]+)/
    const match = output.match(progressRegex)

    if (match) {
      const rawPercentage = parseFloat(match[1])
      const size = match[2]
      const speed = match[3]
      const eta = match[4]

      // Detect transition from Video (1st download) to Audio (2nd download)
      if (currentPhase === 'video' && lastReportedRawPercentage >= 90 && rawPercentage < 10) {
        currentPhase = 'audio'
      }
      lastReportedRawPercentage = rawPercentage

      // Map raw progress to a unified 0-98% scale
      let unifiedPercentage = 0
      let statusMessage = ''

      if (currentPhase === 'video') {
        unifiedPercentage = rawPercentage * 0.9 // Maps 0-100% -> 0-90%
        statusMessage = 'Downloading video (1/2)...'
      } else if (currentPhase === 'audio') {
        unifiedPercentage = 90 + rawPercentage * 0.08 // Maps 0-100% -> 90-98%
        statusMessage = 'Downloading audio (2/2)...'
      }

      const currentFloor = Math.floor(unifiedPercentage)

      // Throttle: Send IPC update only when whole number changes
      if (currentFloor !== lastReportedFloor) {
        lastReportedFloor = currentFloor

        event.sender.send('downloadProgress', {
          status: 'downloading',
          message: statusMessage,
          percentage: parseFloat(unifiedPercentage.toFixed(1)),
          size: size,
          speed: speed,
          eta: eta,
        })
      }
    }
  })

  process.on('close', (code) => {
    if (code === 0) {
      event.sender.send('downloadProgress', {
        status: 'completed',
        message: 'Download complete!',
        percentage: 100,
        size: 'N/A',
        speed: '0B/s',
        eta: '00:00',
        item: payload,
      })
    } else {
      event.sender.send('downloadProgress', {
        status: 'error',
        message: `Download failed with exit code ${code}`,
        percentage: 0,
        title: payload.fileName,
        uniqueId: payload.uniqueId,
        item: payload,
      })
    }
  })
})

ipcMain.on('closeApp', () => {
  app.quit()
})

ipcMain.on('minimize', () => {
  if (!mainWindow) {
    return
  }

  if (!mainWindow.minimizable) {
    return
  }

  mainWindow.minimize()
})

ipcMain.on('toggleFullScreen', (event: IpcMainEvent, currentState: boolean) => {
  if (!mainWindow) {
    return
  }

  if (currentState) {
    mainWindow.unmaximize()
  } else {
    mainWindow.maximize()
  }
})
