<script setup lang="ts">
/** Plain text with `backtick` spans rendered as inline code, for titles and summaries in props. */
import { computed } from "vue";
import { splitInlineCode } from "../../utils/changelog";

const props = defineProps<{ text?: string }>();
const parts = computed(() => splitInlineCode(props.text ?? ""));
</script>

<template>
  <template v-for="(part, i) in parts" :key="i">
    <code v-if="part.code" class="cl-code-inline">{{ part.text }}</code>
    <template v-else>{{ part.text }}</template>
  </template>
</template>
