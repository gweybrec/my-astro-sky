<script setup lang="ts">
import { computed, ref } from 'vue';
import { t } from '@myastrosky/core/i18n/index';
import { altitudeAtDeg, transitTonight } from '@myastrosky/core/sky-geometry';
import {
  formatAlt,
  formatDifficulty,
  formatRating,
  formatSize,
} from '@myastrosky/core/format-utils';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { formatMultiplicity } from '@myastrosky/core/targets/multiplicity';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import type { SkySelection } from '../../composables/useSkySelection';
import PhoneMapSheet from '../../components/PhoneMapSheet.vue';
import PhoneBadge from '../../components/PhoneBadge.vue';
import AppIcon from '../../components/AppIcon.vue';
import PhoneButton from '../../components/PhoneButton.vue';
import PhoneIconButton from '../../components/PhoneIconButton.vue';
import PhoneRow from '../../components/PhoneRow.vue';
import PhoneSheet from '../../components/PhoneSheet.vue';
import PhoneFigures from '../../components/PhoneFigures.vue';
import PlanPickerSheet from '../targets/PlanPickerSheet.vue';
import addFrameIcon from '@icons/add-frame.svg?raw';
import addMosaicIcon from '@icons/add-mosaic.svg?raw';
import addToPlanIcon from '@icons/list-plus.svg?raw';
import editIcon from '@icons/pen.svg?raw';
import moreIcon from '../../icons/more-vertical.svg?raw';

// The board "Ciel, objet sélectionné": the object picked on the map or in the search, in a sheet over the bottom of the
// map. A deep-sky object has "Ajouter au plan" (the plan picker) first, then a frame; a mosaic and "Modifier" (its
// corrections' page, `edit`) are in the ⋮ menu. A star has the desktop's two, a frame and a mosaic (the desktop has no
// star editor). The facts are already in the sheet, so there is no details button. "Ajouter un cadre", "Ajouter une
// mosaïque" and "Modifier" are handed to the page. The sheet
// closes by dragging it down from its handle or header, with the handle, with a tap on an empty spot of the map and with the back button. The altitude is the object's now in the map's time
// (as the desktop shows it, in date mode with a location only), and so is the transit, when it is highest during that
// date's night at the location. A deep-sky object's size, photo interest and difficulty follow its magnitude, when the
// catalogue has them.
const props = defineProps<{ selection: Exclude<SkySelection, { kind: 'photo' }> }>();
const emit = defineEmits<{ close: []; addFrame: []; addMosaic: []; edit: [] }>();
const time = useSkyTimeStore();

const shown = computed(() => {
  const s = props.selection;
  if (s.kind === 'dso') {
    const d = s.dso;
    return {
      title: d.displayName || d.catalogs[0] || d.id,
      // Under a name the designation; without one the title is the designation.
      designation: d.displayName ? d.catalogs[0] || d.id : undefined,
      typeLabel: t(`dso.types.${d.type}`),
      constellation: d.constellation,
      ra: d.ra,
      dec: d.dec,
      magnitude: d.mag === null ? null : d.mag.toFixed(1),
      size: d.majAxis === null ? null : formatSize(d.majAxis, d.minAxis),
      rating: formatRating(d.rating ?? null),
      difficulty: formatDifficulty(d.difficulty ?? null),
    };
  }
  const star = s.star;
  const named = star.name || null;
  return {
    title:
      named ||
      (star.bayer && star.constellation ? `${star.bayer} ${star.constellation}` : null) ||
      (star.flam && star.constellation ? `${star.flam} ${star.constellation}` : null) ||
      `HIP ${star.hip}`,
    designation: named
      ? star.bayer && star.constellation
        ? `${star.bayer} ${star.constellation}`
        : star.desig && star.constellation
          ? `${star.desig} ${star.constellation}`
          : undefined
      : undefined,
    // A star has no type: its multiplicity takes the badge when it has one.
    typeLabel: star.multiplicity ? formatMultiplicity(star.multiplicity, t) : undefined,
    constellation: star.constellation,
    ra: star.ra,
    dec: star.dec,
    magnitude: star.mag.toFixed(2),
    size: null,
    rating: '',
    difficulty: '',
  };
});

const located = computed(() => time.lat !== null && time.lon !== null);

const planPicker = ref(false);
// The actions used less often, behind the ⋮ button.
const menuOpen = ref(false);
function fromMenu(action: 'addMosaic' | 'edit') {
  menuOpen.value = false;
  if (action === 'edit') emit('edit');
  else emit('addMosaic');
}
const planTarget = computed(() => {
  const s = props.selection;
  return s.kind === 'dso'
    ? { id: s.dso.id, name: shown.value.title, ra: s.dso.ra, dec: s.dso.dec }
    : null;
});
const figures = computed(() => {
  const { ra, dec, magnitude, size, rating, difficulty } = shown.value;
  const out: { label: string; value: string }[] = [];
  if (time.mode === 'date' && located.value) {
    const alt = altitudeAtDeg(ra, dec, time.lat!, time.lon!, time.simDate);
    out.push({ label: t('dso.altitude'), value: formatAlt(alt) });
    const transit = transitTonight(ra, dec, time.lat!, time.lon!, time.simDate);
    if (transit) out.push({ label: t('targets.results.bestTime'), value: formatClock24(transit) });
  }
  if (magnitude !== null) out.push({ label: t('stars.magnitude'), value: magnitude });
  if (size !== null) out.push({ label: t('dso.size'), value: size });
  if (rating) out.push({ label: t('targets.ratingFilter'), value: rating });
  if (difficulty) out.push({ label: t('targets.sort.difficulty'), value: difficulty });
  return out;
});
</script>

<template>
  <PhoneMapSheet :title="shown.title" @close="emit('close')">
    <template #meta>
      <div class="mob-meta m-secondary">
        <span v-if="shown.designation">{{ shown.designation }}</span>
        <PhoneBadge v-if="shown.typeLabel" kind="type">{{ shown.typeLabel }}</PhoneBadge>
        <PhoneBadge v-if="shown.constellation" kind="const">{{
          shown.constellation.toUpperCase()
        }}</PhoneBadge>
      </div>
    </template>
    <PhoneFigures :figures="figures" />
    <!-- The sheet opens with its actions in view, whatever the lines of figures. -->
    <div
      class="mob-object-actions"
      role="group"
      :aria-label="t('mobile.sky.objectActions')"
      data-sheet-stop
    >
      <div class="mob-object-actions-main">
        <PhoneButton
          v-if="selection.kind === 'dso'"
          pill
          variant="action"
          @click="planPicker = true"
        >
          <AppIcon :svg="addToPlanIcon" />{{ t('targets.plan.pickerTitle') }}
        </PhoneButton>
        <PhoneButton
          pill
          :variant="selection.kind === 'star' ? 'action' : undefined"
          @click="emit('addFrame')"
        >
          <AppIcon :svg="addFrameIcon" />{{ t('fovOverlay.addFrame') }}
        </PhoneButton>
        <PhoneButton v-if="selection.kind === 'star'" pill @click="emit('addMosaic')">
          <AppIcon :svg="addMosaicIcon" />{{ t('fovOverlay.addMosaic') }}
        </PhoneButton>
      </div>
      <PhoneIconButton
        v-if="selection.kind === 'dso'"
        :label="t('mobile.sky.objectActions')"
        @click="menuOpen = true"
        ><AppIcon :svg="moreIcon"
      /></PhoneIconButton>
    </div>
    <PhoneSheet v-if="planTarget" v-model:open="menuOpen" :title="shown.title">
      <PhoneRow
        :title="t('fovOverlay.addMosaic')"
        :lead="addMosaicIcon"
        button
        @click="fromMenu('addMosaic')"
      />
      <PhoneRow :title="t('dso.edit')" :lead="editIcon" button @click="fromMenu('edit')" />
    </PhoneSheet>
    <PlanPickerSheet v-if="planTarget" v-model:open="planPicker" :target="planTarget" />
  </PhoneMapSheet>
</template>
