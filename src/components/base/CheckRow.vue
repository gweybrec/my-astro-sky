<template>
  <label v-piece="'check-row'" class="dso-toggle-label" :class="{ 'opacity-40': disabled }">
    <input type="checkbox" :checked="modelValue" :disabled="disabled" @change="onChange" />
    {{ ' ' + label }}
  </label>
</template>

<script setup lang="ts">
import { vPiece } from '../../piece';
const props = withDefaults(
  defineProps<{
    label: string;
    modelValue: boolean;
    disabled?: boolean;
  }>(),
  {
    disabled: false,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

function onChange(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).checked);
}
</script>
