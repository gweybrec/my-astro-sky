<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { IonPage, IonContent, IonList, onIonViewWillEnter } from '@ionic/vue';
import { getLang, t } from '@myastrosky/core/i18n/index';
import { todayISO } from '@myastrosky/core/targets/format';
import {
  defaultPlanName,
  formatPlanDate,
  isPlanOverdue,
  planItemCount,
} from '@myastrosky/core/targets/plan';
import { createPlanAPI } from '@myastrosky/app-state/api';
import { usePlansStore } from '@myastrosky/app-state/stores/plans';
import { useLivePlanStore } from '@myastrosky/app-state/stores/live-plan';
import { reloadTargetsPrefs, targetsPrefs, updateTargetsPrefs } from '../composables/useTargets';
import { useErrorToast } from '../composables/useErrorToast';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import PhoneSearch from '../components/PhoneSearch.vue';
import PhoneEmptyState from '../components/PhoneEmptyState.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneBadge from '../components/PhoneBadge.vue';
import PhoneSegmented from '../components/PhoneSegmented.vue';
import PhoneFab from '../components/PhoneFab.vue';
import plusIcon from '@icons/plus.svg?raw';
import planIcon from '@icons/plan-list.svg?raw';

// The Plans tab, from the boards "Plans", "Plans, aucun plan", "Plans, avec archives" and "Plans, archivés": the
// observing plans, each with its night and its number of objects; a tap opens the plan, the plus (or the button of the
// empty screen) adds one. Once a plan is archived, a switch shows the current plans or the archived ones (the choice is
// the desktop's, kept with the Targets settings); a current plan whose night has passed carries a warning badge. The
// archived view has no plus: a new plan is a current one.
const router = useRouter();
const store = usePlansStore();
// The plan being followed tonight carries "En direct" (board "Plans, plan en direct").
const live = useLivePlanStore();
const { showError } = useErrorToast();

const search = ref('');

// Without accents or case, as the other search fields of the app.
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const archivedCount = computed(() => store.plans.filter((p) => !!p.archived).length);
// Back to the current plans once the last archived one is unarchived or deleted, as on the desktop.
const scope = computed<'current' | 'archived'>({
  get: () =>
    targetsPrefs.showArchivedPlans === true && archivedCount.value > 0 ? 'archived' : 'current',
  set: (value) => updateTargetsPrefs({ showArchivedPlans: value === 'archived' }),
});
const scopeOptions = computed(() => [
  {
    value: 'current' as const,
    label: t('targets.plan.current', { n: store.plans.length - archivedCount.value }),
  },
  { value: 'archived' as const, label: t('targets.plan.archived', { n: archivedCount.value }) },
]);

const rows = computed(() => {
  const query = fold(search.value.trim());
  const archived = scope.value === 'archived';
  return store.plans
    .filter((plan) => !!plan.archived === archived && (!query || fold(plan.name).includes(query)))
    .map((plan) => {
      const count = t('targets.plan.itemCount', { n: planItemCount(plan) });
      return {
        id: plan.id,
        name: plan.name,
        sub: plan.nightOf ? `${formatPlanDate(plan.nightOf, getLang())} · ${count}` : count,
        overdue: isPlanOverdue(plan),
      };
    });
});

async function load() {
  reloadTargetsPrefs();
  await store.load();
}
void load();
onIonViewWillEnter(load);

async function create() {
  try {
    await createPlanAPI(defaultPlanName(targetsPrefs.lastDateISO ?? todayISO(), t, getLang()));
    await store.load();
  } catch (error) {
    void showError(error);
  }
}
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneSearch
        v-model="search"
        :placeholder="t('mobile.plans.searchPlaceholder')"
        :label="t('mobile.plans.searchLabel')"
      />
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div class="mob-scroll mob-page-fill mob-page-column">
        <!-- Shown only once the backend has answered with no plan at all. -->
        <PhoneEmptyState
          v-if="store.loaded && store.plans.length === 0"
          :text="t('targets.plan.noPlans')"
          :button-label="t('targets.plan.newPlan')"
          :button-icon="plusIcon"
          @action="create"
        />
        <template v-else>
          <!-- The page's top gap goes above the switch when there is one, else above the list. -->
          <div v-if="archivedCount > 0" style="padding-top: var(--space-4)">
            <PhoneSegmented
              v-model="scope"
              :options="scopeOptions"
              :label="t('mobile.plans.scopeLabel')"
            />
          </div>
          <IonList
            class="mob-list"
            lines="none"
            :style="archivedCount > 0 ? undefined : 'padding-top: var(--space-4)'"
          >
            <PhoneRow
              v-for="row in rows"
              :key="row.id"
              :data-record="row.id"
              :title="row.name"
              :subs="[row.sub]"
              :lead="planIcon"
              button
              chevron
              @click="router.push(`/plans/${row.id}`)"
            >
              <template v-if="row.overdue || live.state?.planId === row.id" #badges>
                <PhoneBadge v-if="live.state?.planId === row.id" kind="success">{{
                  t('live.badge')
                }}</PhoneBadge>
                <PhoneBadge v-if="row.overdue" kind="warn">{{
                  t('targets.plan.datePassed')
                }}</PhoneBadge>
              </template>
            </PhoneRow>
          </IonList>
        </template>
      </div>
      <PhoneFab
        v-if="store.plans.length > 0 && scope === 'current'"
        in-tab
        :label="t('targets.plan.newPlan')"
        @click="create"
      />
    </IonContent>
  </IonPage>
</template>
