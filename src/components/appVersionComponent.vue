<script setup lang="ts">
const version = import.meta.env.VITE_APP_VERSION
</script>

<template>
  <div class="w-full text-end text-xs text-neutral-500">v{{ version }}</div>
</template>

<style scoped></style>
