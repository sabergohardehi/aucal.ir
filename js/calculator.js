/** Iranian gold unit conversions */

export const MESGHAL_GRAMS = 4.6083;
export const GRAM_18K_DIVISOR = 41.47;
export const GRAM_24K_DIVISOR = 31.1035;

export function ounceToGram18(ounceUsd, usdRial) {
  return (ounceUsd * usdRial) / GRAM_18K_DIVISOR;
}

export function ounceToGram24(ounceUsd, usdRial) {
  return (ounceUsd * usdRial) / GRAM_24K_DIVISOR;
}

export function mesghalToGrams(mesghal) {
  return mesghal * MESGHAL_GRAMS;
}

export function gramsToMesghal(grams) {
  return grams / MESGHAL_GRAMS;
}

export function rialToGrams(rial, pricePerGramRial) {
  if (!pricePerGramRial) return 0;
  return rial / pricePerGramRial;
}

export function gramsToRial(grams, pricePerGramRial) {
  return grams * pricePerGramRial;
}

export function gramsToMilli(grams) {
  return grams * 1000;
}

export const COIN_TYPES = {
  emami: { symbol: 'IR_COIN_EMAMI', label: 'امامی', weight: 8.133 },
  bahar: { symbol: 'IR_COIN_BAHAR', label: 'بهار آزادی', weight: 8.133 },
  half: { symbol: 'IR_COIN_HALF', label: 'نیم', weight: 4.066 },
  quarter: { symbol: 'IR_COIN_QUARTER', label: 'ربع', weight: 2.033 },
  oneGram: { symbol: 'IR_COIN_1G', label: 'یک گرمی', weight: 1 },
};