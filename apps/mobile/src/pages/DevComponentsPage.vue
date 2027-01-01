<script setup lang="ts">
import { DomainError } from '@myastrosky/core/domain/errors';
// Development builds only (route `/dev/components`, absent from the production build): every shared phone component
// in every state, for the checks against the boards and for later reviews. Its texts are labels for the developer,
// not screen texts, so they do not go through the dictionaries.
import { ref } from 'vue';
import { IonPage, IonContent, IonList } from '@ionic/vue';
import { t } from '@myastrosky/core/i18n/index';
import AppIcon from '../components/AppIcon.vue';
import PhoneAddRow from '../components/PhoneAddRow.vue';
import PhoneRemoveChips from '../components/PhoneRemoveChips.vue';
import PhoneTextArea from '../components/PhoneTextArea.vue';
import PhoneBackButton from '../components/PhoneBackButton.vue';
import PhoneBadge from '../components/PhoneBadge.vue';
import PhoneCheckRow from '../components/PhoneCheckRow.vue';
import PhoneRadioGroup from '../components/PhoneRadioGroup.vue';
import PhoneSegmented from '../components/PhoneSegmented.vue';
import PhoneFab from '../components/PhoneFab.vue';
import PhoneFacts from '../components/PhoneFacts.vue';
import PhoneFilterBadge from '../components/PhoneFilterBadge.vue';
import PhoneFooter from '../components/PhoneFooter.vue';
import PhoneHelper from '../components/PhoneHelper.vue';
import PhoneBusy from '../components/PhoneBusy.vue';
import PhoneButton from '../components/PhoneButton.vue';
import PhoneChip from '../components/PhoneChip.vue';
import PhoneChipPager from '../components/PhoneChipPager.vue';
import PhoneColorButton from '../components/PhoneColorButton.vue';
import PhoneCredit from '../components/PhoneCredit.vue';
import PhoneEmptyState from '../components/PhoneEmptyState.vue';
import PhoneField from '../components/PhoneField.vue';
import PhoneIconButton from '../components/PhoneIconButton.vue';
import PhoneInfoButton from '../components/PhoneInfoButton.vue';
import PhoneReorderList from '../components/PhoneReorderList.vue';
import PhoneTags from '../components/PhoneTags.vue';
import PhoneRow from '../components/PhoneRow.vue';
import PhoneCardRow from '../components/PhoneCardRow.vue';
import PhoneSearch from '../components/PhoneSearch.vue';
import PhoneSectionHeader from '../components/PhoneSectionHeader.vue';
import PhoneSheet from '../components/PhoneSheet.vue';
import PhoneProgressDialog from '../components/PhoneProgressDialog.vue';
import PhoneDateSheet from '../components/PhoneDateSheet.vue';
import PhoneSliderRow from '../components/PhoneSliderRow.vue';
import PhoneProgressRow from '../components/PhoneProgressRow.vue';
import PhoneObjectRow from '../components/PhoneObjectRow.vue';
import PhoneStepperRow from '../components/PhoneStepperRow.vue';
import PhoneToggleRow from '../components/PhoneToggleRow.vue';
import PhoneCheckLeadRow from '../components/PhoneCheckLeadRow.vue';
import PhoneTargetRow from '../components/PhoneTargetRow.vue';
import PhoneTopBar from '../components/PhoneTopBar.vue';
import { useConfirm } from '../composables/useConfirm';
import { useErrorToast } from '../composables/useErrorToast';
import filterIcon from '../icons/filter.svg?raw';
import caretIcon from '../icons/chevron-down.svg?raw';
import plusIcon from '@icons/plus.svg?raw';
import imageIcon from '@icons/image.svg?raw';
import trashIcon from '@icons/trash.svg?raw';
import eyeIcon from '@icons/eye.svg?raw';
import telescopeIcon from '@icons/telescope.svg?raw';
import checkIcon from '@icons/check.svg?raw';
import moonIcon from '@icons/moon.svg?raw';
import targetIcon from '@icons/target.svg?raw';
import cloudIcon from '@icons/cloud.svg?raw';
import smartphoneIcon from '../icons/smartphone.svg?raw';

const search = ref('');
const targetFacts = [
  { label: 'Au plus haut', value: '21:38 (86°)' },
  { label: 'Mag', value: '4.0' },
  { label: 'Taille', value: '2.0°' },
  { label: 'Score', value: '84 %' },
  { label: 'Champ', value: '54 %' },
];
const targetFactsNoNight = [
  { label: 'Mag', value: '3.4' },
  { label: 'Taille', value: '3.2°' },
  { label: 'Champ', value: '35 %' },
];
const color = ref('#4ea1ff');
const lat = ref('48.58');
const empty = ref('');
const notes = ref('Seeing moyen');
const typed = ref('');
const removable = ref([
  { label: 'M31' },
  { label: 'Grand champ' },
  { label: 'C/2023 A3', icon: plusIcon, color: 'var(--accent)' },
]);
function addTyped() {
  if (typed.value.trim()) removable.value.push({ label: typed.value.trim() });
  typed.value = '';
}
const switchOn = ref(true);
const switchOff = ref(false);
const tickOn = ref(true);
const radioChoice = ref<string>();
const segChoice = ref<string>('a');
const tickOff = ref(false);
const opacity = ref(0.6);
const steps = ref(2);
const sheet = ref(false);
const progressOpen = ref(false);
const dateSheet = ref(false);
const dateValue = ref('2026-11-21');
const order = ref(['a', 'b', 'c']);
const pressed = ref(true);
const answer = ref('');
const { confirm } = useConfirm();
const { showError } = useErrorToast();

async function askDelete() {
  const yes = await confirm({
    title: 'Supprimer le plan',
    message: 'Supprimer le plan « Nuit du 2026-10-03 » ?',
    confirmLabel: 'Supprimer le plan',
    destructive: true,
  });
  answer.value = yes ? 'oui' : 'non';
}
function raiseError() {
  // The board "Lieu, horizon indisponible": a failure with its reference.
  void showError(
    new DomainError('upstream', 'Horizon failed', { code: 'HORIZON_COMPUTE_FAILED', ref: '7K3Q' }),
    { message: "Impossible de calculer l'horizon à partir des données d'altitude" },
  );
}
</script>

<template>
  <IonPage>
    <PhoneTopBar>
      <PhoneSearch v-model="search" placeholder="Rechercher…" label="Recherche" />
      <PhoneIconButton label="Filtres"><AppIcon :svg="filterIcon" /></PhoneIconButton>
    </PhoneTopBar>
    <IonContent :scroll-y="false">
      <div class="mob-scroll mob-page-fill" data-testid="gallery">
        <PhoneSectionHeader>Boutons</PhoneSectionHeader>
        <div class="mob-form-row" style="display: flex; gap: var(--space-4); flex-wrap: wrap">
          <PhoneButton>Défaut</PhoneButton>
          <PhoneButton variant="action">Action</PhoneButton>
          <PhoneButton variant="confirm">Valider</PhoneButton>
          <PhoneButton variant="danger">Danger</PhoneButton>
          <PhoneButton variant="dangerFill">Supprimer</PhoneButton>
          <PhoneButton variant="text">Texte</PhoneButton>
          <PhoneButton disabled>Désactivé</PhoneButton>
          <PhoneButton variant="action" disabled>Action off</PhoneButton>
          <PhoneButton variant="confirm" disabled>Valider off</PhoneButton>
          <PhoneButton busy>En cours</PhoneButton>
          <PhoneButton variant="confirm" busy>Valider en cours</PhoneButton>
          <PhoneButton unavailable>Indisponible</PhoneButton>
        </div>
        <div class="mob-form-row" style="display: flex; gap: var(--space-4)">
          <PhoneButton size="lg">Grand</PhoneButton>
          <PhoneButton variant="action" size="lg"
            ><AppIcon :svg="plusIcon" />Avec icône</PhoneButton
          >
          <PhoneButton variant="action" icon aria-label="Icône"
            ><AppIcon :svg="plusIcon"
          /></PhoneButton>
        </div>
        <div class="mob-form-row mob-pill-row">
          <PhoneButton pill text-style="strong"><AppIcon :svg="telescopeIcon" />Ronde</PhoneButton>
          <PhoneButton pill variant="confirm">Valider</PhoneButton>
          <PhoneButton pill disabled>Désactivée</PhoneButton>
        </div>
        <div class="mob-form-row">
          <PhoneButton block>Pleine largeur</PhoneButton>
        </div>
        <div class="mob-form-row">
          <PhoneButton variant="field" block text-style="body">
            <span class="mob-btn-key">Types d'objets</span>
            <span class="mob-btn-value">2 types</span>
            <span class="mob-btn-caret" aria-hidden="true"><AppIcon :svg="caretIcon" /></span>
          </PhoneButton>
        </div>
        <div class="mob-form-row">
          <PhoneColorButton v-model="color" label="Couleur" field="Couleur" />
        </div>

        <PhoneSectionHeader>Boutons icône (appui long : le nom)</PhoneSectionHeader>
        <div class="mob-form-row" style="display: flex; gap: var(--space-4)">
          <PhoneIconButton label="Ajouter"><AppIcon :svg="plusIcon" /></PhoneIconButton>
          <PhoneIconButton label="Afficher" :pressed="pressed" @click="pressed = !pressed"
            ><AppIcon :svg="eyeIcon"
          /></PhoneIconButton>
          <PhoneIconButton label="Supprimer" danger><AppIcon :svg="trashIcon" /></PhoneIconButton>
          <PhoneIconButton compact label="Compact"><AppIcon :svg="plusIcon" /></PhoneIconButton>
          <PhoneIconButton label="Désactivé" disabled><AppIcon :svg="plusIcon" /></PhoneIconButton>
          <PhoneIconButton float label="Sur la carte"><AppIcon :svg="plusIcon" /></PhoneIconButton>
          <PhoneIconButton float label="Sur la carte, activé" :pressed="true"
            ><AppIcon :svg="eyeIcon"
          /></PhoneIconButton>
          <PhoneIconButton float label="Sur la carte, ouvert" :expanded="true"
            ><AppIcon :svg="plusIcon"
          /></PhoneIconButton>
          <PhoneIconButton repeat label="Répète tant qu'il est tenu"
            ><AppIcon :svg="plusIcon"
          /></PhoneIconButton>
          <PhoneIconButton float label="Indisponible" unavailable="La raison, à l'appui long"
            ><AppIcon :svg="plusIcon"
          /></PhoneIconButton>
          <PhoneInfoButton
            title="Identifier des supernovae"
            message="Recherche dans le Transient Name Server (TNS) les supernovae découvertes dans le champ de cette photo."
          />
        </div>

        <PhoneSectionHeader>Champs</PhoneSectionHeader>
        <PhoneField v-model="lat" label="Latitude (°N)" inputmode="decimal" />
        <PhoneField v-model="empty" label="Hauteur des yeux au sol" unit="m" placeholder="1.7" />
        <PhoneField v-model="lat" label="Désactivé" disabled />
        <PhoneTextArea v-model="notes" label="Notes" placeholder="Notes, commentaires…" />
        <PhoneRemoveChips :items="removable" @remove="removable.splice($event, 1)" />
        <PhoneAddRow
          v-model="typed"
          placeholder="Ajouter une étiquette…"
          aria-label="Ajouter une étiquette"
          @add="addTyped"
        />

        <PhoneSectionHeader>Lignes</PhoneSectionHeader>
        <IonList class="mob-list" lines="none">
          <PhoneRow title="Simple" />
          <PhoneRow title="Valeur et chevron" value="Français" chevron button />
          <PhoneRow
            title="Équipement 1"
            :subs="[
              'Askar FRA400 + ZWO ASI533MC',
              'Focale effective : 400 mm · FOV 1.6° × 1.6° · 1.9″/px',
            ]"
            chevron
            roomy
            button
          />
          <PhoneRow title="Icône" :lead="telescopeIcon" chevron button />
          <PhoneRow
            title="Col du Donon"
            :subs="['48° 30′ 47″ N · 7° 09′ 54″ E · 727 m']"
            roomy
            button
            chevron
          >
            <template #trail>
              <span @click.stop>
                <PhoneIconButton label="Info initialisation goto"
                  ><AppIcon :svg="telescopeIcon"
                /></PhoneIconButton>
              </span>
            </template>
          </PhoneRow>
          <PhoneRow title="Supprimer" :lead="trashIcon" danger button />
          <PhoneRow title="Deneb (α Cyg)" :number="1" button>
            <template #trail
              ><span class="mob-row-trail--cell mob-status--success"
                ><AppIcon :svg="checkIcon" /></span
            ></template>
          </PhoneRow>
          <PhoneRow title="Désactivée" :subs="['La raison reste lisible']" disabled chevron />
          <PhoneRow
            title="NGC7000_HaOIII.tif"
            :thumb="imageIcon"
            :subs="['Résolution non terminée']"
            status="warn"
            chevron
            button
          />
          <PhoneRow
            title="M42_SeeStarS50.fit"
            :thumb="imageIcon"
            :subs="['À résoudre']"
            warning="Non résolu astrométriquement : données de prise de vue chargées"
            chevron
            button
          />
          <PhoneRow
            title="M45_2024-11-02_RGB.jpg"
            :thumb="imageIcon"
            :subs="['✓ Placée à la main']"
            status="success"
            note="Nom déjà utilisé"
            chevron
            button
          />
          <PhoneRow title="Cygne et Céphée" :subs="['10 oct. 2026 · 6 objets']" chevron button>
            <template #badges><PhoneBadge kind="warn">Date passée</PhoneBadge></template>
          </PhoneRow>
          <PhoneRow
            :subs="['Cette nuit est passée : archivez le plan ou choisissez une autre nuit.']"
          >
            <template #badges><PhoneBadge kind="warn">Date passée</PhoneBadge></template>
            <template #actions>
              <PhoneButton>Archiver</PhoneButton>
              <PhoneButton>Déplacer à ce soir</PhoneButton>
            </template>
          </PhoneRow>
          <PhoneRow
            class="mob-program-row"
            title="Nébuleuse d'Orion"
            :subs="['2h54 · 57 × 180 s']"
            chevron
            button
          >
            <template #start>
              <span class="mob-program-hours m-secondary m-mono"
                ><span>22:33</span><span>01:26</span></span
              >
              <span class="mob-program-bar" style="background: var(--accent-bg)" />
            </template>
            <template #trail><PhoneFilterBadge filter="Ha" /></template>
          </PhoneRow>
          <PhoneCardRow keyword="EXPTIME" value="180." comment="[s] Exposure time" />
          <PhoneCardRow keyword="OBJECT" value="M31" />
          <PhoneCardRow
            keyword="DATE-OBS"
            value="2025-09-14T21:40:12.000"
            comment="UTC start of exposure, a comment long enough to wrap onto a second line"
          />
          <PhoneCardRow
            keyword="HISTORY"
            value="Calibrated, registered and integrated with a long processing description that wraps"
          />
          <PhoneToggleRow v-model="switchOn" title="Interrupteur activé" />
          <PhoneToggleRow v-model="switchOff" title="Interrupteur désactivé" />
          <PhoneToggleRow
            v-model="switchOn"
            title="Ancrage"
            sub="Aimantation à l'objet le plus proche, une ligne longue qui passe à la ligne"
          />
          <PhoneToggleRow :model-value="true" title="Interrupteur bloqué" disabled />
          <PhoneToggleRow
            v-model="switchOn"
            title="Interrupteur avec explication"
            info="Le texte long d'explication."
          />
          <PhoneToggleRow
            v-model="switchOn"
            title="Interrupteur avec icône"
            info="Le texte long d'explication."
            :icon="moonIcon"
          />
          <PhoneToggleRow
            :model-value="false"
            title="Interrupteur avec icône, bloqué"
            info="Pourquoi il est bloqué."
            :icon="moonIcon"
            disabled
          />
          <PhoneTargetRow
            title="Nébuleuse de l'Amérique du Nord"
            designation="NGC7000"
            type-label="Nébuleuse en émission"
            constellation="CYG"
            rating="★★★★★"
            :facts="targetFacts"
          />
          <!-- The variants the alignment check measures: a long name, no badge, a long type next to a long designation,
               a searched designation, no night (no highest point nor score), a star. -->
          <PhoneTargetRow
            title="Nébuleuse de la Tête de Cheval et de la Flamme dans la constellation d'Orion"
            designation="Sh2-277 · Barnard 33 · IC 434"
            type-label="Nébuleuse en émission très étendue"
            constellation="ORI"
            rating="★★★☆☆"
            :facts="targetFacts"
          />
          <PhoneTargetRow
            title="Sans badge"
            designation="M31 · NGC224"
            rating="★★★★★"
            :facts="targetFactsNoNight"
          />
          <!-- Outside the search's criteria: dimmed, one warning badge, then two that wrap with a long designation. -->
          <PhoneTargetRow
            title="Nébuleuse de la Lagune"
            designation="M8"
            type-label="Nébuleuse en émission"
            constellation="SGR"
            rating="★★★★★"
            :facts="targetFacts"
            :warnings="[{ key: 'targets.outside.tooLow', text: 'Trop basse · 19° < 20°' }]"
          />
          <PhoneTargetRow
            title="Nébuleuse de la Rosette"
            designation="NGC2237 · NGC2238 · NGC2239 · NGC2246"
            type-label="Nébuleuse en émission"
            constellation="MON"
            rating="★★★★★"
            :facts="targetFacts"
            :warnings="[
              { key: 'targets.outside.tooBig', text: 'Trop grande pour le champ' },
              { key: 'targets.outside.photographed', text: 'Déjà photographiée' },
            ]"
          />
          <!-- A smart telescope's target shot in mosaic mode: the mosaic badge after the constellation's. -->
          <PhoneTargetRow
            title="Nébuleuse d'Orion"
            designation="M42"
            type-label="Nébuleuse en émission"
            constellation="ORI"
            mosaic="Mosaïque"
            rating="★★★★★"
            :facts="targetFacts"
          />
          <PhoneTargetRow
            title="Véga"
            designation="α LYR"
            constellation="LYR"
            magnitude="Magnitude 0.0"
          />
          <PhoneRow
            title="Un nom de ligne très long qui ne tient pas sur une seule ligne de l'écran du téléphone"
            value="Valeur"
            chevron
            button
            wrap
          />
          <PhoneToggleRow
            v-model="switchOn"
            title="Un libellé d'interrupteur très long qui passe sur deux lignes avec son explication"
            info="Le texte long d'explication."
          />
          <PhoneRow title="Cygne" value="4 / 104" mono button chevron :expanded="false" />
          <PhoneRow title="Andromède" value="3 / 26" mono button chevron :expanded="true" />
          <PhoneObjectRow
            designation="NGC 7000"
            name="Nébuleuse de l'Amérique du Nord"
            photographed
            type-label="Nébuleuse en émission"
            magnitude="Mag 4.0"
            rating="★★★★★"
          />
          <PhoneObjectRow
            designation="NGC 6914"
            :photographed="false"
            type-label="Nébuleuse par réflexion"
            magnitude="Mag 11.0"
            rating="★★★★☆"
          />
          <PhoneObjectRow
            designation="Sh2-313"
            name="Un nom d'objet très long qui ne tient pas sur la ligne"
            photographed
            type-label="Nébuleuse planétaire"
          />
        </IonList>
        <PhoneSliderRow
          v-model="opacity"
          label="Opacité"
          :display="opacity.toFixed(2)"
          :min="0"
          :max="1"
          :step="0.05"
        />
        <PhoneSliderRow
          v-model="opacity"
          label="Un nom de réglage plus long sur sa propre ligne"
          stack
          :display="opacity.toFixed(2)"
          :min="0"
          :max="1"
          :step="0.05"
        />
        <PhoneSliderRow
          v-model="opacity"
          label="Un réglage avec explication"
          info="Le texte long d'explication."
          :display="opacity.toFixed(2)"
          :min="0"
          :max="1"
          :step="0.05"
        />
        <PhoneSliderRow
          v-model="opacity"
          label="Désactivé"
          :min="0"
          :max="1"
          :step="0.05"
          disabled
        />
        <div class="mob-progress-list">
          <PhoneProgressRow title="Messier" value="68 / 110" :percent="62" />
          <PhoneProgressRow title="Lynds (nébuleuses brillantes)" value="12 / 1125" :percent="1" />
          <PhoneProgressRow title="NGC" value="412 / 7842" :percent="5" button label="Ouvrir NGC" />
        </div>
        <PhoneStepperRow
          v-model="steps"
          label="Lignes"
          less-label="Moins de lignes"
          more-label="Plus de lignes"
          :min="1"
        />
        <PhoneStepperRow
          v-model="steps"
          pill
          label="Un nom de compteur assez long pour passer sur deux lignes"
          less-label="Moins"
          more-label="Plus"
          :min="1"
        />

        <PhoneSectionHeader bar>
          Titre avec info
          <template #trail>
            <PhoneInfoButton title="Titre avec info" message="Le texte long d'explication." />
          </template>
        </PhoneSectionHeader>

        <PhoneSectionHeader>Crédits</PhoneSectionHeader>
        <IonList class="mob-list" lines="none">
          <PhoneCredit
            :credit="{
              name: 'Lien et licence liée',
              detail: 'Auteur · source',
              url: 'https://example.org',
              linkText: 'example.org/catalogue',
              license: 'CC BY-SA 4.0',
              licenseUrl: 'https://example.org/licence',
            }"
          />
          <PhoneCredit
            :credit="{ name: 'Licence seule', detail: 'Auteur', license: 'Domaine public' }"
          />
          <PhoneCredit
            :credit="{
              name: 'Lien, licence sans lien et note',
              detail: 'Auteur · version 03/2013',
              url: 'https://example.org',
              linkText: 'example.org',
              license: 'Tous droits réservés',
              note: 'Une note sous la ligne du lien, assez longue pour passer à la ligne suivante.',
            }"
          />
          <PhoneCredit
            :credit="{
              name: 'Un nom très long qui passe à la ligne suivante sur un téléphone étroit',
              detail:
                'Un détail très long : plusieurs sources, séparées par des points, qui passent à la ligne',
              url: 'https://example.org',
              linkText: 'example.org/une/adresse/longue',
            }"
          />
        </IonList>

        <!-- The information line under the context fields (a night without full darkness): icon and wrapping text. -->
        <div class="mob-status-line m-secondary" role="status">
          <AppIcon :svg="moonIcon" cls="mob-icon--sm" /><span
            >Pas de nuit noire : cibles calculées pour les heures les plus sombres
            (23:40–01:20)</span
          >
        </div>
        <PhoneSectionHeader>Puces et badges</PhoneSectionHeader>
        <div
          class="mob-form-row"
          style="display: flex; gap: var(--space-4); flex-wrap: wrap; align-items: center"
        >
          <PhoneChip>Normale</PhoneChip>
          <PhoneChip :pressed="true">Choisie</PhoneChip>
          <PhoneChip compact>Compacte</PhoneChip>
          <PhoneChip compact still>Affichée</PhoneChip>
          <PhoneBadge kind="type">Galaxie</PhoneBadge>
          <PhoneBadge kind="const">Andromède</PhoneBadge>
          <PhoneBadge kind="warn">Date passée</PhoneBadge>
          <PhoneBadge kind="mosaic">Mosaïque recommandée</PhoneBadge>
          <PhoneFilterBadge filter="Ha" />
          <PhoneFilterBadge filter="OIII" />
          <PhoneFilterBadge filter="Antlia 3nm H-Alpha Pro" />
          <PhoneFilterBadge filter="Mon filtre" />
        </div>
        <!-- A photo's objects: two lines of chips to a page, the others on the next pages. -->
        <PhoneChipPager
          :ids="[
            'NGC6888',
            'NGC6910',
            'NGC7000',
            'IC5070',
            'SH2-106',
            'SH2-108',
            'SH2-112',
            'SH2-115',
            'SH2-116',
            'SH2-117',
            'IC1318',
            'NGC6914',
            'LBN331',
            'LDN897',
          ]"
          label="Objets de la photo"
          still
        />
        <!-- Rows mixing plain text and chips: `apps/mobile/scripts/check-baselines.mjs` checks their baselines. -->
        <div class="mob-sheet-header">
          <div class="mob-meta m-secondary" data-baseline-row>
            <span>NGC7000</span>
            <PhoneBadge kind="type">Nébuleuse en émission</PhoneBadge>
            <PhoneBadge kind="const">CYG</PhoneBadge>
          </div>
        </div>
        <div class="mob-sheet-header">
          <div class="mob-meta m-secondary" data-baseline-row>
            <span>M42</span>
            <PhoneBadge kind="type">Nébuleuse</PhoneBadge>
            <PhoneBadge kind="type">Émission</PhoneBadge>
            <PhoneBadge kind="const">ORI</PhoneBadge>
          </div>
        </div>
        <div class="mob-form-row">
          <div class="mob-meta m-secondary" data-baseline-row>
            <span>Texte</span>
            <PhoneChip>Normale</PhoneChip>
            <PhoneChip :pressed="true">Choisie</PhoneChip>
          </div>
        </div>
        <div class="mob-form-row">
          <div class="mob-meta m-secondary" data-baseline-row>
            <span>Texte</span>
            <PhoneChip compact>NGC6888</PhoneChip>
            <PhoneChip compact>IC5070</PhoneChip>
          </div>
        </div>

        <PhoneSectionHeader>Chargement</PhoneSectionHeader>
        <div class="mob-form-row"><PhoneBusy label="Résolution…" /></div>
        <PhoneBusy page />

        <PhoneSectionHeader>Liste réordonnable</PhoneSectionHeader>
        <PhoneReorderList
          :items="order.map((id) => ({ id, handleLabel: `Déplacer ${id}` }))"
          current="b"
          @reorder="order = $event"
        >
          <template #default="{ id }">
            <span class="mob-row-body"
              ><span class="mob-row-title m-body">Entrée {{ id }}</span></span
            >
          </template>
        </PhoneReorderList>

        <PhoneSectionHeader>Étiquettes</PhoneSectionHeader>
        <PhoneRow title="M42_2025-01-12_stack.jpg" :thumb="imageIcon" roomy button>
          <template #below
            ><PhoneTags
              :tags="[
                { kind: 'setup', text: 'Newton 200 + ASI 183' },
                { kind: 'label', text: 'HaRGB' },
                { kind: 'dso', text: 'M42' },
                { kind: 'dso', text: 'M43' },
                { kind: 'dso', text: 'NGC1977' },
                { kind: 'dso', text: 'NGC1973' },
                { kind: 'dso', text: 'NGC1975' },
                { kind: 'dso', text: 'IC434' },
                { kind: 'dso', text: 'Barnard 33' },
              ]"
          /></template>
        </PhoneRow>

        <PhoneSectionHeader>Fenêtres</PhoneSectionHeader>
        <div class="mob-form-row" style="display: flex; gap: var(--space-4); flex-wrap: wrap">
          <PhoneButton @click="sheet = true">Feuille</PhoneButton>
          <PhoneButton @click="dateSheet = true">Calendrier</PhoneButton>
          <PhoneButton @click="progressOpen = true">Progression</PhoneButton>
          <PhoneButton variant="danger" @click="askDelete">Confirmer</PhoneButton>
          <PhoneButton variant="danger" @click="raiseError">Erreur</PhoneButton>
        </div>
        <p class="mob-helper m-secondary" data-testid="answer">{{ answer }}</p>

        <PhoneSectionHeader>État vide</PhoneSectionHeader>
        <div style="--demo-height: 240px; height: var(--demo-height)">
          <PhoneEmptyState
            text="Aucune photo pour l'instant"
            :button-label="t('batch.modalTitle')"
            :button-icon="plusIcon"
          />
        </div>
        <PhoneEmptyState :text="t('display.noLabelsYet')" />
        <PhoneSectionHeader>Cases à cocher, faits, aide, retour</PhoneSectionHeader>
        <IonList class="mob-list" lines="none">
          <PhoneCheckRow v-model="tickOn" title="Cochée" />
          <PhoneCheckRow
            v-model="tickOff"
            title="Décochée"
            :subs="['4.2 MB']"
            :warn="['Avertissement']"
          />
          <PhoneCheckRow :model-value="true" title="Verrouillée" disabled />
          <PhoneCheckRow v-model="tickOn" title="GSO Newton 200/800" :subs="['Avec une corbeille']">
            <template #trail>
              <PhoneIconButton danger label="Supprimer"
                ><AppIcon :svg="trashIcon"
              /></PhoneIconButton>
            </template>
          </PhoneCheckRow>
          <PhoneCheckRow v-model="tickOff" title="Vue renversée, comme dans le viseur polaire">
            <template #trail>
              <PhoneInfoButton title="Vue renversée" message="Visez de jour un objet lointain." />
            </template>
          </PhoneCheckRow>
          <PhoneCheckLeadRow v-model="tickOn" title="Tout sélectionner" indeterminate />
          <PhoneCheckLeadRow
            v-model="tickOff"
            title="Équipement 1 · 2.5° × 1.7°"
            :subs="[`Épinglé sur Galaxie d'Andromède · Angle 24°`]"
            button
          />
          <PhoneCheckLeadRow
            v-model="tickOn"
            title="Nébuleuse de l'Amérique du Nord et du Pélican · Mosaïque, un titre très long"
            :subs="['3×2 · Angle 0°']"
            button
          />
        </IonList>
        <PhoneRadioGroup
          v-model="radioChoice"
          label="Choix"
          :options="[
            { value: 'a', label: 'Première' },
            { value: 'b', label: 'Seconde' },
          ]"
        />
        <!-- Choice rows with a second line (the observatories of Ciel, changer d'observatoire). -->
        <PhoneRadioGroup
          v-model="radioChoice"
          label="Choix avec position"
          :options="[
            {
              value: 'a',
              label: 'Jardin, Strasbourg',
              sub: '48° 34′ 48″ N · 7° 45′ 00″ E · 142 m',
            },
            { value: 'b', label: 'Col du Donon', sub: '48° 30′ 47″ N · 7° 09′ 54″ E · 727 m' },
          ]"
        />
        <!-- The solvers of a photo to add: where each runs, one missing its values, one greyed out with its reason. -->
        <PhoneRadioGroup
          v-model="radioChoice"
          label="Résoudre avec"
          :options="[
            {
              value: 'a',
              label: 'Seiza',
              sub: 'Sur le téléphone',
              subIcon: smartphoneIcon,
              warning: 'Indiquez l’objet cible, la focale et la taille des pixels',
            },
            {
              value: 'b',
              label: 'astrometry.net',
              sub: 'En ligne · envoie la photo',
              subIcon: cloudIcon,
              accent: true,
            },
            {
              value: 'c',
              label: 'astrometry.net',
              sub: 'Déjà en cours sur astrometry.net',
              disabled: true,
            },
            {
              value: 'd',
              label: 'astrometry.net',
              sub: 'Kein API-Schlüssel konfiguriert — in Einstellungen festlegen',
              disabled: true,
            },
          ]"
        >
          <template #title-end
            ><span class="phone-hint-mark" role="img" aria-label="Utilise l’objet cible"
              ><AppIcon :svg="targetIcon" /></span
          ></template>
        </PhoneRadioGroup>
        <!-- A switch with a choice greyed out (Observatoire without an observatory). -->
        <PhoneSegmented
          v-model="segChoice"
          label="Ciel observable"
          :options="[
            { value: 'a', label: 'Directions' },
            { value: 'b', label: 'Région' },
            { value: 'c', label: 'Observatoire', disabled: true },
          ]"
        />
        <PhoneFacts
          :facts="[
            { label: 'Focale', value: '1422 mm' },
            { label: 'Résolution', value: '6248 × 4176 px' },
            { label: 'FOV', value: '57′ × 38′' },
            { label: 'Lune', value: 'Dernier quartier · 50 %', icon: caretIcon },
            {
              label: 'Auteur',
              value: 'Prénom Nom',
              link: { text: 'adresse@example.org', href: 'mailto:adresse@example.org' },
            },
          ]"
        />
        <!-- A fact on a line of its own, short and cut with "…" (a visited photo's author). -->
        <PhoneFacts
          :facts="[
            { label: 'Auteur', value: 'Marie Dupont', line: true },
            { label: 'Gain', value: '100' },
          ]"
        />
        <PhoneFacts
          :facts="[
            {
              label: 'Auteur',
              value: 'Club d\'astronomie amateur des Hautes-Vosges et de la vallée de la Moselle',
              line: true,
            },
            { label: 'Date d\'observation', value: '23 août 2025' },
            { label: 'Exposition totale', value: '6h' },
          ]"
        />
        <!-- A photo's exposures on a full line: the time, then the filter's badge; a filter alone; a long name. -->
        <PhoneFacts
          :facts="[
            { label: 'Exposition totale', value: '3h20' },
            {
              label: 'Intégration',
              value: '',
              exposures: [
                { time: '40 × 300 s', filter: 'Ha' },
                { time: 'N/A × 120 s', filter: 'Antlia 3nm H-Alpha Pro' },
                { time: '183 × N/A', filter: '' },
                { time: '', filter: 'Antlia ALP-T Dual Band 5nm' },
              ],
            },
            { label: 'Gain', value: '100' },
          ]"
        />
        <PhoneHelper>Ligne d'état</PhoneHelper>
        <PhoneHelper class="mob-status--warn">Ligne d'avertissement</PhoneHelper>
        <PhoneHelper small>Ligne d'aide en petit</PhoneHelper>
        <div class="mob-form-row"><PhoneBackButton fallback="/tabs/settings" /></div>
      </div>
      <PhoneFab label="Ajouter" />
    </IonContent>
    <PhoneFooter>
      <PhoneButton size="lg">Annuler</PhoneButton>
      <PhoneButton variant="confirm" size="lg">Valider</PhoneButton>
    </PhoneFooter>
    <PhoneProgressDialog
      :open="progressOpen"
      title="Créer une sauvegarde"
      label="Création de la sauvegarde…"
      :percent="42"
      value="42 %"
      stop-label="Interrompre la sauvegarde"
      @stop="progressOpen = false"
    />
    <PhoneSheet v-model:open="sheet" title="Affichage">
      <PhoneToggleRow v-model="switchOn" title="Afficher les photos" />
      <PhoneSliderRow
        v-model="opacity"
        label="Opacité"
        :display="opacity.toFixed(2)"
        :min="0"
        :max="1"
        :step="0.05"
      />
      <template #footer>
        <PhoneButton size="lg" @click="sheet = false">{{ t('modal.cancel') }}</PhoneButton>
        <PhoneButton variant="confirm" size="lg" @click="sheet = false">{{
          t('modal.validate')
        }}</PhoneButton>
      </template>
    </PhoneSheet>
    <PhoneDateSheet
      v-model:open="dateSheet"
      :value="dateValue"
      title="Nuit"
      @pick="dateValue = $event"
    />
  </IonPage>
</template>
