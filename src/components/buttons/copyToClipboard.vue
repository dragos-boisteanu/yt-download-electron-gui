<script setup lang="ts">
import IconButton from '@/components/buttons/iconButton.vue'
import { ClipboardIcon } from '@heroicons/vue/24/outline'

const props = defineProps<{
  url: string
}>()

const copy = () => {
  navigator.clipboard.writeText(props.url)
}
</script>

<template>
  <icon-button @click="copy">
    <ClipboardIcon class="size-5" />
  </icon-button>
</template>

<style scoped></style>
