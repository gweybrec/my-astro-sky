<template>
  <!-- A UTC date and time of an identify window (boards "Bureau, identifier des supernovae, choisir la date" and
       "Bureau, identifier un astéroïde, dates"): a field showing it, which opens the app's calendar (the photo sheet's).
       The calendar is lifted out of the window's scrolling body, which would clip it, and follows the field. -->
  <div ref="wrap" class="relative flex min-w-0">
    <button
      ref="btn"
      v-piece="{ kind: 'field', key: fieldKey }"
      type="button"
      class="dialog-input inline-flex items-center gap-3 cursor-pointer text-left"
      :title="t('gallery.sheet.chooseDate')"
      :aria-label="`${t('gallery.sheet.chooseDate')} : ${text ?? t('gallery.sheet.dateNotSet')}`"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="flex-1" :class="{ 'text-dim': !text }">{{
        text ?? t('gallery.sheet.dateNotSet')
      }}</span>
      <span
        class="inline-flex w-[14px] h-[14px] text-dim [&>svg]:w-full [&>svg]:h-full"
        aria-hidden="true"
        v-html="calendarSvg"
      ></span>
    </button>
    <Teleport v-if="open" to="body">
      <div
        class="fixed w-0 h-0 z-over-identify"
        :style="{ left: `${at.left}px`, top: `${at.top}px` }"
      >
        <DateTimePicker
          :value="pickerValue"
          :anchor="wrap"
          align="left"
          @confirm="onConfirm"
          @cancel="close"
        />
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { t, getLang } from '../../i18n';
import { isoToUtcParts, utcPartsToIso } from '@myastrosky/core/asteroid-identify';
import { observationDateText } from '../../metadata-sheet-utils';
import DateTimePicker from './DateTimePicker.vue';
import { vPiece } from '../../piece';
import calendarSvg from '../../icons/calendar.svg?raw';

/** The date as an ISO string, read and written as UTC; '' while there is none. */
const iso = defineModel<string>({ required: true });
/** The key of the field's label, for its invisible mark. */
defineProps<{ fieldKey?: string }>();

const text = computed(() => observationDateText(iso.value, getLang(), 'UTC'));
const pickerValue = computed(() => {
  const { date, time } = isoToUtcParts(iso.value);
  return date ? `${date}T${time}` : '';
});

const wrap = ref<HTMLElement | null>(null);
const btn = ref<HTMLButtonElement>();
const open = ref(false);
const at = ref({ left: 0, top: 0 });

function place() {
  const r = btn.value?.getBoundingClientRect();
  if (r) at.value = { left: r.left, top: r.bottom };
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  e.stopPropagation();
  close();
  btn.value?.focus();
}
function listen(on: boolean) {
  if (on) {
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    document.addEventListener('keydown', onKey, true);
  } else {
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', place);
    document.removeEventListener('keydown', onKey, true);
  }
}
function toggle() {
  if (open.value) return close();
  place();
  open.value = true;
  listen(true);
}
function close() {
  if (!open.value) return;
  open.value = false;
  listen(false);
}
function onConfirm(value: string) {
  const [date, time] = value.split('T');
  iso.value = utcPartsToIso(date, time);
  close();
}
onBeforeUnmount(close);
</script>
