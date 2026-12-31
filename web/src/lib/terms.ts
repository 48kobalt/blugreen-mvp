import { config } from './config';

// LGL-01: the Disclaimer and terms. The version must match the API's (api/src/lib/terms.ts), which
// adds the environment: Dev accepts "2026-12-draft-2-dev", Prod "2026-12-draft-2".
// PLACEHOLDER: draft wording pending review by BluGreen's attorney.
export const TERMS_DATE = 'December 2026';

/** Any labeled environment other than Prod is a test site (Dev today). */
export const isTestSite = !!config.envLabel && config.envLabel.toLowerCase() !== 'prod';

/** Pain or injury words: a coach answer about them gets a fixed "see a doctor" line (LGL-01). */
const HEALTH = /\b(pain\w*|hurts?|hurting|injur\w*|sore\w*|aches?|aching|swell\w*|swollen|numb\w*|tingl\w*|sprain\w*|strain(ed|s)?|tendin\w*|tendon\w*|blisters?|discomfort|arthritis|cramp\w*|dizz\w*)\b/i;

export function mentionsHealth(...texts: (string | undefined)[]): boolean {
  return texts.some((t) => !!t && HEALTH.test(t));
}
