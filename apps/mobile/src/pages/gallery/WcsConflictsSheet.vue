<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import { IonList } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import type { WcsChange } from '@myastrosky/core/photo-metadata-draft';
import { wcsChangeLabel, wcsChangeValues } from '@myastrosky/core/wcs-load';
import PhoneButton from '../../components/PhoneButton.vue';
import PhoneCheckRow from '../../components/PhoneCheckRow.vue';
import PhoneHelper from '../../components/PhoneHelper.vue';
import PhoneSheet from '../../components/PhoneSheet.vue';

// The board "Photo, valeurs déjà renseignées": the desktop's WcsConflictDialog as a sheet. The values a loaded file
// brings for fields the photo already has, each with its value now → the file's; all ticked at first. Appliquer
// takes the ticked ones (`apply`); Annuler, or closing the sheet, gives the file up (`cancel`), as on the desktop.
const props = defineProps<{ conflicts: WcsChange[] }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ apply: [changes: WcsChange[]]; cancel: [] }>();

const rows = computed(() =>
  props.conflicts.map((change) => {
    const { current, incoming } = wcsChangeValues(change);
    return { key: change.key, label: wcsChangeLabel(change), text: `${current} → ${incoming}` };
  }),
);

const ticked = reactive(new Set<number>());
// Every value is ticked each time the sheet opens on new conflicts.
watch(
  () => props.conflicts,
  (list) => {
    ticked.clear();
    list.forEach((_, i) => ticked.add(i));
  },
  { immediate: true },
);
const allTicked = computed(
  () => props.conflicts.length > 0 && ticked.size === props.conflicts.length,
);
const someTicked = computed(() => ticked.size > 0 && !allTicked.value);

function setRow(i: number, on: boolean) {
  if (on) ticked.add(i);
  else ticked.delete(i);
}
function setAll(on: boolean) {
  ticked.clear();
  if (on) props.conflicts.forEach((_, i) => ticked.add(i));
}

let decided = false;
function apply() {
  decided = true;
  emit(
    'apply',
    props.conflicts.filter((_, i) => ticked.has(i)),
  );
  open.value = false;
}
// Annuler, the back button, a tap beside or a drag down: the file is given up.
watch(open, (isOpen) => {
  if (isOpen) decided = false;
  else if (!decided) emit('cancel');
});
</script>

<template>
  <PhoneSheet v-model:open="open" :title="t('gallery.wcsConflictsTitle')" tall primary-wide>
    <PhoneHelper small>{{ t('gallery.wcsConflictsIntro') }}</PhoneHelper>
    <IonList class="mob-list" lines="none">
      <PhoneCheckRow
        :title="t('gallery.wcsConflictsSelectAll', { n: String(conflicts.length) })"
        :model-value="allTicked"
        :indeterminate="someTicked"
        data-test="wcs-conflicts-all"
        @update:model-value="setAll"
      />
      <PhoneCheckRow
        v-for="(row, i) in rows"
        :key="row.key"
        :data-value="row.key"
        :title="row.label"
        :subs="[row.text]"
        :model-value="ticked.has(i)"
        data-test="wcs-conflict-row"
        @update:model-value="setRow(i, $event)"
      />
    </IonList>
    <template #footer>
      <PhoneButton size="lg" @click="open = false">{{ t('modal.cancel') }}</PhoneButton>
      <PhoneButton variant="confirm" size="lg" data-test="wcs-conflicts-apply" @click="apply">{{
        t('gallery.wcsConflictsApply')
      }}</PhoneButton>
    </template>
  </PhoneSheet>
</template>
