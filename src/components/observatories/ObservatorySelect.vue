<template>
  <div class="flex items-center gap-2 min-w-0">
    <select
      v-piece="'select'"
      class="min-w-0 flex-1"
      :class="[selectClass, { 'text-[var(--text-dim)] italic': !modelValue && !allowNone }]"
      :value="modelValue ?? ''"
      :aria-label="t('observatory.label')"
      @change="onChange"
    >
      <option v-if="allowNone" value="">{{ t('observatory.noneDash') }}</option>
      <option v-else-if="!modelValue" value="" disabled>{{ t('observatory.choose') }}</option>
      <option v-for="o in store.observatories" :key="o.id" :value="o.id">{{ o.name }}</option>
      <option v-if="inlineNew" :value="NEW">{{ t('observatory.newEllipsis') }}</option>
    </select>
    <template v-if="!inlineNew">
      <button
        v-piece="'icon-button'"
        type="button"
        class="btn-icon"
        :title="t('observatory.new')"
        :aria-label="t('observatory.new')"
        @click="onNew()"
        v-html="plusSvg"
      ></button>
      <button
        v-piece="'icon-button'"
        type="button"
        class="btn-icon"
        :disabled="!modelValue"
        :title="t('observatory.edit')"
        :aria-label="t('observatory.edit')"
        @click="onEdit"
        v-html="penSvg"
      ></button>
    </template>
    <button
      v-if="showGoto"
      v-piece="'button'"
      type="button"
      class="btn-action whitespace-nowrap inline-flex items-center gap-2"
      :disabled="!modelValue"
      @click="onGoto"
    >
      <span class="inline-flex w-4 h-4" aria-hidden="true" v-html="telescopeSvg"></span>
      {{ t('observatory.goto') }}
    </button>
  </div>
</template>

<script setup lang="ts">
/**
 * Chooses an observatory: the list, then "+" (a new one, chosen once saved) and the pencil (the chosen one).
 * With `inlineNew` the "New observatory…" entry sits at the end of the list instead of the two buttons (a narrow
 * field, as in the add-photos window). With `showGoto` the goto initialisation info of the chosen one is a click away.
 */
import { getCurrentInstance, onMounted } from 'vue';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import { useI18n } from '../../composables/useI18n';
import { openGotoInit, openObservatoryEditor } from '../../observatory-ui';
import { vPiece } from '../../piece';
import plusSvg from '../../icons/plus.svg?raw';
import penSvg from '../../icons/pen.svg?raw';
import telescopeSvg from '../../icons/telescope.svg?raw';

const props = withDefaults(
  defineProps<{
    modelValue: string | null;
    allowNone?: boolean;
    inlineNew?: boolean;
    showGoto?: boolean;
    /** The class of the list: the Targets' look by default, a dialog field's in a dialog. */
    selectClass?: string;
  }>(),
  { allowNone: false, inlineNew: false, showGoto: false, selectClass: 'targets-select' },
);
const emit = defineEmits<{ 'update:modelValue': [id: string | null] }>();
const { t } = useI18n();
const store = useObservatoriesStore();
const NEW = '__new__';

onMounted(() => {
  void store.ensureLoaded();
});

/**
 * The change listener, taken before a window opens: a picker inside a popup is unmounted when the window takes the
 * focus, and an unmounted component's events are dropped, so the choice is passed to the listener itself.
 */
function changeListener(): (id: string | null) => void {
  const raw = getCurrentInstance()?.vnode.props?.['onUpdate:modelValue'] as
    ((id: string | null) => void) | ((id: string | null) => void)[] | undefined;
  const listeners = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
  return (id) => {
    for (const listener of listeners) listener(id);
  };
}

async function onNew(notify = changeListener()) {
  const id = await openObservatoryEditor(null);
  if (id) notify(id);
}

async function onChange(e: Event) {
  const select = e.target as HTMLSelectElement;
  if (select.value === NEW) {
    select.value = props.modelValue ?? '';
    await onNew(changeListener());
    return;
  }
  emit('update:modelValue', select.value || null);
}

async function onEdit() {
  const id = props.modelValue;
  if (!id) return;
  const notify = changeListener();
  await openObservatoryEditor(id);
  // Deleted: the choice goes back to none.
  if (!store.byId.has(id)) notify(null);
}

function onGoto() {
  void openGotoInit(props.modelValue);
}
</script>
