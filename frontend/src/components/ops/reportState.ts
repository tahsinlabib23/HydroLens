import { say } from '../../i18n/localise.ts';

/** What the officials have said about a field report, in words. */
export function reportState(status: string): string {
  const words: Record<string, string> = {
    pending_review: say('not checked yet', 'এখনো যাচাই হয়নি'),
    field_verified: say('confirmed on the ground', 'মাঠে নিশ্চিত'),
    not_verified: say('not confirmed', 'নিশ্চিত হয়নি'),
    duplicate: say('reported before', 'আগেও জানানো হয়েছে'),
  };
  return words[status] ?? status.replaceAll('_', ' ');
}
