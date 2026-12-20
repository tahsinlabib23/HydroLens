import { escapeHTML } from '../../utils/format.ts';

const bnDigits = (t: string) => t.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
// Why a bank-risk strip is flagged: the 1-2 model features that push it furthest above a typical bank
// (exact logit contributions from scripts/build_bank_risk_strips.py, property risk_reasons).
export function bankRiskReasonsHTML(p: any, lang: 'en' | 'bn' = 'en'): string {
  const reasons: { key: string }[] = Array.isArray(p?.risk_reasons) ? p.risk_reasons : [];
  if (!Array.isArray(p?.risk_reasons) || p?.p_retreat_gt50m_pct == null) return '';
  const bn = lang === 'bn';
  const num = (v: unknown) => {
    const t = String(Math.round(Number(v) || 0));
    return bn ? bnDigits(t) : t;
  };
  const text: Record<string, () => string> = {
    unet: () => bn
      ? `ছবি-মডেল: এই পাড়ের পেছনের জমি নদীতে পরিণত হওয়ার সম্ভাবনা বেশি (${num((p.unet_strip_probability ?? 0) * 100)}%)`
      : `Image model: land behind this bank is likely to become river (${num((p.unet_strip_probability ?? 0) * 100)}%)`,
    mean_move: () => bn
      ? `এই পাড় প্রতি বছর অনেক সরে (গড়ে বছরে প্রায় ${num(p.mean_yearly_move_m)} মিটার)`
      : `This bank moves a lot from year to year (about ${num(p.mean_yearly_move_m)} m a year on average)`,
    span: () => bn
      ? `গত ৪ বছরে ${num(p.recent_span_m)} মিটার সরেছে, এখনো সক্রিয়`
      : `Moved ${num(p.recent_span_m)} m over the last 4 years, so it is still active`,
    char: () => bn
      ? 'চরের কিনারা: চর মূল পাড়ের চেয়ে বেশি সরে'
      : 'Edge of a char (sand island): these shift more than mainland banks',
    braided: () => bn ? 'বিনুনি নদী: একাধিক ধারা' : 'Braided river: several channels',
  };
  const items = reasons.map((r) => text[r.key]?.()).filter(Boolean) as string[];
  const head = bn ? 'কেন চিহ্নিত' : 'Why flagged';
  if (!items.length) {
    return `<small>${head}: ${bn ? 'কোনো একটি কারণ সাধারণ পাড়ের চেয়ে বেশি নয়' : 'no single factor stands out above a typical bank'}</small><br>`;
  }
  return `${head}:<ul style="margin:2px 0 4px 16px;padding:0">${items.map((t) => `<li>${escapeHTML(t)}</li>`).join('')}</ul>`;
}
