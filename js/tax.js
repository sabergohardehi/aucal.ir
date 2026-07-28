/**
 * Iran gold tax & realistic fee model (1404)
 */

export const TAX_RATES = {
  vat: 0.10,
  platformFee: 0.005,
  sellSpread: 0.02,
  capitalGains: { under1Year: 0.30, oneToTwoYears: 0.20, overTwoYears: 0.10 },
  annualExemptionGrams: 200,
};

export const DEFAULT_EXPENSES = {
  makingChargePercent: 7,
  dealerProfitPercent: 7,
  commissionPercent: 0,
  platformFeePercent: 0.5,
  sellSpreadPercent: 2,
};

export const PRODUCT_TYPES = {
  melted: {
    id: 'melted',
    label: 'آب‌شده',
    vatOnGold: false,
    hasMaking: false,
    hasPlatformFee: true,
    cgtOnSell: true,
  },
  jewelry: {
    id: 'jewelry',
    label: 'زینتی',
    vatOnGold: false,
    hasMaking: true,
    hasPlatformFee: false,
    cgtOnSell: true,
  },
  coin: {
    id: 'coin',
    label: 'سکه',
    vatOnGold: false,
    hasMaking: false,
    hasPlatformFee: false,
    cgtOnSell: true,
  },
};

export function calcTransaction({
  mode = 'buy',
  productType = 'melted',
  weightGrams = 0,
  pricePerGram18 = 0,
  coinUnitPrice = 0,
  coinCount = 0,
  expenses = DEFAULT_EXPENSES,
  taxRates = null,
  holdingYears = 1,
  purchaseCost = 0,
}) {
  const rates = {
    vat: (taxRates?.vatPercent ?? TAX_RATES.vat * 100) / 100,
    capitalGains: {
      under1Year: (taxRates?.cgtUnder1YearPercent ?? TAX_RATES.capitalGains.under1Year * 100) / 100,
      oneToTwoYears: (taxRates?.cgt1To2YearsPercent ?? TAX_RATES.capitalGains.oneToTwoYears * 100) / 100,
      overTwoYears: (taxRates?.cgtOver2YearsPercent ?? TAX_RATES.capitalGains.overTwoYears * 100) / 100,
    },
    annualExemptionGrams: taxRates?.annualExemptionGrams ?? TAX_RATES.annualExemptionGrams,
  };

  const product = PRODUCT_TYPES[productType] || PRODUCT_TYPES.melted;
  const lines = [];

  let goldBase = 0;
  if (productType === 'coin' && coinUnitPrice > 0) {
    goldBase = coinUnitPrice * coinCount;
    lines.push({ key: 'coin', label: `قیمت ${coinCount} سکه`, amount: goldBase, type: 'base' });
  } else {
    goldBase = weightGrams * pricePerGram18;
    lines.push({ key: 'gold', label: `ارزش طلا (${weightGrams.toFixed(2)} گرم)`, amount: goldBase, type: 'base' });
  }

  let making = 0;
  let commission = 0;
  let profit = 0;
  let vat = 0;
  let platformFee = 0;
  let sellDiscount = 0;
  let cgt = 0;

  if (mode === 'buy') {
    if (product.hasMaking) {
      making = goldBase * (expenses.makingChargePercent / 100);
      commission = goldBase * (expenses.commissionPercent / 100);
      profit = goldBase * (expenses.dealerProfitPercent / 100);
      const taxable = making + commission + profit;
      vat = taxable * rates.vat;
      lines.push({ key: 'making', label: `اجرت ساخت (${expenses.makingChargePercent}٪)`, amount: making, type: 'fee' });
      if (commission) lines.push({ key: 'commission', label: `حق‌العمل (${expenses.commissionPercent}٪)`, amount: commission, type: 'fee' });
      lines.push({ key: 'profit', label: `سود فروشنده (${expenses.dealerProfitPercent}٪)`, amount: profit, type: 'fee' });
      lines.push({ key: 'vat', label: 'مالیات ارزش افزوده (۱۰٪)', amount: vat, type: 'tax' });
    } else if (product.hasPlatformFee) {
      platformFee = goldBase * (expenses.platformFeePercent / 100);
      lines.push({ key: 'platform', label: `کارمزد پلتفرم (${expenses.platformFeePercent}٪)`, amount: platformFee, type: 'fee' });
      lines.push({ key: 'vat-exempt', label: 'مالیات بر اصل طلا', amount: 0, type: 'exempt', note: 'معاف' });
    } else {
      lines.push({ key: 'vat-exempt', label: 'مالیات ارزش افزوده', amount: 0, type: 'exempt', note: 'معاف (سکه)' });
    }
  } else {
    sellDiscount = goldBase * (expenses.sellSpreadPercent / 100);
    lines.push({ key: 'spread', label: `کسر فروش به طلافروشی (${expenses.sellSpreadPercent}٪)`, amount: -sellDiscount, type: 'fee' });

    const sellProceeds = goldBase - sellDiscount;
    const costBasis = purchaseCost || goldBase * 0.85;
    const gain = Math.max(0, sellProceeds - costBasis);

    if (product.cgtOnSell && gain > 0) {
      let rate;
      if (holdingYears < 1) rate = rates.capitalGains.under1Year;
      else if (holdingYears < 2) rate = rates.capitalGains.oneToTwoYears;
      else rate = rates.capitalGains.overTwoYears;
      cgt = gain * rate;
      lines.push({ key: 'cgt', label: `مالیات عایدی سرمایه (${rate * 100}٪)`, amount: cgt, type: 'tax' });
    }

    if (weightGrams <= rates.annualExemptionGrams && productType !== 'coin') {
      lines.push({ key: 'exempt', label: 'معافیت فروش', amount: 0, type: 'exempt', note: `تا ${rates.annualExemptionGrams} گرم/سال` });
    }
  }

  const fees = making + commission + profit + vat + platformFee;
  const total = mode === 'buy'
    ? goldBase + fees
    : goldBase - sellDiscount - cgt;

  return {
    goldBase,
    making,
    commission,
    profit,
    vat,
    platformFee,
    sellDiscount,
    cgt,
    fees,
    total: Math.max(0, total),
    lines,
    netPerGram: weightGrams > 0 ? total / weightGrams : 0,
  };
}

export function formatToman(rialAmount) {
  return Math.round(rialAmount / 10).toLocaleString('fa-IR');
}

export function formatRial(rialAmount, asToman = true) {
  return asToman ? formatToman(rialAmount) : Math.round(rialAmount).toLocaleString('fa-IR');
}

export function tomanToRial(toman) {
  return toman * 10;
}

export function rialToToman(rial) {
  return rial / 10;
}