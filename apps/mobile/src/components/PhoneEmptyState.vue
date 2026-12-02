<script setup lang="ts">
import PhoneButton from './PhoneButton.vue';
import AppIcon from './AppIcon.vue';

// A screen or list with nothing to show: one line of text and, when something can be added here, the one button that
// adds it.
defineProps<{ text: string; buttonLabel?: string; buttonIcon?: string; disabled?: boolean }>();
const emit = defineEmits<{ action: [] }>();
</script>

<template>
  <div class="mob-empty">
    <p class="mob-empty-text m-body">{{ text }}</p>
    <PhoneButton
      v-if="buttonLabel"
      variant="action"
      size="lg"
      :disabled="disabled"
      @click="emit('action')"
    >
      <AppIcon v-if="buttonIcon" :svg="buttonIcon" />{{ buttonLabel }}
    </PhoneButton>
  </div>
</template>
