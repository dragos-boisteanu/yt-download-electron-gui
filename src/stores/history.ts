import { defineStore } from 'pinia'
import { ref } from 'vue'
import { get, update } from 'idb-keyval'
import { DownloadItem } from '@/types/DownloadItem'

export const useHistoryStore = defineStore('historyStore', () => {
  const history = ref<DownloadItem[]>([])

  const add = async (item: DownloadItem) => {
    try {
      await update('downloadsHistory', (value: DownloadItem[]) => {
        if (value) {
          const entryIndex = value.findIndex(
            (entry: DownloadItem) => entry.uniqueId === item.uniqueId,
          )

          if (entryIndex === -1) {
            value.unshift(item)
          } else {
            value.splice(entryIndex, 1, item)
          }
        } else {
          const history: DownloadItem[] = []
          history.push(item)

          value = history
        }

        return value
      })

      const entryIndex = history.value.findIndex(
        (entry: DownloadItem) => entry.uniqueId === item.uniqueId,
      )

      if (entryIndex === -1) {
        history.value.unshift(item)
      } else {
        history.value.splice(entryIndex, 1, item)
      }
    } catch (error) {
      throw error
    }
  }

  const remove = async (uniqueId: string) => {
    try {
      await update('downloadsHistory', (value: DownloadItem[]) => {
        if (!value) {
          return
        }

        const historyEntryIndex = value.findIndex(
          (item: DownloadItem) => item.uniqueId === uniqueId,
        )

        if (historyEntryIndex === -1) {
          return value
        }

        return value.toSpliced(historyEntryIndex, 1)
      })

      const historyEntryIndex = history.value.findIndex(
        (item: DownloadItem) => item.uniqueId === uniqueId,
      )

      if (historyEntryIndex === -1) {
        return
      }

      history.value.splice(historyEntryIndex, 1)
    } catch (error) {
      throw error
    }
  }

  const updateHistoryEntry = async (uniqueId: string, updatePayload: Partial<DownloadItem>) => {
    try {
      await update('downloadsHistory', (value: DownloadItem[]) => {
        const entryIndex = value.findIndex((item: DownloadItem): any => item.uniqueId === uniqueId)
        if (entryIndex === -1) {
          return value
        }

        return value.map((value: DownloadItem, index: number) =>
          index === entryIndex ? { ...value, ...updatePayload } : value,
        )
      })

      const historyItemIndex = history.value.findIndex(
        (entry: DownloadItem) => entry.uniqueId === uniqueId,
      )
      if (historyItemIndex === -1) {
        return
      }

      history.value = history.value.map((item: DownloadItem, index: number) =>
        index === historyItemIndex ? { ...item, ...updatePayload } : item,
      )
    } catch (error) {
      throw error
    }
  }

  const getHistory = async () => {
    try {
      const downloads = await get('downloadsHistory')

      if (downloads) {
        history.value = downloads
      }
    } catch (error) {
      console.error('getHistory', error)
    }
  }

  getHistory()

  return {
    history,
    add,
    updateHistoryEntry,
    remove,
  }
})
