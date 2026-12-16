<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { t } from '@myastrosky/core/i18n/index';
import { formatDmsHemisphere } from '@myastrosky/core/goto-init';
import type { ObservatoryData } from '@myastrosky/core/domain/observatories';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { useSkyTimeStore } from '@myastrosky/app-state/stores/sky-time';
import { showSkyFrom } from '../../observatories';
import AppIcon from '../../components/AppIcon.vue';
import PhoneButton from '../../components/PhoneButton.vue';
import PhoneRadioGroup from '../../components/PhoneRadioGroup.vue';
import PhoneSheet from '../../components/PhoneSheet.vue';
import plusIcon from '@icons/plus.svg?raw';
import telescopeIcon from '@icons/telescope.svg?raw';

// The board "Ciel, changer d'observatoire": the observatory the sky is seen from (its position and its horizon), a
// new one (chosen once saved), and the goto initialisation info of the chosen one.
const open = defineModel<boolean>('open', { required: true });
const router = useRouter();
const store = useObservatoriesStore();
const sky = useSkyTimeStore();

function summary(o: ObservatoryData): string {
  const parts = [formatDmsHemisphere(o.lat, 'N', 'S'), formatDmsHemisphere(o.lon, 'E', 'W')];
  if (o.elevationM !== null) parts.push(`${o.elevationM} m`);
  return parts.join(' · ');
}

const options = computed(() =>
  store.observatories.map((o) => ({ value: o.id, label: o.name, sub: summary(o) })),
);
const chosen = computed<string | undefined>({
  get: () => sky.observatoryId ?? undefined,
  set: (id) => {
    const o = id ? store.byId.get(id) : undefined;
    if (o) showSkyFrom(o);
  },
});

function leaveTo(path: string) {
  open.value = false;
  void router.push(path);
}
</script>

<template>
  <PhoneSheet v-model:open="open" :title="t('observatory.label')">
    <div style="background: var(--bg-panel)">
      <PhoneRadioGroup v-model="chosen" :options="options" :label="t('observatory.label')" />
    </div>
    <div class="mob-form-row sky-observatory-new">
      <PhoneButton block @click="leaveTo('/settings/observatories/new?sky=1')">
        <AppIcon :svg="plusIcon" />{{ t('observatory.new') }}
      </PhoneButton>
    </div>
    <template #footer>
      <PhoneButton
        variant="action"
        size="lg"
        block
        :disabled="!chosen"
        @click="leaveTo(`/settings/observatories/${chosen}/goto`)"
      >
        <AppIcon :svg="telescopeIcon" />{{ t('observatory.goto') }}
      </PhoneButton>
    </template>
  </PhoneSheet>
</template>

<style scoped>
.sky-observatory-new {
  padding-top: var(--space-4);
}
</style>
