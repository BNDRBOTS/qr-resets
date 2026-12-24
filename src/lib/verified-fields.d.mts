export interface VerifiedFields {
  website: string;
  phone: string;
  email: string;
  address: string;
  description: string;
  acronym: string;
}
export function supportedSentences(claim: unknown, pageText: string): string;
export function verifiedFields(raw: unknown, source?: Record<string, unknown>): VerifiedFields;
export const OMITTABLE_ISSUES: Set<string>;
