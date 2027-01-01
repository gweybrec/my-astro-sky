<template>
  <div class="flex flex-col flex-1 min-w-0 min-h-0">
    <!-- Constellations, search, which objects, sort: they stay at the top, only the list below scrolls -->
    <div
      class="shrink-0 flex flex-col gap-4 px-7 pt-7 pb-5 border-b border-b-solid border-[var(--border-subtle)]"
    >
      <ConstellationSelector v-model="constellations" />
      <div class="flex items-center gap-6 flex-wrap">
        <input
          v-model="query"
          v-piece="'field'"
          class="input-base w-64"
          type="search"
          :placeholder="t('stats.catalog.search', { catalog: catalogLabel })"
          :aria-label="t('stats.catalog.search', { catalog: catalogLabel })"
        />
        <span class="flex gap-2" role="radiogroup" :aria-label="t('stats.catalog.shown')">
          <button
            v-for="s in SHOWS"
            :key="s"
            v-piece="{ kind: 'segment', value: s }"
            type="button"
            role="radio"
            :aria-checked="show === s"
            :class="show === s ? 'bw-filter--on' : 'bw-filter'"
            @click="show = s"
          >
            {{ t(SHOW_LABELS[s]) }} <b>{{ counts[s] }}</b>
          </button>
        </span>
        <span
          v-piece="{ kind: 'form-row', key: 'targets.sort.label' }"
          class="ml-auto flex items-center gap-4"
        >
          <label for="stats-catalog-sort" class="targets-sort-label">{{
            t('targets.sort.label')
          }}</label>
          <select
            id="stats-catalog-sort"
            v-piece="{ kind: 'select', key: 'targets.sort.label' }"
            v-model="sort"
            class="targets-sort-select"
          >
            <option v-for="s in SORTS" :key="s" :value="s">{{ t(SORT_LABELS[s]) }}</option>
          </select>
        </span>
      </div>
    </div>

    <div class="flex-1 min-h-0 grid grid-cols-[380px_minmax(0,1fr)]">
      <!-- One fold per constellation -->
      <div class="min-h-0 overflow-y-auto flex flex-col px-7 pt-4 pb-7">
        <p v-if="groups.length === 0" v-piece="'empty'" class="text-body text-dim">
          {{ t('stats.catalog.empty') }}
        </p>
        <template v-for="g in groups" :key="g.constellation ?? ''">
          <button
            v-piece="{ kind: 'count-row', value: g.constellation ?? 'none' }"
            type="button"
            class="flex items-center gap-4 w-full shrink-0 box-border px-4 py-3 rounded-md bg-transparent border-none text-left text-primary text-body cursor-pointer hover:bg-[var(--bg-hover)]"
            :aria-expanded="isOpen(g)"
            @click="toggle(g)"
          >
            <span class="w-4 text-secondary" aria-hidden="true">{{ isOpen(g) ? '▾' : '▸' }}</span>
            <span class="flex-1 min-w-0 truncate">{{ groupName(g) }}</span>
            <span class="progress-track w-10 shrink-0">
              <span class="progress-fill" :style="{ width: `${groupPct(g)}%` }"></span>
            </span>
            <span class="w-16 text-right text-base text-secondary font-mono"
              >{{ g.photographed }} / {{ g.total }}</span
            >
          </button>
          <ul v-if="isOpen(g)" class="list-none m-0 mb-4 p-0">
            <li
              v-for="e in g.entries"
              :key="e.dso.id"
              :data-object="e.dso.id"
              class="flex items-center gap-2 rounded-md"
              :class="picked?.dso.id === e.dso.id ? 'bg-[var(--accent-fill-md)]' : ''"
            >
              <button
                type="button"
                class="flex-1 min-w-0 flex flex-col px-4 py-2 rounded-md bg-transparent border-none text-left cursor-pointer [font-family:var(--font-ui)] hover:bg-[var(--bg-hover)]"
                @click="goTo(e)"
              >
                <span class="flex items-center gap-4 w-full">
                  <span class="text-body text-bright">{{
                    formatCatalogId(e.designation, e.dso)
                  }}</span>
                  <span v-if="e.photographed" class="bw-chip--ok border-solid">{{
                    t('stats.catalog.photographed')
                  }}</span>
                  <span
                    class="ml-auto text-base whitespace-nowrap text-[var(--target-rating-text)]"
                    :aria-label="ratingAria(e)"
                    >{{ formatRating(e.dso.rating) }}</span
                  >
                </span>
                <span class="text-base text-secondary truncate max-w-full">{{ details(e) }}</span>
              </button>
              <button
                type="button"
                class="btn-icon btn-icon--row"
                :title="
                  t('stats.catalog.showOnMap', { name: formatCatalogId(e.designation, e.dso) })
                "
                :aria-label="
                  t('stats.catalog.showOnMap', { name: formatCatalogId(e.designation, e.dso) })
                "
                @click="emit('showOnMap', e.dso)"
              >
                <span v-html="mapPinSvg" class="inline-flex w-4 h-4" aria-hidden="true"></span>
              </button>
            </li>
          </ul>
        </template>
      </div>

      <!-- The catalogue on the sky -->
      <div
        class="relative min-w-0 min-h-0 overflow-hidden border-l border-l-solid border-[var(--border-subtle)]"
      >
        <CatalogSkyMap
          ref="sky"
          :entries="shown"
          :selected="picked?.dso.id ?? null"
          :label="t('stats.catalog.sky', { catalog: catalogLabel })"
          @pick="picked = $event"
        />
        <div
          v-if="picked"
          class="absolute left-7 bottom-7 flex items-center gap-6 px-7 py-6 rounded-xl bg-panel border border-solid border-[var(--border-white-md)] text-body"
        >
          <div class="flex flex-col">
            <span class="flex items-center gap-4">
              <span class="text-title font-medium text-bright">{{
                formatCatalogId(picked.designation, picked.dso)
              }}</span>
              <span
                v-if="picked.photographed"
                v-piece="{ kind: 'badge', key: 'stats.catalog.photographed' }"
                class="bw-chip--ok border-solid"
                >{{ t('stats.catalog.photographed') }}</span
              >
              <span
                v-piece="'rating'"
                class="text-sub text-[var(--target-rating-text)]"
                :aria-label="ratingAria(picked)"
                >{{ formatRating(picked.dso.rating) }}</span
              >
            </span>
            <span class="text-sub text-secondary">{{ details(picked) }}</span>
          </div>
          <button
            v-piece="{ kind: 'icon-button', key: 'stats.catalog.showOnMap' }"
            type="button"
            class="btn-icon btn-icon--row"
            :title="
              t('stats.catalog.showOnMap', {
                name: formatCatalogId(picked.designation, picked.dso),
              })
            "
            :aria-label="
              t('stats.catalog.showOnMap', {
                name: formatCatalogId(picked.designation, picked.dso),
              })
            "
            @click="emit('showOnMap', picked.dso)"
          >
            <span v-html="mapPinSvg" class="inline-flex w-4 h-4" aria-hidden="true"></span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, shallowRef, watch } from 'vue';
import CatalogSkyMap from '../panels/CatalogSkyMap.vue';
import ConstellationSelector from '../panels/ConstellationSelector.vue';
import { useI18n } from '../../composables/useI18n';
import {
  listCatalogEntries,
  filterCatalogEntries,
  sortCatalogEntries,
  groupCatalogEntries,
  type CatalogEntry,
  type CatalogEntryShow,
  type CatalogEntrySort,
  type CatalogGroup,
  type DSOCatalog,
} from '../../dso-catalog';
import { getConstellationInfos } from '../../star-catalog';
import { formatCatalogId } from '@myastrosky/core/dso-label';
import { formatRating } from '@myastrosky/core/format-utils';
import type { DSO } from '@myastrosky/core/types';
import { vPiece } from '../../piece';
import mapPinSvg from '../../icons/map-pin.svg?raw';

const props = defineProps<{
  catalog: DSOCatalog;
  photographedIds: Set<string>;
}>();

/** The constellations chosen (shared with the statistics page), or null for all. */
const constellations = defineModel<string[] | null>('constellations', { required: true });

const emit = defineEmits<{ showOnMap: [dso: DSO] }>();

const { t, lang } = useI18n();

const SHOWS: CatalogEntryShow[] = ['missing', 'photographed', 'all'];
const SHOW_LABELS: Record<CatalogEntryShow, string> = {
  missing: 'stats.catalog.showMissing',
  photographed: 'stats.catalog.showPhotographed',
  all: 'stats.catalog.showAll',
};
const SORTS: CatalogEntrySort[] = ['interest', 'number', 'magnitude'];
const SORT_LABELS: Record<CatalogEntrySort, string> = {
  interest: 'targets.sort.rating',
  number: 'stats.catalog.sortNumber',
  magnitude: 'stats.catalog.sortMagnitude',
};

const query = ref('');
const show = ref<CatalogEntryShow>('all');
const sort = ref<CatalogEntrySort>('interest');
/** The constellations folded open (all of them while searching). */
const opened = ref<Set<string | null>>(new Set());

const catalogLabel = computed(() => t(`dso.catalogLabels.${props.catalog}`));

const constellationNames = new Map(getConstellationInfos().map((c) => [c.id, c.displayName]));

const all = computed(() =>
  listCatalogEntries(
    props.catalog,
    props.photographedIds,
    constellations.value ? new Set(constellations.value) : null,
  ),
);

const counts = computed(() => {
  const photographed = all.value.filter((e) => e.photographed).length;
  return {
    missing: all.value.length - photographed,
    photographed,
    all: all.value.length,
  };
});

const shown = computed(() => filterCatalogEntries(all.value, show.value, query.value));

/** The object ringed on the map, with its card. */
const picked = shallowRef<CatalogEntry | null>(null);
const sky = ref<{ goTo(id: string): void }>();
function goTo(e: CatalogEntry) {
  picked.value = e;
  sky.value?.goTo(e.dso.id);
}
watch(shown, (entries) => {
  if (picked.value && !entries.some((e) => e.dso.id === picked.value!.dso.id)) picked.value = null;
});

const groups = computed(() =>
  groupCatalogEntries(
    sortCatalogEntries(shown.value, sort.value),
    all.value,
    (c) => constellationNames.get(c) ?? c,
    lang,
  ),
);

function groupName(g: CatalogGroup): string {
  return g.constellation === null
    ? t('stats.catalog.noConstellation')
    : (constellationNames.get(g.constellation) ?? g.constellation);
}

function groupPct(g: CatalogGroup): number {
  return g.total > 0 ? Math.round((g.photographed / g.total) * 100) : 0;
}

function isOpen(g: CatalogGroup): boolean {
  return query.value.trim() !== '' || opened.value.has(g.constellation);
}

function toggle(g: CatalogGroup) {
  const next = new Set(opened.value);
  if (next.has(g.constellation)) next.delete(g.constellation);
  else next.add(g.constellation);
  opened.value = next;
}

/** Its name, its type and its magnitude on one line. */
function details(e: CatalogEntry): string {
  return [
    properName(e),
    t(`dso.types.${e.dso.type}`),
    e.dso.mag !== null ? t('stats.catalog.magValue', { mag: e.dso.mag.toFixed(1) }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const ratingAria = (e: CatalogEntry) =>
  e.dso.rating !== null ? t('stats.catalog.ratingAria', { n: e.dso.rating }) : '';

/** The object's name in the language, when it is not just its designation again. */
function properName(e: CatalogEntry): string {
  const label = formatCatalogId(e.designation, e.dso);
  const name = e.dso.displayName ?? '';
  return name && name !== label && name !== e.designation && name !== e.dso.id ? name : '';
}
</script>
