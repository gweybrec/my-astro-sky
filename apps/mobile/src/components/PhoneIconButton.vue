<script setup lang="ts">
import { IonButton } from '@ionic/vue';
import { useLongPressLabel } from '../composables/useLongPressLabel';
import { useHoldRepeat } from '../composables/useHoldRepeat';
import { vPiece } from '../piece';

// The icon-only button of both apps (`.mob-icon-btn`, 40 px drawn, 48 px to touch) on Ionic's button. It has no printed label: the
// name (`label`) is the accessible name and shows beside the button on a long press.
// The root is the button and the long-press label beside it: the attributes (a class) belong to the button.
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  label: string;
  /** A toggle that is on (the selected fill). */
  pressed?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Waits for a screen that is not built yet: drawn as the board draws it, without a tap. */
  waiting?: boolean;
  /** The round button that floats over the map (`.mob-icon-btn--float`). */
  float?: boolean;
  /** The 32 px button of a secondary action inside a row (`.mob-icon-btn--compact`: an exposure row's "+" filter). */
  compact?: boolean;
  /** The button opens a popup that is open now (`aria-expanded`). */
  expanded?: boolean;
  /** Why the button cannot be used now: it is drawn disabled, takes no tap, and its long press names it and says why. */
  unavailable?: string;
  /** Acts on press and again while held (a stepper), instead of showing the name on a long press. */
  repeat?: boolean;
}>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const { style, side, start, end, consumeTap } = useLongPressLabel();
const hold = useHoldRepeat(() => emit('click', new MouseEvent('click')));
// A repeating button has already acted on the press: only a click without a pointer (the keyboard) still counts.
let pressedByPointer = false;

function onDown(event: PointerEvent) {
  if (!props.repeat) return start(event);
  if (props.disabled || props.unavailable) return;
  pressedByPointer = true;
  hold.start();
}

function onUp() {
  if (props.repeat) hold.stop();
  else end();
}

function onClick(event: MouseEvent) {
  if (props.repeat) {
    if (!pressedByPointer && !props.unavailable) emit('click', event);
    pressedByPointer = false;
    return;
  }
  if (consumeTap() || props.unavailable) return;
  emit('click', event);
}
</script>

<template>
  <IonButton
    v-bind="$attrs"
    v-piece="{ kind: 'icon-button', inBar: true }"
    fill="clear"
    class="mob-icon-btn"
    :class="{
      'mob-icon-btn--pressed': pressed,
      'mob-icon-btn--danger': danger,
      'mob-icon-btn--float': float,
      'mob-icon-btn--compact': compact,
      'mob-icon-btn--unavailable': unavailable,
      'mob-waiting': waiting,
      'mob-icon-btn--held': style !== null,
    }"
    :aria-label="label"
    :aria-pressed="pressed === undefined ? undefined : String(pressed)"
    :aria-expanded="expanded === undefined ? undefined : String(expanded)"
    :disabled="disabled"
    :aria-disabled="waiting || unavailable ? 'true' : undefined"
    @pointerdown="onDown"
    @pointerup="onUp"
    @pointercancel="onUp"
    @pointerleave="onUp"
    @contextmenu.prevent
    @click="onClick"
  >
    <slot />
  </IonButton>
  <Teleport to="body">
    <div
      v-if="style"
      class="mob-longpress-anchor"
      :class="`mob-longpress-anchor--${side}`"
      :style="style"
    >
      <div class="mob-longpress-label m-body" role="tooltip">
        {{ label }}
        <span v-if="unavailable" class="mob-longpress-reason m-secondary">{{ unavailable }}</span>
      </div>
    </div>
  </Teleport>
</template>
