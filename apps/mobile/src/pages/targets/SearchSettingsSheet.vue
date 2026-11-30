<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { getLang, t } from '@myastrosky/core/i18n/index';
import { DSO_CATALOGS_ALL } from '@myastrosky/core/catalog/dso-registry';
import { getConstellationInfos } from '@myastrosky/core/catalog/star-registry';
import { todayISO } from '@myastrosky/core/targets/format';
import { formatPlanDate } from '@myastrosky/core/targets/plan';
import { skyAreaModeOf, type SkyAreaMode, type SortKey } from '@myastrosky/core/targets/prefs';
import { useSkyRegionsStore } from '@myastrosky/app-state/stores/sky-regions';
import { useObservatoriesStore } from '@myastrosky/app-state/stores/observatories';
import PhoneSheet from '../../components/PhoneSheet.vue';
import PhoneSectionHeader from '../../components/PhoneSectionHeader.vue';
import PhoneButton from '../../components/PhoneButton.vue';
import PhoneRow from '../../components/PhoneRow.vue';
import PhoneRadioSheet from '../../components/PhoneRadioSheet.vue';
import PhoneSliderRow from '../../components/PhoneSliderRow.vue';
import PhoneSegmented from '../../components/PhoneSegmented.vue';
import PhoneToggleRow from '../../components/PhoneToggleRow.vue';
import PhoneField from '../../components/PhoneField.vue';
import PhoneHelper from '../../components/PhoneHelper.vue';
import PhoneNativePicker from '../../components/PhoneNativePicker.vue';
import PhoneDateSheet from '../../components/PhoneDateSheet.vue';
import AppIcon from '../../components/AppIcon.vue';
import SkyCheckSheet from '../sky/SkyCheckSheet.vue';
import { dsoCatalogOptions } from '../../catalog-options';
import caretIcon from '../../icons/chevron-down.svg?raw';
import arrowUp from '../../icons/arrow-up.svg?raw';
import arrowDown from '../../icons/arrow-down.svg?raw';
import arrowRight from '../../icons/arrow-right.svg?raw';
import arrowLeft from '../../icons/arrow-left.svg?raw';
import diamond from '../../icons/diamond.svg?raw';
import sortIcon from '../../icons/arrow-up-down.svg?raw';
import {
  FILTER_PREF_KEYS,
  SEARCH_PREF_KEYS,
  TARGET_SORTS,
  targetsPrefs,
  updateTargetsPrefs,
} from '../../composables/useTargets';

// The board "Cibles, paramètres de recherche": everything the targets list is searched and ordered by. The sort, the
// night (the calendar sheet, PhoneDateSheet) and the observatory (a list of the observatories), then the sky (a switch
// between the directions, a region and the observatory's own sky, only the chosen side shown; altitude), the observation window (the phone's time picker), the filters (interest, difficulty, and the catalogues
// and constellations, each a list of tick boxes: "Cibles, catalogues" / "Cibles, constellations") and the three
// switches. Each change is stored at once; "Réinitialiser" puts the sky, the window, the filters and the switches back
// to the desktop's defaults and keeps the sort, the night and the observatory; "Appliquer" closes the sheet (the list is
// searched again then). For the Cibles list of a plan (`planMode`) the night and the observatory are the plan's: their two
// fields are left out.
defineProps<{ planMode?: boolean }>();
const open = defineModel<boolean>('open', { required: true });
const router = useRouter();
const regionsStore = useSkyRegionsStore();
const nightOpen = ref(false);
const fromPicker = ref<InstanceType<typeof PhoneNativePicker> | null>(null);
const toPicker = ref<InstanceType<typeof PhoneNativePicker> | null>(null);
const sortOpen = ref(false);
const catalogsOpen = ref(false);
const constellationsOpen = ref(false);
const observatoryOpen = ref(false);
const observatories = useObservatoriesStore();
void observatories.ensureLoaded();
void regionsStore.ensureLoaded();

const LEVELS = [1, 2, 3, 4, 5];

const sortOptions = computed(() => TARGET_SORTS.map((s) => ({ value: s.key, label: t(s.label) })));
const sortKey = computed<SortKey | undefined>({
  get: () => targetsPrefs.sortBy ?? 'rating',
  set: (key) => {
    if (key) updateTargetsPrefs({ sortBy: key });
  },
});
const sortLabel = computed(
  () => sortOptions.value.find((o) => o.value === sortKey.value)?.label ?? '',
);

const ratings = computed(() => new Set(targetsPrefs.enabledRatings ?? LEVELS));
const difficulties = computed(() => new Set(targetsPrefs.enabledDifficulties ?? LEVELS));
function toggleIn(set: Set<number>, value: number): number[] {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return [...next];
}
const toggleRating = (n: number) =>
  updateTargetsPrefs({ enabledRatings: toggleIn(ratings.value, n) });
const toggleDifficulty = (n: number) =>
  updateTargetsPrefs({ enabledDifficulties: toggleIn(difficulties.value, n) });

/** A list with every value ticked is stored as no filter, as the desktop's constellation list does. */
const kept = (values: string[], total: number) => (values.length === total ? undefined : values);

const catalogOptions = dsoCatalogOptions();
const catalogs = computed({
  get: () => targetsPrefs.enabledCatalogs ?? [...DSO_CATALOGS_ALL],
  set: (v: string[]) => updateTargetsPrefs({ enabledCatalogs: kept(v, DSO_CATALOGS_ALL.length) }),
});
/** The constellations by their name in the language, once each (the registry lists a few twice). */
const constellationOptions = computed(() => {
  const seen = new Set<string>();
  return getConstellationInfos()
    .filter((c) => !seen.has(c.id) && seen.add(c.id))
    .map((c) => ({ value: c.id, label: c.displayName }))
    .sort((a, b) => a.label.localeCompare(b.label, getLang()));
});
const constellations = computed({
  get: () => targetsPrefs.enabledConstellations ?? constellationOptions.value.map((o) => o.value),
  set: (v: string[]) =>
    updateTargetsPrefs({
      enabledConstellations: kept(v, constellationOptions.value.length),
    }),
});
const countOf = (n: number, total: number) => t('mobile.targets.countOf', { n, total });
const countAria = (label: string, n: number, total: number) =>
  t('mobile.targets.countAria', { label, n, total });

const DIRECTIONS = [
  { key: 'N', label: 'targets.horizon.north', icon: arrowUp },
  { key: 'S', label: 'targets.horizon.south', icon: arrowDown },
  { key: 'E', label: 'targets.horizon.east', icon: arrowRight },
  { key: 'W', label: 'targets.horizon.west', icon: arrowLeft },
] as const;

/** The night searched: the last one chosen, as on the desktop, else today. */
const nightISO = computed(() => targetsPrefs.lastDateISO ?? todayISO());
const nightLabel = computed(() =>
  nightISO.value === todayISO()
    ? t('mobile.targets.tonight')
    : formatPlanDate(nightISO.value, getLang()),
);
const observatory = computed(() =>
  targetsPrefs.observatoryId ? observatories.byId.get(targetsPrefs.observatoryId) : undefined,
);
const observatoryOptions = computed(() =>
  observatories.observatories.map((o) => ({ value: o.id, label: o.name })),
);
/** Choosing an observatory also searches from its position. */
const observatoryId = computed<string | undefined>({
  get: () => observatory.value?.id,
  set: (id) => {
    const o = id ? observatories.byId.get(id) : undefined;
    if (o) updateTargetsPrefs({ observatoryId: o.id, lat: o.lat, lon: o.lon });
  },
});
const observatoryRegion = computed(() => {
  const id = observatory.value?.skyRegionId;
  return id ? regionsStore.regions.find((r) => r.id === id) : undefined;
});
/** The note's text around the observatory's name and its sky, and around the region's name (the names in bold). */
const noteParts = computed(() => {
  const [before, rest = ''] = t('observatory.skyNote', { name: '\u0000', sky: '\u0001' }).split(
    '\u0000',
  );
  const [middle, after = ''] = rest.split('\u0001');
  return [before, middle, after];
});
const regionParts = computed(() =>
  t('observatory.skyNoteRegion', { region: '\u0000' }).split('\u0000'),
);
const dirs = computed(() => new Set(targetsPrefs.horizonDirs ?? ['N', 'S', 'E', 'W']));
/** The sky filter in use: the directions or the region, never both (the switch above them). */
const skyModes = computed(() => [
  { value: 'directions' as const, label: t('targets.skyArea.directions') },
  { value: 'region' as const, label: t('targets.skyArea.region') },
  {
    value: 'observatory' as const,
    label: t('observatory.optionObservatory'),
    disabled: !observatory.value,
  },
]);
const skyMode = computed<SkyAreaMode | undefined>({
  get: () => skyAreaModeOf(targetsPrefs),
  set: (mode) => {
    if (!mode) return;
    updateTargetsPrefs({ skyAreaMode: mode });
    // Région with no region chosen goes straight to the list of regions: no second press on the field.
    // (Read from the preferences, not the region list, which may not be loaded yet.)
    if (mode === 'region' && !targetsPrefs.skyRegionId) leaveTo('/targets/regions');
  },
});
const region = computed(() => regionsStore.regions.find((r) => r.id === targetsPrefs.skyRegionId));
const minAlt = computed({
  get: () => targetsPrefs.minAltDeg ?? 20,
  set: (v: number) =>
    updateTargetsPrefs({ minAltDeg: v, maxAltDeg: Math.max(maxAlt.value, v + 1) }),
});
const maxAlt = computed({
  get: () => targetsPrefs.maxAltDeg ?? 80,
  set: (v: number) =>
    updateTargetsPrefs({ maxAltDeg: v, minAltDeg: Math.min(minAlt.value, v - 1) }),
});

function toggleDir(key: string) {
  const next = new Set(dirs.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  updateTargetsPrefs({ horizonDirs: [...next] });
}

function reset() {
  updateTargetsPrefs(
    Object.fromEntries([...SEARCH_PREF_KEYS, ...FILTER_PREF_KEYS].map((key) => [key, undefined])),
  );
}

function leaveTo(route: string) {
  open.value = false;
  void router.push(route);
}

const aria = (name: string, value: string) => t('mobile.targets.fieldAria', { name, value });
</script>

<template>
  <PhoneSheet v-model:open="open" :title="t('targets.formTitle')" tall>
    <PhoneRow
      :title="t('targets.sort.label')"
      :lead="sortIcon"
      :value="sortLabel"
      chevron
      button
      @click="sortOpen = true"
    />
    <template v-if="!planMode">
      <div class="mob-form-row" style="padding-bottom: var(--space-4)">
        <PhoneButton
          variant="field"
          block
          text-style="body"
          :aria-label="aria(t('mobile.targets.fieldNight'), nightLabel.toLowerCase())"
          @click="nightOpen = true"
        >
          <span class="mob-btn-key">{{ t('mobile.targets.fieldNight') }}</span>
          <span class="mob-btn-value mob-btn-value--swatch">{{ nightLabel }}</span>
          <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
        </PhoneButton>
      </div>
      <div class="mob-form-row" style="padding-bottom: var(--space-4)">
        <PhoneButton
          variant="field"
          block
          text-style="body"
          :aria-label="
            t('mobile.format.labelValue', {
              label: t('observatory.label'),
              value: observatory?.name ?? t('observatory.choose'),
            })
          "
          @click="observatoryOpen = true"
        >
          <span class="mob-btn-key">{{ t('observatory.label') }}</span>
          <span class="mob-btn-value mob-btn-value--swatch">{{
            observatory?.name ?? t('observatory.choose')
          }}</span>
          <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
        </PhoneButton>
      </div>
    </template>

    <PhoneSectionHeader>{{ t('mobile.targets.sectionSky') }}</PhoneSectionHeader>
    <div class="mob-form-row mob-form-row--title">
      <span class="mob-form-label m-secondary">{{ t('targets.horizon.label') }}</span>
    </div>
    <PhoneSegmented v-model="skyMode" :options="skyModes" :label="t('targets.horizon.label')" />
    <div v-if="skyMode === 'directions'" class="mob-btn-row">
      <PhoneButton
        v-for="dir in DIRECTIONS"
        :key="dir.key"
        :pressed="dirs.has(dir.key)"
        :aria-label="t(dir.label)"
        @click="toggleDir(dir.key)"
      >
        <AppIcon :svg="dir.icon" cls="mob-icon--sm mob-icon--dir" />{{ t(dir.label) }}
      </PhoneButton>
    </div>
    <PhoneHelper v-else-if="skyMode === 'observatory'">
      <template v-if="observatory"
        >{{ noteParts[0] }}<b class="sky-note-name">{{ observatory.name }}</b
        >{{ noteParts[1]
        }}<template v-if="observatoryRegion"
          >{{ regionParts[0] }}<b class="sky-note-name">{{ observatoryRegion.name }}</b
          >{{ regionParts[1] }}</template
        ><template v-else>{{ t('observatory.skyNoteWhole') }}</template
        >{{ noteParts[2] }}</template
      >
      <template v-else>{{ t('observatory.skyNoteNone') }}</template>
    </PhoneHelper>
    <div v-else class="mob-form-row" style="padding-bottom: var(--space-4)">
      <PhoneButton
        variant="field"
        block
        text-style="body"
        :aria-label="
          t('mobile.format.labelValue', {
            label: t('targets.skyRegion.label'),
            value: region ? region.name : t('targets.skyRegion.none'),
          })
        "
        @click="leaveTo('/targets/regions')"
      >
        <span class="mob-btn-key">{{ t('targets.skyRegion.label') }}</span>
        <span class="mob-btn-value mob-btn-value--swatch">
          <span v-if="region" class="mob-swatch" :style="{ background: region.color }" />
          {{ region ? region.name : t('targets.skyRegion.none') }}
        </span>
        <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
      </PhoneButton>
    </div>
    <div class="mob-form-row mob-form-row--title">
      <span class="mob-form-label m-secondary">{{ t('targets.altRangeLabel') }}</span>
    </div>
    <PhoneSliderRow
      v-model="minAlt"
      :label="t('targets.minAlt')"
      :min="0"
      :max="89"
      :display="`${minAlt}°`"
    />
    <PhoneSliderRow
      v-model="maxAlt"
      :label="t('targets.maxAlt')"
      :min="1"
      :max="90"
      :display="`${maxAlt}°`"
    />

    <PhoneSectionHeader>{{ t('targets.timeWindowLabel') }}</PhoneSectionHeader>
    <div class="mob-form-row mob-form-row--pair">
      <PhoneField
        bare
        readonly
        :label="t('targets.timeWindowStart')"
        :model-value="targetsPrefs.obsStartTime ?? ''"
        @click="fromPicker?.open()"
      />
      <PhoneField
        bare
        readonly
        :label="t('targets.timeWindowEnd')"
        :model-value="targetsPrefs.obsEndTime ?? ''"
        @click="toPicker?.open()"
      />
    </div>
    <PhoneNativePicker
      ref="fromPicker"
      type="time"
      :value="targetsPrefs.obsStartTime ?? ''"
      @pick="updateTargetsPrefs({ obsStartTime: $event })"
      @clear="updateTargetsPrefs({ obsStartTime: undefined })"
    />
    <PhoneNativePicker
      ref="toPicker"
      type="time"
      :value="targetsPrefs.obsEndTime ?? ''"
      @pick="updateTargetsPrefs({ obsEndTime: $event })"
      @clear="updateTargetsPrefs({ obsEndTime: undefined })"
    />

    <PhoneSectionHeader>{{ t('mobile.targets.filtersTitle') }}</PhoneSectionHeader>
    <div class="mob-form-row mob-form-row--title">
      <span class="mob-form-label m-secondary">{{ t('targets.ratingFilter') }}</span>
    </div>
    <div class="mob-btn-row">
      <PhoneButton
        v-for="n in LEVELS"
        :key="n"
        :pressed="ratings.has(n)"
        :aria-label="t('mobile.targets.ratingN', { n })"
        @click="toggleRating(n)"
      >
        <span>{{ n }}</span>
        <span class="mob-rating">★</span>
      </PhoneButton>
    </div>
    <div class="mob-form-row mob-form-row--title">
      <span class="mob-form-label m-secondary">{{ t('targets.difficultyFilter') }}</span>
    </div>
    <div class="mob-btn-row">
      <PhoneButton
        v-for="n in LEVELS"
        :key="n"
        :pressed="difficulties.has(n)"
        :aria-label="t('mobile.targets.difficultyN', { n })"
        @click="toggleDifficulty(n)"
      >
        <span>{{ n }}</span>
        <AppIcon :svg="diamond" cls="mob-icon--sm" />
      </PhoneButton>
    </div>
    <div class="mob-form-row" style="padding-bottom: var(--space-4)">
      <PhoneButton
        variant="field"
        block
        text-style="body"
        :aria-label="countAria(t('targets.catalogFilter'), catalogs.length, catalogOptions.length)"
        @click="catalogsOpen = true"
      >
        <span class="mob-btn-key">{{ t('targets.catalogFilter') }}</span>
        <span class="mob-btn-value mob-btn-value--swatch">{{
          countOf(catalogs.length, catalogOptions.length)
        }}</span>
        <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
      </PhoneButton>
    </div>
    <div class="mob-form-row" style="padding-bottom: var(--space-4)">
      <PhoneButton
        variant="field"
        block
        text-style="body"
        :aria-label="
          countAria(
            t('targets.constellationFilter'),
            constellations.length,
            constellationOptions.length,
          )
        "
        @click="constellationsOpen = true"
      >
        <span class="mob-btn-key">{{ t('targets.constellationFilter') }}</span>
        <span class="mob-btn-value mob-btn-value--swatch">{{
          countOf(constellations.length, constellationOptions.length)
        }}</span>
        <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
      </PhoneButton>
    </div>

    <PhoneToggleRow
      :model-value="targetsPrefs.excludeOversized ?? false"
      :title="t('targets.excludeOversized')"
      :info="t('targets.excludeOversizedTooltip')"
      @update:model-value="updateTargetsPrefs({ excludeOversized: $event })"
    />
    <PhoneToggleRow
      :model-value="targetsPrefs.excludePhotographed ?? false"
      :title="t('targets.excludePhotographed')"
      :info="t('targets.excludePhotographedTooltip')"
      @update:model-value="updateTargetsPrefs({ excludePhotographed: $event })"
    />
    <PhoneToggleRow
      :model-value="targetsPrefs.respectHorizon ?? false"
      :title="t('horizon.respectHorizon')"
      :info="t('horizon.respectHorizonHint')"
      @update:model-value="updateTargetsPrefs({ respectHorizon: $event })"
    />

    <template #footer>
      <PhoneButton size="lg" @click="reset">{{ t('mobile.targets.reset') }}</PhoneButton>
      <PhoneButton variant="confirm" size="lg" @click="open = false">{{
        t('mobile.targets.apply')
      }}</PhoneButton>
    </template>
  </PhoneSheet>
  <PhoneDateSheet
    v-model:open="nightOpen"
    :value="nightISO"
    :title="t('mobile.targets.fieldNight')"
    @pick="updateTargetsPrefs({ lastDateISO: $event })"
  />
  <PhoneRadioSheet
    v-model:open="observatoryOpen"
    v-model:value="observatoryId"
    :title="t('observatory.label')"
    :options="observatoryOptions"
  />
  <PhoneRadioSheet
    v-model:open="sortOpen"
    v-model:value="sortKey"
    :title="t('targets.sort.label')"
    :options="sortOptions"
  />
  <SkyCheckSheet
    v-model:open="catalogsOpen"
    v-model:selected="catalogs"
    :title="t('targets.catalogFilter')"
    :options="catalogOptions"
  />
  <SkyCheckSheet
    v-model:open="constellationsOpen"
    v-model:selected="constellations"
    :title="t('targets.constellationFilter')"
    :options="constellationOptions"
  />
</template>

<style scoped>
/* The names in the note of the observatory's sky (board "Cibles, paramètres de recherche"). */
.sky-note-name {
  color: var(--text-bright);
  font-weight: 500;
}
</style>
