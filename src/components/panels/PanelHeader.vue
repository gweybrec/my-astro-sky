<template>
  <div class="panel-header">
    <button
      v-piece="'icon-button'"
      class="btn-icon btn--compact"
      :title="t('stats.title')"
      @click="openStats"
    >
      🏆
    </button>
    <div class="flex gap-2">
      <button
        v-piece="'icon-button'"
        class="btn-icon btn--compact"
        :title="t('shortcuts.title')"
        @click="openShortcuts"
      >
        ⌨
      </button>
      <button
        v-piece="'icon-button'"
        class="btn-icon btn--compact"
        :title="t('settings.modalTitle')"
        @click="openSettings"
      >
        ⚙
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from '../../composables/useI18n';
import { openVueModal } from '../../modal-host';
import { vPiece } from '../../piece';

const { t } = useI18n();

function openSettings() {
  openVueModal('settings');
}

function openShortcuts() {
  openVueModal('shortcuts');
}

function openStats() {
  openVueModal('stats');
}
</script>
