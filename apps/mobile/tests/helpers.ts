import { defineComponent, h, inject, provide, ref } from 'vue';
import { MAP_SHEET_HOST } from '../src/components/map-sheet';

/** Ionic's web components are not defined in happy-dom: each is replaced by a plain element that renders its slot. */
const plain = (tag: string) =>
  defineComponent({
    inheritAttrs: true,
    setup(_, { slots }) {
      return () => h(tag, slots.default?.());
    },
  });

/** A text input: the stub is the native input, so the placeholder, the type and the value can be read. */
const input = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  setup(props, { attrs, emit }) {
    return () =>
      h('input', {
        ...attrs,
        value: props.modelValue,
        onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
      });
  },
});

/** A tick box: the stub is a button that reports its new state as Ionic's `ionChange` does. */
const checkbox = defineComponent({
  inheritAttrs: true,
  props: { checked: Boolean, disabled: Boolean },
  emits: ['ionChange'],
  setup(props, { slots, emit }) {
    return () =>
      h(
        'button',
        {
          role: 'checkbox',
          'aria-checked': String(props.checked),
          disabled: props.disabled,
          onClick: () => emit('ionChange', { detail: { checked: !props.checked } }),
        },
        slots.default?.(),
      );
  },
});

/** A calendar: the stub shows its value and reports a day typed in it as Ionic's `ionChange` does. */
const datetime = defineComponent({
  inheritAttrs: true,
  props: { value: { type: String, default: '' } },
  emits: ['ionChange'],
  setup(props, { emit }) {
    return () =>
      h('input', {
        value: props.value,
        onInput: (e: Event) =>
          emit('ionChange', { detail: { value: (e.target as HTMLInputElement).value } }),
      });
  },
});

/**
 * A radio group: the stub reports the chosen value as Ionic's `ionChange` does, and as Ionic does it, from the tap
 * bubbling up to the group: after the radio's own click listeners have run.
 */
const radioGroup = defineComponent({
  inheritAttrs: true,
  props: { value: { type: String, default: undefined } },
  emits: ['ionChange'],
  setup(props, { slots, emit }) {
    provide('stub-radio-group', { value: () => props.value });
    const onClick = (e: Event) => {
      const radio = (e.target as Element).closest('[role="radio"]');
      const value = radio?.getAttribute('data-value');
      if (value != null && value !== props.value) emit('ionChange', { detail: { value } });
    };
    return () => h('div', { role: 'radiogroup', onClick }, slots.default?.());
  },
});

/** A radio: the stub is a button carrying its value; the enclosing group chooses it on a tap. */
const radio = defineComponent({
  inheritAttrs: true,
  props: { value: { type: String, default: '' } },
  setup(props, { slots }) {
    const group = inject<{ value: () => string | undefined }>('stub-radio-group')!;
    return () =>
      h(
        'button',
        {
          role: 'radio',
          'data-value': props.value,
          'aria-checked': String(group.value() === props.value),
        },
        slots.default?.(),
      );
  },
});

export const ionicStubs = {
  IonRadioGroup: radioGroup,
  IonRadio: radio,
  IonCheckbox: checkbox,
  IonDatetime: datetime,
  IonFab: plain('div'),
  IonFabButton: plain('button'),
  IonFooter: plain('footer'),
  IonSelect: plain('div'),
  IonSelectOption: plain('div'),
  IonPage: plain('div'),
  IonHeader: plain('header'),
  IonContent: plain('div'),
  IonTabs: plain('div'),
  IonTabBar: plain('nav'),
  IonTabButton: plain('button'),
  IonRouterOutlet: plain('div'),
  IonButton: plain('button'),
  IonInput: input,
  IonTextarea: input,
  IonItem: plain('div'),
  IonList: plain('div'),
  IonListHeader: plain('div'),
  IonToggle: plain('div'),
  IonRange: plain('div'),
  IonChip: plain('div'),
  IonBadge: plain('span'),
  IonSpinner: plain('span'),
  IonModal: plain('div'),
  IonReorderGroup: plain('div'),
  IonReorder: plain('div'),
};

/** What PhoneMapSheetHost provides: a map sheet mounted alone in a test is drawn as it is in its host, page shown. */
export const mapSheetHost = { [MAP_SHEET_HOST as symbol]: ref(true) };
