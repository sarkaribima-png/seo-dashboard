// What a public answer to a Google review may not say. Plain word lists, used on every draft (ours or the tool's) and again before it is handed in.
export type ReplyProblem = { stop: boolean; text: string };
const CONFIRMS = [/\b(your|the)\s+(recent\s+|last\s+|first\s+)?(visit|appointment|treatment|surgery|procedure|consultation|operation|diagnosis|recovery|results?|session|therapy|medication|condition|medical records?|case)\b/i,
  /\b(as|being|having|had)\s+(you\s+)?(as\s+)?(a|our)\s+(valued\s+)?(patient|client)\b/i, /\bour\s+(valued\s+|dear\s+)?patients?\s+like\s+you\b/i, /\b(treat(ed|ing)?|operat(ed|ing)\s+on|car(ed|ing)\s+for|look(ed|ing)\s+after|examin(ed|ing)|diagnos(ed|ing)|see(n|ing)?)\s+you\b/i,
  /\byou\s+(visited|came\s+(in|to)|were\s+(treated|seen|admitted|with\s+us)|had\s+(your|a)\s+(surgery|procedure|treatment))\b/i, /\b(visiting|choosing|trusting)\s+(us|our|dr\.?)\b/i, /\bwhen\s+you\s+(were|came|visited)\b/i];
const INCENTIVE = /\b(discount|voucher|coupon|gift\s*card|cash\s*back|reward|freebie|\d+\s*%\s*off|free\s+(consultation|session|visit|treatment|service|product|item|meal|gift)|complimentary)\b/i;
export function replyProblems(text: string, medical: boolean): ReplyProblem[] {
  const out: ReplyProblem[] = [];
  if (INCENTIVE.test(text)) out.push({ stop: true, text: "It offers something of value (a discount, voucher, gift or free service). Google does not allow this in connection with reviews." });
  if (medical && CONFIRMS.some(r => r.test(text))) out.push({ stop: true, text: "It can be read as confirming that this person was a patient. In a public answer, speak about your practice in general and invite the person to contact you privately." });
  return out;
}
