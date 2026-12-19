import type { TFunction } from 'i18next';
import { errorMessage } from '@/lib/utils/errors';
import type { SimBriefErrorCode } from '@/types/simbrief';

const CODES: ReadonlySet<string> = new Set<SimBriefErrorCode>([
  'invalid_user',
  'unknown_user',
  'no_plan',
  'bad_response',
  'network',
  'not_signed_in',
]);

/**
 * The sentence shown under "Failed to fetch flight plan": the translated reason when the
 * error carries a SimBrief code, otherwise the error's own message.
 */
export function describeSimbriefError(error: unknown, t: TFunction): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && CODES.has(code)) return t(`simbrief.errors.${code}`);
  // SimBrief's own reason (unknown aircraft type, no route found) is the useful part.
  if (code === 'generate_failed') {
    return t('simbrief.errors.generate_failed', { reason: errorMessage(error) });
  }
  return errorMessage(error);
}
