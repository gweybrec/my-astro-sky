<script setup lang="ts">
import { useAttrs } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import PhoneIconButton from './PhoneIconButton.vue';
import AppIcon from './AppIcon.vue';
import infoIcon from '../icons/info.svg?raw';
import { showInfo } from '../composables/useConfirm';

// The "i" button: long explanatory texts sit behind it, in the small dialog of the board "Identification,
// explication ouverte".
// The dialog carries the marks of a piece (src/piece.ts): the title's key comes from the build (`data-key` beside
// `:title="t(…)"`), or from the row holding the button (`data-title-key`, its own key).
const props = defineProps<{ title: string; message: string }>();
const attrs = useAttrs();
const titleKey = (): string | undefined =>
  (attrs['data-title-key'] ?? attrs['data-key']) as string | undefined;
</script>

<template>
  <PhoneIconButton
    :label="t('mobile.info.label', { title: props.title })"
    @click="showInfo(props.title, props.message, titleKey())"
  >
    <AppIcon :svg="infoIcon" />
  </PhoneIconButton>
</template>
