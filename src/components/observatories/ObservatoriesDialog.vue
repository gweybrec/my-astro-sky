<template>
  <BaseModal
    :title="t('observatory.title')"
    size="wide"
    body-class="modal-form-body"
    @close="emit('close')"
  >
    <input
      v-piece="'field'"
      v-model="query"
      type="search"
      class="dialog-input"
      :placeholder="t('observatory.search')"
      :aria-label="t('observatory.search')"
    />
    <div ref="listEl" class="flex flex-col gap-2 max-h-[55vh] overflow-y-auto">
      <p
        v-if="store.observatories.length === 0"
        v-piece="'empty'"
        class="text-small text-[var(--text-secondary)] m-0"
      >
        {{ t('observatory.empty') }}
      </p>
      <p
        v-else-if="shown.length === 0"
        v-piece="'empty'"
        class="text-small text-[var(--text-secondary)] m-0"
      >
        {{ t('observatory.noMatch') }}
      </p>
      <div
        v-for="o in shown"
        :key="o.id"
        v-piece="{ kind: 'observatory-row', record: o.id }"
        class="observatory-row flex items-center gap-3 px-4 py-2 rounded-md border border-solid border-[var(--border-input)]"
      >
        <span
          v-if="store.observatories.length > 1"
          class="zorder-grip"
          @mousedown.prevent="startDrag($event, o.id)"
          >⠿</span
        >
        <div class="flex flex-col gap-1 min-w-0 flex-1">
          <span class="text-primary truncate">{{ o.name }}</span>
          <span class="text-small text-[var(--text-dim)] truncate">{{ summary(o) }}</span>
        </div>
        <button
          v-piece="'button'"
          type="button"
          class="btn-action whitespace-nowrap inline-flex items-center gap-2"
          @click="openGotoInit(o.id)"
        >
          <span class="inline-flex w-4 h-4" aria-hidden="true" v-html="telescopeSvg"></span>
          {{ t('observatory.goto') }}
        </button>
        <button
          v-piece="'icon-button'"
          type="button"
          class="btn-icon"
          :title="t('observatory.edit')"
          :aria-label="`${t('observatory.edit')} ${o.name}`"
          @click="openObservatoryEditor(o.id)"
          v-html="penSvg"
        ></button>
      </div>
    </div>
    <template #footer>
      <button
        v-piece="'button'"
        type="button"
        class="targets-loc-btn mr-auto inline-flex items-center gap-2"
        @click="openObservatoryEditor(null)"
      >
        <span class="inline-flex w-4 h-4" aria-hidden="true" v-html="plusSvg"></span>
        {{ t('observatory.add') }}
      </button>
      <button v-piece="'button'" type="button" class="btn-cancel" @click="emit('close')">
        {{ t('modal.close') }}
      </button>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
/**
 * Every observatory, searchable by name and put in the user's order by dragging (the order of every list of
 * observatories): each opens its goto info or its editor; "+" adds one.
 */
import { computed, onMounted, ref } from 'vue';
import BaseModal from '../base/BaseModal.vue';
import { useI18n } from '../../composables/useI18n';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { formatDmsHemisphere } from '@myastrosky/core/goto-init';
import { foldText, foldedWords, includesEveryWord } from '@myastrosky/core/text-fold';
import { mergeFilteredOrder } from '@myastrosky/core/photo-draw-order';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { useListDrag } from '../../composables/useListDrag';
import { showErrorToast } from '../../toast';
import { openGotoInit, openObservatoryEditor } from '../../observatory-ui';
import { vPiece } from '../../piece';
import penSvg from '../../icons/pen.svg?raw';
import plusSvg from '../../icons/plus.svg?raw';
import telescopeSvg from '../../icons/telescope.svg?raw';

const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const store = useObservatoriesStore();
const query = ref('');
const listEl = ref<HTMLElement | null>(null);

onMounted(() => {
  void store.ensureLoaded();
});

const shown = computed(() => {
  const words = foldedWords(query.value);
  if (words.length === 0) return store.observatories;
  return store.observatories.filter((o) => includesEveryWord(foldText(o.name), words));
});

const shownIds = () => shown.value.map((o) => o.id);
const { startDrag } = useListDrag({
  list: listEl,
  item: '.observatory-row',
  dragging: 'observatory-row-dragging',
  ids: shownIds,
  onReorder: (ids) => {
    // During a search, the observatories not shown keep their places.
    const all = store.observatories.map((o) => o.id);
    store.reorder(mergeFilteredOrder(all, ids, new Set(ids))).catch((err: unknown) => {
      showErrorToast(err, 'errors.saveObservatory', { category: 'observatory_order_save_failed' });
    });
  },
});

function summary(o: ObservatoryData): string {
  const parts = [formatDmsHemisphere(o.lat, 'N', 'S'), formatDmsHemisphere(o.lon, 'E', 'W')];
  if (o.elevationM !== null) parts.push(`${o.elevationM} m`);
  return parts.join(' · ');
}
</script>
