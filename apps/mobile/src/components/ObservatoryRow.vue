<script setup lang="ts">
import { useRouter } from 'vue-router';
import { t } from '@myastrosky/core/i18n/index';
import { formatDmsHemisphere } from '@myastrosky/core/goto-init';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import PhoneRow from './PhoneRow.vue';
import PhoneIconButton from './PhoneIconButton.vue';
import AppIcon from './AppIcon.vue';
import telescopeIcon from '@icons/telescope.svg?raw';

// An observatory of the list "Réglages, observatoires": its name, position and elevation; a tap opens its editor, the
// telescope button its goto initialisation info.
const props = defineProps<{ observatory: ObservatoryData }>();
const router = useRouter();

function summary(o: ObservatoryData): string {
  const parts = [formatDmsHemisphere(o.lat, 'N', 'S'), formatDmsHemisphere(o.lon, 'E', 'W')];
  if (o.elevationM !== null) parts.push(`${o.elevationM} m`);
  return parts.join(' · ');
}
const open = (page = '') =>
  void router.push(`/settings/observatories/${props.observatory.id}${page}`);
</script>

<template>
  <PhoneRow
    :data-record="observatory.id"
    :title="observatory.name"
    :subs="[summary(observatory)]"
    roomy
    button
    chevron
    @click="open()"
  >
    <template #trail>
      <span @click.stop>
        <PhoneIconButton :label="t('observatory.goto')" @click="open('/goto')"
          ><AppIcon :svg="telescopeIcon"
        /></PhoneIconButton>
      </span>
    </template>
  </PhoneRow>
</template>
