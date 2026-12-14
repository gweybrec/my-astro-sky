<template>
  <Teleport to="body">
    <div ref="backdrop" class="modal-backdrop">
      <div
        v-piece="'dialog'"
        class="modal"
        :class="[sizeClass, modalClass]"
        :data-key="$attrs['data-key'] as string"
      >
        <div class="modal-header">
          <slot name="title">
            <h2>{{ title }}</h2>
          </slot>
          <button v-piece="'close-button'" class="modal-close" @click="close">✕</button>
        </div>
        <div class="modal-body" :class="bodyClass">
          <slot />
        </div>
        <div v-if="$slots.footer" class="modal-footer">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, computed, ref } from 'vue';
import { isTopmostOverlay } from '../../popup-utils';
import { vPiece } from '../../piece';

const props = withDefaults(
  defineProps<{
    title?: string;
    size?: 'default' | 'wide' | 'flex' | 'sheet';
    bodyClass?: string;
    modalClass?: string;
  }>(),
  {
    title: '',
    size: 'default',
    bodyClass: undefined,
    modalClass: undefined,
  },
);

const emit = defineEmits<{ close: [] }>();

const sizeClass = computed(() => ({
  'settings-modal': props.size === 'wide',
  'modal-flex': props.size === 'flex',
  'modal-sheet': props.size === 'sheet',
}));

function close() {
  emit('close');
}

const backdrop = ref<HTMLElement | null>(null);

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && (!backdrop.value || isTopmostOverlay(backdrop.value))) close();
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>
