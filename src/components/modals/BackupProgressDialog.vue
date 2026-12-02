<template>
  <!-- While a backup is written nothing else answers (board "Bureau, réglages, sauvegarde en cours"): its progress,
       and the one button that stops it. -->
  <div class="dialog-overlay" data-test="export-progress">
    <div class="dialog" role="alertdialog" aria-modal="true" :aria-label="t('settings.exportBtn')">
      <h3>{{ t('settings.exportBtn') }}</h3>
      <p class="dialog-message">
        {{ t('settings.exportRunning') }}
        {{ t('settings.exportPercent', { pct: String(percent) }) }}
      </p>
      <div
        class="upload-progress"
        role="progressbar"
        :aria-label="t('settings.exportRunning')"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="percent"
      >
        <div class="upload-progress-fill" :style="{ width: `${percent}%` }"></div>
      </div>
      <div class="dialog-buttons">
        <button ref="stopBtn" type="button" class="btn-danger col-span-2" @click="emit('abort')">
          {{ t('settings.exportAbort') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n';

/** 0-100. */
defineProps<{ percent: number }>();
const emit = defineEmits<{ abort: [] }>();

const stopBtn = ref<HTMLButtonElement>();

// While it is open the keyboard reaches nothing but its button: no shortcut, no Escape, no other control.
function holdKeys(e: KeyboardEvent) {
  const onButton = e.target === stopBtn.value;
  if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  stopBtn.value?.focus();
}

onMounted(() => {
  window.addEventListener('keydown', holdKeys, true);
  stopBtn.value?.focus();
});
onBeforeUnmount(() => window.removeEventListener('keydown', holdKeys, true));
</script>
