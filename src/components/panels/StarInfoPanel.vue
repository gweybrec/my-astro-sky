<template>
  <div class="dso-info-panel">
    <div class="dso-info-name">{{ headerName }}</div>
    <div class="text-base text-secondary">{{ subtitle }}</div>
    <InfoFigures :figures="figures" />
    <div v-for="line in lines" :key="line" class="text-base leading-[1.5] text-secondary">
      {{ line }}
    </div>
    <StarActions :star="star" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../../i18n';
import type { StarSearchResult } from '../../api';
import { formatMultiplicity } from '../../star-catalog';
import { formatRA, formatDec, formatAlt } from '@myastrosky/core/format-utils';
import InfoFigures from './InfoFigures.vue';
import StarActions from './StarActions.vue';
import { altitudeAtDeg, transitTonight } from '@myastrosky/core/sky-geometry';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';

const props = defineProps<{ star: StarSearchResult }>();

const skyTimeStore = useSkyTimeStore();
const showAltitude = computed(
  () => skyTimeStore.mode === 'date' && skyTimeStore.lat !== null && skyTimeStore.lon !== null,
);
const altitudeStr = computed(() =>
  formatAlt(
    altitudeAtDeg(
      props.star.ra,
      props.star.dec,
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
    props.star.ra,
    props.star.dec,
    skyTimeStore.lat!,
    skyTimeStore.lon!,
    skyTimeStore.simDate,
  );
  return transit ? formatClock24(transit) : null;
});

const headerName = computed(() => {
  const s = props.star;
  return (
    s.name ||
    (s.bayer && s.constellation ? `${s.bayer} ${s.constellation}` : null) ||
    (s.flam && s.constellation ? `${s.flam} ${s.constellation}` : null) ||
    `HIP ${s.hip}`
  );
});

const desigStr = computed(() => {
  const s = props.star;
  return s.desig && s.constellation
    ? `${s.desig} ${s.constellation}`
    : s.bayer && s.constellation
      ? `${s.bayer} ${s.constellation}`
      : '';
});

const flamStr = computed(() => {
  const s = props.star;
  return s.flam && s.constellation ? `${s.flam} ${s.constellation}` : '';
});

const subtitle = computed(() =>
  [desigStr.value, `HIP ${props.star.hip}`].filter(Boolean).join(' · '),
);
const figures = computed(() => {
  const out: { label: string; value: string }[] = [];
  if (showAltitude.value) out.push({ label: t('dso.altitude'), value: altitudeStr.value });
  if (transitStr.value) out.push({ label: t('targets.results.bestTime'), value: transitStr.value });
  out.push({ label: t('stars.magnitude'), value: props.star.mag.toFixed(2) });
  return out;
});
const lines = computed(() => {
  const s = props.star;
  const out: string[] = [];
  if (s.multiplicity) out.push(`${t('stars.multiplicity')} ${formatMultiplicity(s.multiplicity)}`);
  if (flamStr.value) out.push(`Flamsteed ${flamStr.value}`);
  if (s.constellation) out.push(`${t('stars.constellation')} ${s.constellation}`);
  out.push(`${t('dso.raDec')} ${formatRA(s.ra)} / ${formatDec(s.dec)}`);
  return out;
});
</script>
