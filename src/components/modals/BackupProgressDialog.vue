<template>
  <!-- While a backup is written or restored nothing else answers (boards "Bureau, réglages, sauvegarde en cours" and
       "Bureau, réglages, restauration en cours"): its progress, what a stop does when it keeps something, and the one
       button that stops it. -->
  <div class="dialog-overlay" data-test="export-progress">
    <div
      v-piece="'dialog'"
      class="dialog"
      :data-key="($attrs['data-key'] as string) ?? 'settings.exportBtn'"
      :class="{ '!max-w-[480px]': note }"
      role="alertdialog"
      aria-modal="true"
      :aria-label="title ?? t('settings.exportBtn')"
    >
      <h3>{{ title ?? t('settings.exportBtn') }}</h3>
      <p
        v-piece="'helper'"
        class="dialog-message"
        :data-key="($attrs['data-label-key'] as string) ?? 'settings.exportRunning'"
      >
        {{ label ?? t('settings.exportRunning') }}
        {{ t('settings.exportPercent', { pct: String(percent) }) }}
      </p>
      <div
        v-piece="'progress'"
        class="upload-progress"
        role="progressbar"
        :aria-label="label ?? t('settings.exportRunning')"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="percent"
      >
        <div class="upload-progress-fill" :style="{ width: `${percent}%` }"></div>
      </div>
      <p
        v-if="note"
        v-piece="{ kind: 'helper', key: 'settings.importStopNote' }"
        class="dialog-message !mt-6"
        data-test="progress-note"
      >
        {{ note }}
      </p>
      <div class="dialog-buttons">
        <button
          ref="stopBtn"
          v-piece="'button'"
          type="button"
          class="btn-danger col-span-2"
          :data-key="($attrs['data-stop-label-key'] as string) ?? 'settings.exportAbort'"
          @click="emit('abort')"
        >
          {{ stopLabel ?? t('settings.exportAbort') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n';
import { vPiece } from '../../piece';

// Without texts it is the backup's window; the restore gives its own.
defineProps<{
  /** 0-100. */
  percent: number;
  title?: string;
  /** What is running ("Restauration de la sauvegarde…"). */
  label?: string;
  /** What the stop does, above the button. */
  note?: string;
  stopLabel?: string;
}>();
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
