<script setup lang="ts">
import { XMarkIcon } from '@heroicons/vue/24/outline'
import { MagnifyingGlassIcon } from '@heroicons/vue/24/solid'
import { onUnmounted, ref } from 'vue'
import { useSearchStore } from '@/stores/searchStore'
import debounce from 'lodash-es/debounce'
import { vRipple } from '@/directives/vRipple'

const emits = defineEmits<{
  (e: 'searchLive'): void
}>()

const videoUrl = ref<string>('')

const searchStore = useSearchStore()
const requestVideoInfo = debounce(async () => {
  if (!videoUrl.value) {
    return
  }

  try {
    emits('searchLive')
    await searchStore.search(videoUrl.value)
  } catch (error) {
    console.error('loadVideoData', error)
  }
}, 250)

const searchInputRef = ref<HTMLInputElement>()
const handleInputClick = () => {
  if (!searchInputRef.value) {
    return
  }

  console.log('handleInputClick')
  searchInputRef.value.select()
}

const clearUrl = () => {
  videoUrl.value = ''
}

onUnmounted(() => {
  requestVideoInfo.cancel()
})
</script>

<template>
  <div class="flex w-full shrink-0 items-center gap-x-2 rounded-lg bg-zinc-100 p-2 inset-shadow-sm">
    <MagnifyingGlassIcon class="size-6 text-zinc-400" />
    <input
      v-model="videoUrl"
      type="text"
      ref="searchInputRef"
      class="size-full rounded-lg p-2 text-sm text-zinc-700 outline-0"
      placeholder="Paste YouTube video link"
      @click="handleInputClick"
      @click.right="handleInputClick"
      @input="requestVideoInfo"
    />

    <button
      v-if="videoUrl !== '' && !searchStore.isSearching"
      @click="clearUrl"
      v-ripple
      class="inset-shadow cursor-pointer rounded-full p-2 transition-colors ease-in-out hover:bg-zinc-100 active:bg-zinc-200"
      :disabled="searchStore.isSearching"
    >
      <XMarkIcon class="size-4" />
    </button>
  </div>
</template>

<style scoped></style>
