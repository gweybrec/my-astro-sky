<template>
  <div class="info-actions">
    <button
      v-piece="'button'"
      type="button"
      class="info-pill--main"
      :title="t('fovOverlay.addFrame')"
      :aria-label="t('fovOverlay.addFrame')"
      @click.stop="onAddFrame"
    >
      <span class="contents" v-html="addFrameSvg"></span>{{ t('fovOverlay.frameShort') }}
    </button>
    <button
      v-piece="'button'"
      type="button"
      class="info-pill"
      :title="t('fovOverlay.addMosaic')"
      :aria-label="t('fovOverlay.addMosaic')"
      @click.stop="onAddMosaic"
    >
      <span class="contents" v-html="addMosaicSvg"></span>{{ t('targets.mosaic') }}
    </button>
    <div ref="menuEl" class="relative ml-auto">
      <button
        v-piece="'icon-button'"
        type="button"
        class="info-more"
        :title="t('mobile.sky.objectActions')"
        :aria-label="t('mobile.sky.objectActions')"
        :aria-expanded="menuOpen"
        @click.stop="menuOpen = !menuOpen"
        v-html="moreSvg"
      ></button>
      <div
        v-if="menuOpen"
        v-piece="{ kind: 'popover', key: 'mobile.sky.objectActions' }"
        class="sheet-pop right-0 bottom-full mb-1 min-w-[140px]"
        role="menu"
      >
        <button
          v-piece="'option'"
          type="button"
          class="sheet-pop-item"
          role="menuitem"
          @click.stop="onEdit"
        >
          {{ t('dso.edit') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n';
import { vPiece } from '../../piece';
import type { DSO } from '@myastrosky/core/types';
import { useUiStore } from '../../stores/ui';
import { useFovFramesStore } from '@myastrosky/app-state/stores/fov-frames';
import { useCanvasStore } from '../../stores/canvas';
import { openFramePicker, openNewMosaicDialog } from '../../fov-overlay';
import moreSvg from '../../icons/more-horizontal.svg?raw';
import addFrameSvg from '../../icons/add-frame.svg?raw';
import addMosaicSvg from '../../icons/add-mosaic.svg?raw';

// `pinsTooltip` is set when these actions live inside the floating sky tooltip:
// `revealOnMap` hides it before switching to the sky map.
const props = defineProps<{ dso: DSO; pinsTooltip?: boolean }>();
const emit = defineEmits<{ edit: [] }>();

// "Modifier", behind the ⋮ button; a press elsewhere closes the menu.
const menuOpen = ref(false);
const menuEl = ref<HTMLElement>();
function onDocMouseDown(e: MouseEvent) {
  if (!menuEl.value?.contains(e.target as Node)) menuOpen.value = false;
}
onMounted(() => document.addEventListener('mousedown', onDocMouseDown));
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocMouseDown));
function onEdit() {
  menuOpen.value = false;
  emit('edit');
}

const uiStore = useUiStore();
const fovStore = useFovFramesStore();
const canvasStore = useCanvasStore();

// Switch to the sky map, reveal frames, centre on the DSO, and open the frame
// manager — the shared tail of "add frame"/"add mosaic" (mirrors the Targets
// "show on map" flow).
function revealOnMap() {
  if (props.pinsTooltip) uiStore.hideSkyTooltipNow();
  fovStore.setFramesVisible(true);
  uiStore.switchView('skymap');
  const sm = canvasStore.skyMap;
  if (sm) sm.navigateTo(props.dso.ra, props.dso.dec, Math.max(sm.getView().scale, 1200));
  fovStore.requestPopupOpen();
}

function onAddFrame() {
  openFramePicker(
    'frame',
    props.dso,
    (setupId) => {
      fovStore.addAdhocFrameAtSky(setupId, props.dso.ra, props.dso.dec, props.dso.id);
      revealOnMap();
    },
    revealOnMap,
  );
}

function onAddMosaic() {
  openFramePicker(
    'mosaic',
    props.dso,
    async (setupId) => {
      // "Nouvelle mosaïque" to set its name and grid, as from the field-of-view panel.
      if (!(await openNewMosaicDialog({ kind: 'free', setupId }, props.dso.id))) {
        fovStore.addAdhocMosaic(setupId, props.dso.ra, props.dso.dec, props.dso.id);
      }
      revealOnMap();
    },
    revealOnMap,
  );
}
</script>
