// Weighted category signals for uploaded and pasted listings. A category is
// chosen when one clearly leads; otherwise the result is empty and the caller
// decides what to do. Signal table adapted from BNDRBOTS/qrresets (4c7cde4).

import { textForMatching } from "./paste-cleanup.mjs";

export const MIN_SCORE = 8;
export const MARGIN = 3;

// [pattern, weight, label]; weights add up per category.
export const CATEGORY_SIGNALS = {
  "child-abduction": [
    [/missing (child|children|kids?)/i, 9, "missing children language"],
    [/family abduction|child abduction|parental abduction|international abduction/i, 10, "abduction language"],
    [/custodial interference|custody interference/i, 10, "custodial interference"],
    [/kidnapp/i, 8, "kidnapping language"],
    [/child exploitation|child trafficking/i, 9, "child exploitation language"],
    [/amber alert/i, 9, "amber alert"],
    [/national center for missing/i, 10, "missing-children clearinghouse"],
    [/wrongful (taking|removal|concealment)/i, 9, "wrongful taking/retention"],
    [/left[- ]behind parent/i, 8, "left-behind parent"],
  ],
  "victim-rights-compensation": [
    [/victim(?:'s|s'|s)? rights/i, 9, "victim rights language"],
    [/victim(?:'s|s'|s)? compensation/i, 9, "victim compensation language"],
    [/crime victim(?:'s|s'|s)? (fund|board|compensation|assistance)/i, 9, "crime-victim fund language"],
    [/\bvoca\b/i, 6, "VOCA program"],
    [/\bvawa\b/i, 7, "VAWA program"],
    [/victim assistance/i, 6, "victim assistance language"],
  ],
  "victim-linked-programs": [
    [/victim[- ]linked/i, 9, "victim-linked language"],
    [/(medical|dental|mental health)[^.]{0,60}victim/i, 7, "victim-focused medical program"],
    [/criminal justice[^.]{0,40}(victim|compensation)/i, 6, "criminal-justice victim program"],
    [/victim[^.]{0,40}(reimburse|comprehensive|treatment)/i, 6, "victim treatment program"],
  ],
  "domestic-violence-family-violence": [
    [/domestic (violence|abuse)/i, 9, "domestic violence language"],
    [/family violence/i, 8, "family violence language"],
    [/\bdv[- ]?hotline\b|\bdv[- ]lap\b|safedvs|dvstop/i, 9, "DV hotline/program name"],
    [/battered/i, 8, "battered language"],
    [/sexual (assault|violence)/i, 6, "sexual assault language"],
    [/child abuse/i, 8, "child abuse language"],
    [/child crisis/i, 6, "child crisis language"],
    [/abuse hotline/i, 5, "abuse hotline language"],
    [/intimate partner/i, 6, "intimate partner language"],
    [/women'?s shelter|shelter for (abused )?women|fleeing (domestic )?(abuse|violence)/i, 9, "shelter for people fleeing abuse"],
    [/\bshelter\b/i, 3, "shelter (weak signal)"],
  ],
  "family-advocacy-trauma-recovery": [
    [/trauma[- ]informed|trauma recovery/i, 7, "trauma language"],
    [/family advocacy/i, 8, "family advocacy language"],
    [/advocacy cent(?:er|re)/i, 6, "advocacy center"],
    [/peer support/i, 5, "peer support"],
    [/survivor support/i, 5, "survivor support"],
    [/healing cent(?:er|re)/i, 5, "healing center"],
    [/recovery (cent(?:er|re)|program|services)/i, 5, "recovery program"],
  ],
  "protective-parent-family-court": [
    [/protective (parent|parents|mom|moms|dad|dads)/i, 10, "protective-parent language"],
    [/family court/i, 10, "family court language"],
    [/center for judicial excellence|judicial excellence/i, 8, "judicial-excellence advocacy"],
    [/false (allegations|accusations)/i, 7, "false-allegations language"],
  ],
  "gaslighting-darvo-institutional-betrayal": [
    [/gaslighting/i, 10, "gaslighting language"],
    [/\bdarvo\b/i, 10, "DARVO language"],
    [/institutional betrayal/i, 10, "institutional betrayal language"],
    [/coercive control/i, 8, "coercive control language"],
    [/medical gaslighting/i, 10, "medical gaslighting language"],
    [/betrayal trauma/i, 7, "betrayal trauma language"],
  ],
  "parental-alienation-fathers-rights": [
    [/parental alienation/i, 10, "parental alienation language"],
    [/father(?:'s|s'|s)?\s*rights/i, 9, "fathers' rights language"],
    [/equal parenting/i, 7, "equal parenting language"],
    [/\bdads?\b[^.]{0,20}rights/i, 6, "dads' rights language"],
  ],
  "legal-aid-court-access": [
    [/legal aid/i, 9, "legal aid language"],
    [/court access/i, 8, "court access language"],
    [/pro bono/i, 5, "pro bono (financing attribute)"],
    [/legal services/i, 4, "legal services language"],
    [/self[- ]help[^.]{0,20}(court|legal)/i, 6, "self-help court program"],
    [/law library/i, 6, "law library"],
    [/access to justice/i, 5, "access to justice language"],
  ],
  "attorneys-firms": [
    [/law firm|law office/i, 8, "law firm/office language"],
    [/\battorney(?!s?[- ]general\b)/i, 8, "attorney language"],
    [/\blawyer/i, 6, "lawyer language"],
    [/\bpllc\b|\bplc\b/i, 6, "professional-corporation suffix"],
    [/law group/i, 7, "law group language"],
    [/family law/i, 5, "family law practice"],
    [/\blegal\b/i, 2, "legal (weak signal)"],
  ],
  "disability-medical-advocacy": [
    [/disabilit/i, 5, "disability language"],
    [/disabled/i, 5, "disabled language"],
    [/centers? for independent living|independent living council/i, 8, "center for independent living"],
    [/independent living/i, 4, "independent living language"],
    [/mental health/i, 5, "mental health language"],
    [/behavioral (health|medical)/i, 6, "behavioral health language"],
    [/medicare/i, 6, "Medicare language"],
    [/medicaid/i, 6, "Medicaid language"],
    [/health[- ]?insurance/i, 5, "health insurance language"],
    [/patient (assistance|advocacy)/i, 6, "patient assistance/advocacy"],
    [/co-?pay (savings|assistance)/i, 7, "co-pay assistance program"],
    [/copayments?|copays?/i, 7, "copay language"],
    [/\bpatients?\b/i, 4, "patient language"],
    [/alcoholics anonymous/i, 8, "Alcoholics Anonymous"],
    [/substance (use|abuse)|addiction/i, 4, "substance-use language"],
    [/accelerator/i, 4, "accelerator language"],
    [/long[- ]term care/i, 5, "long-term care language"],
    [/end[- ]of[- ]life/i, 4, "end-of-life care language"],
    [/\bmedical\b/i, 3, "medical (weak signal)"],
  ],
  "lyme-co-infections": [
    [/\blyme\b/i, 12, "Lyme language"],
    [/babesia|bartonella|ehrlichia|borrelia/i, 12, "co-infection organism"],
    [/co-?infections?/i, 9, "co-infection language"],
  ],
  "housing-financial-aid": [
    [/housing/i, 8, "housing language"],
    [/rental assistance|emergency rent/i, 10, "rental assistance language"],
    [/utility (assistance|shutoff|shut-off|bill)/i, 9, "utility assistance language"],
    [/financial (aid|assistance|help)/i, 8, "financial aid language"],
    [/food (assistance|bank|pantry|insecurity)/i, 9, "food assistance language"],
    [/homeless/i, 8, "homelessness language"],
    [/independent living grant/i, 10, "independent living grant"],
    [/\bgrant/i, 3, "grant (weak signal)"],
  ],
};

/** @returns {{ slug: string, reasons: { category: string, weight: number, label: string }[] }} */
export function classifyCategory(text) {
  const source = textForMatching(text);
  const ranked = Object.entries(CATEGORY_SIGNALS)
    .map(([category, signals]) => {
      const reasons = signals
        .filter(([pattern]) => pattern.test(source))
        .map(([, weight, label]) => ({ category, weight, label }));
      return { category, reasons, score: reasons.reduce((sum, reason) => sum + reason.weight, 0) };
    })
    .sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (best.score < MIN_SCORE || best.score - second.score < MARGIN) return { slug: "", reasons: [] };
  return { slug: best.category, reasons: best.reasons };
}
