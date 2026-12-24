<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { t } from '@myastrosky/core/i18n/index';
import type { Plan } from '@myastrosky/core/domain/plans';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { useErrorToast } from '../../composables/useErrorToast';
import PhoneButton from '../../components/PhoneButton.vue';
import PhoneRadioGroup from '../../components/PhoneRadioGroup.vue';
import PhoneRow from '../../components/PhoneRow.vue';
import PhoneSheet from '../../components/PhoneSheet.vue';
import AppIcon from '../../components/AppIcon.vue';
import caretIcon from '../../icons/chevron-down.svg?raw';
import plusIcon from '@icons/plus.svg?raw';
import telescopeIcon from '@icons/telescope.svg?raw';

// A plan's observatory on "Détail du plan" (board "Plan, détail"): the field opens the choice of an observatory (its
// position becomes the plan's), then "Info initialisation goto" of the chosen one. `locked` while the plan is live, as
// the setup field.
const props = defineProps<{ plan: Plan; locked?: boolean }>();
const router = useRouter();
const store = useObservatoriesStore();
const plans = usePlansStore();
const { showError, showNotice } = useErrorToast();
const pickOpen = ref(false);

store.ensureLoaded().catch((error) => void showError(error));

const observatory = computed(() =>
  props.plan.observatoryId ? store.byId.get(props.plan.observatoryId) : undefined,
);
const name = computed(() => observatory.value?.name ?? t('observatory.choose'));
const options = computed(() => store.observatories.map((o) => ({ value: o.id, label: o.name })));
const chosen = computed<string | undefined>({
  get: () => observatory.value?.id,
  set: (id) => {
    pickOpen.value = false;
    const o = id ? store.byId.get(id) : undefined;
    if (o && o.id !== props.plan.observatoryId) void plans.setPlanObservatory(props.plan.id, o);
  },
});

function openPick() {
  if (props.locked) {
    void showNotice(t('live.locked'));
    return;
  }
  pickOpen.value = true;
}
function newObservatory() {
  pickOpen.value = false;
  void router.push(`/settings/observatories/new?plan=${props.plan.id}`);
}
</script>

<template>
  <div class="mob-form-row mob-form-row--field">
    <PhoneButton
      variant="field"
      block
      text-style="body"
      :unavailable="locked"
      :aria-label="t('mobile.format.labelValue', { label: t('observatory.label'), value: name })"
      @click="openPick"
    >
      <span class="mob-btn-key">{{ t('observatory.label') }}</span>
      <span class="mob-btn-value mob-btn-value--swatch">{{ name }}</span>
      <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
    </PhoneButton>
  </div>
  <div class="mob-form-row mob-form-row--field mob-pill-row">
    <PhoneButton
      :disabled="!observatory"
      @click="router.push(`/settings/observatories/${observatory?.id}/goto`)"
    >
      <AppIcon :svg="telescopeIcon" />{{ t('observatory.goto') }}
    </PhoneButton>
    <!-- The plan's own button beside it ("Démarrer le plan"). -->
    <slot />
  </div>
  <PhoneSheet v-model:open="pickOpen" :title="t('observatory.label')">
    <PhoneRadioGroup v-model="chosen" :options="options" :label="t('observatory.label')" />
    <PhoneRow :title="t('observatory.new')" :lead="plusIcon" button @click="newObservatory" />
  </PhoneSheet>
</template>
