<script setup lang="ts">
import type { ContentNavigationItem } from "@nuxt/content";

const navigation = inject<Ref<ContentNavigationItem[]>>("navigation");
</script>

<template>
  <div class="mb-4 flex flex-col gap-1 border-b border-default pb-4 md:hidden">
    <ULink to="/changelog" class="flex items-center gap-2 py-1 text-sm" active-class="text-primary">
      <UIcon name="i-lucide-history" class="size-4" /> Changelog
    </ULink>
    <ULink
      to="/playground"
      class="flex items-center gap-2 py-1 text-sm"
      active-class="text-primary"
    >
      <UIcon name="i-lucide-play" class="size-4" /> Playground
    </ULink>
  </div>
  <UContentNavigation highlight variant="link" :navigation="navigation" />
</template>
