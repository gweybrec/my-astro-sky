<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { IonList } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import { reportError } from '@myastrosky/core/platform/error-hook';
import { searchUnified, type UnifiedSearchResult } from '@myastrosky/core/search';
import { catalogsReady } from '../../catalogs';
import {
  emptySolveHint,
  prefillSolveHint,
  typeTarget,
  type SolveHintSources,
} from '@myastrosky/core/solve-hint';
import { solveHints } from '../../pending-solve';
import AppIcon from '../../components/AppIcon.vue';
import PhoneField from '../../components/PhoneField.vue';
import PhoneRow from '../../components/PhoneRow.vue';
import targetIcon from '@icons/target.svg?raw';

// What the solves of a photo to add are told, as on the desktop: the target object (picked from the results of what is
// typed), the focal length and the pixel size, filled in from what is known of the photo (`known`). It is kept for the
// photo in `solveHints`; the target icon marks it here and after the title of each solve that uses it.
const props = defineProps<{ photoId: string; known: SolveHintSources; disabled?: boolean }>();

if (!solveHints.has(props.photoId)) solveHints.set(props.photoId, emptySolveHint());
const hint = solveHints.get(props.photoId)!;

const prefill = () => prefillSolveHint(hint, props.known);
watch(() => props.known, prefill, { immediate: true });
// The object is read from the catalogues.
onMounted(() => {
  catalogsReady()
    .then(prefill)
    .catch(() => undefined);
});

const results = ref<UnifiedSearchResult[]>([]);
let debounce: ReturnType<typeof setTimeout> | undefined;
const SEARCH_DELAY_MS = 250;
const MAX_RESULTS = 6;

/** The target field was typed in (not filled in by the app, nor by picking a result): its text is searched. */
function typed(value: string) {
  if (value === hint.targetText) return;
  typeTarget(hint, value);
  clearTimeout(debounce);
  const text = value.trim();
  if (!text) {
    results.value = [];
    return;
  }
  debounce = setTimeout(async () => {
    try {
      await catalogsReady();
      const found = await searchUnified(text, MAX_RESULTS);
      if (hint.targetText.trim() !== text) return;
      results.value = found;
      if (!hint.target) typeTarget(hint, hint.targetText);
    } catch (error) {
      reportError('SolveHint.search', error);
    }
  }, SEARCH_DELAY_MS);
}

function pick(result: UnifiedSearchResult) {
  hint.targetText = result.label;
  hint.target = { ra: result.ra, dec: result.dec };
  results.value = [];
}
</script>

<template>
  <div class="solve-hint" :class="{ 'solve-hint--off': disabled }" data-test="solve-hint">
    <span class="phone-hint-mark phone-hint-mark--lg" aria-hidden="true"
      ><AppIcon :svg="targetIcon"
    /></span>
    <div class="solve-hint-target">
      <PhoneField
        :model-value="hint.targetText"
        bare
        :label="t('batch.hintTarget')"
        :placeholder="t('mobile.gallery.hintTargetPlaceholder')"
        :disabled="disabled"
        @update:model-value="typed"
      />
    </div>
    <div class="solve-hint-focal">
      <PhoneField
        v-model="hint.focal"
        bare
        :label="t('mobile.gallery.hintFocalMm')"
        :placeholder="t('batch.hintFocalPlaceholder')"
        inputmode="decimal"
        :disabled="disabled"
      />
    </div>
    <div>
      <PhoneField
        v-model="hint.pixel"
        bare
        :label="t('mobile.gallery.hintPixelUm')"
        :placeholder="t('batch.hintPixelPlaceholder')"
        inputmode="decimal"
        :disabled="disabled"
      />
    </div>
  </div>
  <IonList v-if="results.length" class="mob-list" lines="none">
    <PhoneRow
      v-for="r in results"
      :key="r.label"
      :title="r.label"
      :subs="[`RA: ${r.ra.toFixed(2)}° Dec: ${r.dec.toFixed(2)}°`]"
      mono
      button
      @click="pick(r)"
    />
  </IonList>
</template>

<style scoped>
/* The card: the target icon and the object's field, the focal length and the pixel size under it; all on one line when
   the phone is held sideways. */
.solve-hint {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
  align-items: end;
  gap: var(--space-4);
  margin: 0 var(--mobile-gutter-end) var(--space-4) var(--mobile-gutter);
  padding: var(--space-4);
  border: 1px solid var(--accent-fill-lg);
  border-radius: var(--mobile-card-radius);
  background: var(--accent-fill-sm);
}
.solve-hint-target {
  grid-column: 2 / -1;
}
.solve-hint-focal {
  grid-column: 2;
}
@media (orientation: landscape) {
  .solve-hint {
    grid-template-columns: auto minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr);
  }
  .solve-hint-target,
  .solve-hint-focal {
    grid-column: auto;
  }
}
.solve-hint--off {
  opacity: 0.45;
}
</style>
