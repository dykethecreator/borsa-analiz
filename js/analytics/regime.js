// Rule-based market regime classifier. First matching rule wins; every result carries the
// measurements that triggered it, so the label is never a black box.

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

/**
 * @param m metrics: { price, sma50, sma200, adx, rsi, hvPct, bbwPct, volRatio, ddFrom52wHigh (negative %), plusDI, minusDI }
 * @returns { key, label, tone: 'pos'|'neg'|'warn'|'neutral', reasons: string[], tags: string[] }
 */
export function classifyRegime(m) {
  const tags = [];
  if (Number.isFinite(m.rsi) && m.rsi >= 70) tags.push('aşırı alım');
  if (Number.isFinite(m.rsi) && m.rsi <= 30) tags.push('aşırı satım');
  if (Number.isFinite(m.volRatio) && m.volRatio >= 2) tags.push('hacim patlaması');

  const has = (...xs) => xs.every(Number.isFinite);

  if (has(m.ddFrom52wHigh, m.hvPct) && m.ddFrom52wHigh <= -20 && m.hvPct >= 80) {
    return {
      key: 'drawdown', label: 'Yüksek oynaklıkla düşüş', tone: 'neg', tags,
      reasons: [`52h zirveden %${fmt(-m.ddFrom52wHigh)} aşağıda`, `HV20 yüzdeliği ${fmt(m.hvPct, 0)} (≥80)`],
    };
  }

  if (has(m.bbwPct) && m.bbwPct <= 20) {
    const breakout = has(m.volRatio) && m.volRatio >= 2;
    return {
      key: breakout ? 'breakout' : 'squeeze',
      label: breakout ? 'Sıkışmadan kırılım' : 'Sıkışma (kırılım öncesi)',
      tone: 'warn', tags,
      reasons: [`Bollinger bant genişliği 1y yüzdeliği ${fmt(m.bbwPct, 0)} (≤20)`,
        ...(breakout ? [`Hacim ortalamanın ${fmt(m.volRatio)} katı`] : [])],
    };
  }

  if (has(m.adx, m.price, m.sma50, m.sma200) && m.adx >= 25) {
    if (m.price > m.sma50 && m.sma50 > m.sma200) {
      return {
        key: 'uptrend', label: 'Yükseliş trendi', tone: 'pos', tags,
        reasons: [`ADX ${fmt(m.adx)} (≥25)`, 'Fiyat > SMA50 > SMA200'],
      };
    }
    if (m.price < m.sma50 && m.sma50 < m.sma200) {
      return {
        key: 'downtrend', label: 'Düşüş trendi', tone: 'neg', tags,
        reasons: [`ADX ${fmt(m.adx)} (≥25)`, 'Fiyat < SMA50 < SMA200'],
      };
    }
  }

  if (has(m.adx) && m.adx < 20) {
    return {
      key: 'meanrev', label: 'Yatay / ortalamaya dönüş', tone: 'neutral', tags,
      reasons: [`ADX ${fmt(m.adx)} (<20): belirgin trend yok`,
        ...(has(m.rsi) ? [`RSI ${fmt(m.rsi)}`] : [])],
    };
  }

  return {
    key: 'transition', label: 'Kararsız / geçiş', tone: 'neutral', tags,
    reasons: [has(m.adx) ? `ADX ${fmt(m.adx)}` : 'Yetersiz veri',
      ...(has(m.price, m.sma50, m.sma200) ? [`Fiyat ${m.price > m.sma200 ? '>' : '<'} SMA200, SMA50 ${m.sma50 > m.sma200 ? '>' : '<'} SMA200`] : [])],
  };
}
