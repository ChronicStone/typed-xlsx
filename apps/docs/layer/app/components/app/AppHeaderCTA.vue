<script setup lang="ts">
const route = useRoute();

const isPlaygroundPage = computed(() => route.path.startsWith("/playground"));
const isChangelogPage = computed(() => route.path.startsWith("/changelog"));
</script>

<template>
  <UButton
    to="/changelog"
    color="neutral"
    :variant="isChangelogPage ? 'soft' : 'ghost'"
    size="sm"
    class="hidden md:inline-flex"
  >
    Changelog
  </UButton>
  <UButton
    to="/playground"
    trailing-icon="i-lucide-arrow-right"
    color="primary"
    :variant="isPlaygroundPage ? 'soft' : 'solid'"
    size="sm"
    class="hidden md:inline-flex"
  >
    Playground
  </UButton>
</template>
