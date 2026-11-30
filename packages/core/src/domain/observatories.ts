// Observatory API shapes: a named observing site.
import type { HorizonProfile } from '../horizon-io';

/** The eye height above the ground a new observatory starts with, in metres. */
export const DEFAULT_OBSERVATORY_EYE_HEIGHT_M = 1.7;

export interface ObservatoryData {
  id: string;
  name: string;
  /** Latitude, degrees north (-90..90). */
  lat: number;
  /** Longitude, degrees east (-180..180). */
  lon: number;
  /** Ground elevation in metres, or null while it is not known yet. */
  elevationM: number | null;
  /** True when the user typed the elevation: a change of position no longer recomputes it. */
  elevationManual: boolean;
  /** Height of the observer's eyes above the ground, in metres (used for the terrain horizon). */
  eyeHeightM: number;
  /** The sky region visible from this site, or null for the whole sky. */
  skyRegionId: string | null;
  /** The site's time zone (`Europe/Paris`), or null to use the device's. */
  timeZone: string | null;
  /**
   * The site's terrain horizon, computed or imported, or null when it has none. It is cleared when the site moves or
   * its eye height changes, since it no longer matches.
   */
  horizon: HorizonProfile | null;
  position: number;
}

/** What a caller sends to create an observatory. */
export interface ObservatoryInput {
  name: string;
  lat: number;
  lon: number;
  elevationM?: number | null;
  elevationManual?: boolean;
  eyeHeightM?: number;
  skyRegionId?: string | null;
  timeZone?: string | null;
  horizon?: HorizonProfile | null;
}

/** What a caller sends to change an observatory; a field that is absent is left alone. */
export type ObservatoryChanges = Partial<ObservatoryInput> & { position?: number };
