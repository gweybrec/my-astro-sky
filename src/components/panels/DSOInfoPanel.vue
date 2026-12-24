<template>
  <div class="dso-info-panel">
    <div
      v-if="dso.displayName"
      class="dso-info-name cursor-pointer"
      :title="t('search.recenter')"
      @click="$emit('recenter')"
    >
      {{ dso.displayName }}
    </div>
    <div class="text-base text-secondary">{{ subtitle }}</div>
    <InfoFigures :figures="figures" />
    <div v-for="line in lines" :key="line" class="text-base leading-[1.5] text-secondary">
      {{ line }}
    </div>
    <DSOActions :dso="dso" @edit="$emit('edit')" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import type { DSO } from '@myastrosky/core/types';
import { getDSOTypeName } from '@myastrosky/core/search';
import { isOtherCatalogDso } from '@myastrosky/core/catalog/dso-registry';
import {
  formatSize,
  formatRating,
  formatDifficulty,
  formatRA,
  formatDec,
  formatAlt,
} from '@myastrosky/core/format-utils';
import { altitudeAtDeg, transitTonight } from '@myastrosky/core/sky-geometry';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import DSOActions from './DSOActions.vue';
import InfoFigures from './InfoFigures.vue';

const props = defineProps<{ dso: DSO }>();
defineEmits<{ recenter: []; edit: [] }>();

const skyTimeStore = useSkyTimeStore();

// In no named catalogue: the id is only a compact key, the name above is its designation
const isOther = computed(() => isOtherCatalogDso(props.dso));
const typeName = computed(() => getDSOTypeName(props.dso.type));
const showAltitude = computed(
  () => skyTimeStore.mode === 'date' && skyTimeStore.lat !== null && skyTimeStore.lon !== null,
);
const altitudeStr = computed(() =>
  formatAlt(
    altitudeAtDeg(
      props.dso.ra,
      props.dso.dec,
      skyTimeStore.lat!,
      skyTimeStore.lon!,
      skyTimeStore.simDate,
    ),
  ),
);
// When it is highest during the night of the map's date, shown with the altitude (date mode with a location).
const transitStr = computed(() => {
  if (!showAltitude.value) return null;
  const transit = transitTonight(
    props.dso.ra,
    props.dso.dec,
    skyTimeStore.lat!,
    skyTimeStore.lon!,
    skyTimeStore.simDate,
  );
  return transit ? formatClock24(transit) : null;
});

const subtitle = computed(() =>
  isOther.value ? typeName.value : `${props.dso.catalogs[0] ?? props.dso.id} · ${typeName.value}`,
);
const figures = computed(() => {
  const d = props.dso;
  const out: { label: string; value: string }[] = [];
  if (showAltitude.value) out.push({ label: t('dso.altitude'), value: altitudeStr.value });
  if (transitStr.value) out.push({ label: t('targets.results.bestTime'), value: transitStr.value });
  if (d.mag !== null) out.push({ label: t('stars.magnitude'), value: d.mag.toFixed(1) });
  if (d.majAxis !== null)
    out.push({ label: t('dso.size'), value: formatSize(d.majAxis, d.minAxis) });
  if (d.rating !== null)
    out.push({ label: t('targets.ratingFilter'), value: formatRating(d.rating) });
  if (d.difficulty !== null)
    out.push({ label: t('targets.sort.difficulty'), value: formatDifficulty(d.difficulty) });
  return out;
});
const lines = computed(() => {
  const d = props.dso;
  const out = [`${t('dso.raDec')} ${formatRA(d.ra)} / ${formatDec(d.dec)}`];
  if (d.emissionLines) out.push(`${t('dso.emissionLines')} ${d.emissionLines}`);
  if (d.catalogs.length > 1) out.push(`${t('dso.alsoKnownAs')} ${d.catalogs.slice(1).join(', ')}`);
  return out;
});
</script>
