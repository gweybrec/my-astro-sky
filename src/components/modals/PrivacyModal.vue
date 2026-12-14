<template>
  <BaseModal
    :title="t('settings.privacyTitle')"
    size="wide"
    body-class="modal-form-body--loose"
    @close="$emit('close')"
  >
    <p v-piece="'helper'" class="text-para">{{ t('settings.privacyLocal') }}</p>
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyAstrometryTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyAstrometry') }}</p>
    </div>
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyHorizonTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyHorizon') }}</p>
    </div>
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyIdentifyTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyIdentify') }}</p>
    </div>
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyClockTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyClock') }}</p>
    </div>
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacySharedTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyShared') }}</p>
    </div>
    <!-- The update check runs at start-up of the desktop app only; the phone app does not have it. -->
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyUpdateTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyUpdate') }}</p>
    </div>
    <div class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyErrorLogTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyErrorLog') }}</p>
      <!-- Crash dumps exist in the desktop app only (Electron's crash reporter). -->
      <p v-if="isElectron" v-piece="'helper'" class="text-para !mt-1.5">
        {{ t('settings.privacyCrashDumps') }}
      </p>
    </div>
    <div v-if="isElectron" class="privacy-warning-block">
      <div v-piece="'section-header'" class="privacy-warning-title">
        {{ t('settings.privacyGeolocTitle') }}
      </div>
      <p v-piece="'helper'" class="text-para">{{ t('settings.privacyGeoloc') }}</p>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import BaseModal from '../base/BaseModal.vue';
import { useI18n } from '../../composables/useI18n';
import { vPiece } from '../../piece';

defineEmits<{ close: [] }>();

const { t } = useI18n();
const isElectron = !!(window as any).electronAPI;
</script>
