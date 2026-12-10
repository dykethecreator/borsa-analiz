# Borsa Analiz PWA — Mimari, Veri Hattı ve Matematik Spesifikasyonu

Kişisel, ticari olmayan, tamamen istemci taraflı bir PWA. GitHub Pages'ten sunulur, Android Chrome'da
"Ana ekrana ekle" ile uygulama gibi açılır. Sunucu yok; tüm durum telefonun `localStorage`'ında.

> Bu uygulama bir analiz aracıdır; yatırım tavsiyesi vermez. İstatistiksel bantlar geçmiş oynaklığa
> dayanır ve geleceği garanti etmez.

---

## 1. Katmanlar

```
┌──────────────────────── UI (js/app.js, js/ui/*) ─────────────────────────┐
│ İzleme listesi · Detay (grafik, koni, rejim) · What-If · Portföy · Ayarlar│
└───────────────▲───────────────────────────────────────▲──────────────────┘
                │ olaylar (update / error)               │ okuma/yazma
┌───────────────┴──────────── DataEngine ────────┐ ┌─────┴──── Store ─────────┐
│ stale-while-revalidate · sağlayıcı zinciri     │ │ watchlist · ayarlar ·    │
│ eşzamanlılık kuyruğu · alarm kontrolü          │ │ notlar · alarmlar ·      │
└───────┬───────────────┬──────────────┬─────────┘ │ JSON yedek/geri yükleme  │
        │               │              │           └──────────────────────────┘
┌───────▼──────┐ ┌──────▼───────┐ ┌────▼────────┐
│ Cache (TTL)  │ │ net.js       │ │ providers/* │  yahoo · twelvedata ·
│ localStorage │ │ timeout,retry│ │ normalize → │  alphavantage · finnhub
│ LRU tahliye  │ │ token bucket │ │ ortak model │
└──────────────┘ │ cooldown     │ └─────────────┘
                 └──────────────┘
Analitik (Modül 2, saf fonksiyonlar): js/analytics/{indicators,volatility,regime,correlation,whatif}.js
```

Derleme adımı yok: düz ES modülleri (`<script type="module">`). Grafik kütüphanesi (Modül 3)
CDN'den yüklenir; yüklenemezse kendi SVG çizimimize düşer.

## 2. Ortak veri modeli

Her sağlayıcı kendi yanıtını bu biçime çevirir; üst katmanlar sağlayıcıyı bilmez.

```js
Instrument = { symbol: 'THYAO', market: 'BIST' | 'US' }      // kanonik kimlik, id = 'BIST:THYAO'

Quote  = { price, prevClose, change, changePct, dayHigh, dayLow, volume,
           currency, name, exchange, time /* ms */, w52High, w52Low }

Series = { interval: '1d' | '5m', candles: [{ t /* ms */, o, h, l, c, v }] }  // eskiden yeniye

Snapshot = { id, quote, series, news: [{ title, url, publisher, time }],
             provider, fetchedAt, stale, errors: [{ provider, message }] }
```

Doğrulama: mumlarda `null` satırlar atılır, `h >= max(o,c)` ve `l <= min(o,c)` zorlanır, fiyatlar sonlu
ve pozitif olmalı. Boş seri = sağlayıcı başarısız sayılır ve sıradakine geçilir.

## 3. Canlı veri hattı

### 3.1 CORS gerçekliği (2026-12-10 itibarıyla test edildi)

| Sağlayıcı | CORS | Anahtar | BIST | ABD | Mum | Haber | Ücretsiz limit |
|---|---|---|---|---|---|---|---|
| Yahoo (chart v8, search v1) | **Yok** → proxy şart | Yok | ✔ (`.IS`) | ✔ | 2y günlük + 5dk gün içi | ✔ | gayriresmî, makul |
| Twelve Data | ✔ | Ücretsiz | Listede (plana bağlı) | ✔ | ✔ | ✘ | 8 istek/dk, 800/gün |
| Alpha Vantage | ✔ | Ücretsiz | ✘ | ✔ | 100 gün | ✘ | 25 istek/gün |
| Finnhub | ✔ | Ücretsiz | ✘ | ✔ (yalnız fiyat) | ✘ (ücretli) | ✔ | 60 istek/dk |
| corsproxy.io / allorigins | ✔ | Yok | Yahoo üzerinden | | | | Güvenilmez (testte ikisi de düştü) |

**Sonuç:** Birincil yol Yahoo + **kendi ücretsiz Cloudflare Worker proxy'n**
(`worker/yahoo-proxy.js`, günde 100.000 istek ücretsiz). Worker yalnızca Yahoo'nun iki yolunu
(`/v8/finance/chart/`, `/v1/finance/search`) iletir, böylece açık proxy olarak kötüye kullanılamaz.
İsteğe bağlı `ALLOWED_ORIGIN` ile yalnız senin GitHub Pages adresine yanıt verir.

### 3.2 Sağlayıcı zinciri ve yedekleme

Varsayılan sıra (Ayarlar'dan değiştirilebilir):
`yahoo(proxy) → twelvedata → alphavantage → finnhub(yalnız fiyat) → yahoo(halka açık proxy)`.

Bir sağlayıcı şu durumda atlanır: piyasayı desteklemiyor, anahtarı girilmemiş, cooldown'da ya da günlük
kotası dolmuş. Hata türleri:

- **Ağ hatası / 5xx / zaman aşımı (10 sn):** 1 kez 600 ms sonra tekrar, sonra sıradaki sağlayıcı.
- **429 / kota mesajı:** sağlayıcı `Retry-After` (yoksa 60 sn; Alpha Vantage için gün sonuna kadar)
  boyunca soğumaya alınır.
- **4xx / sembol bulunamadı:** tekrar denenmez, sıradakine geçilir.
- **Hepsi başarısız:** önbellekteki son anlık görüntü `stale: true` ile gösterilir, hata listesi ekranda.

Yalnız fiyat veren sağlayıcı (Finnhub) başarılı olursa, fiyat önbellekteki seriyle birleştirilir.

### 3.3 Hız sınırı koruması

- Sağlayıcı başına **token bucket** (Twelve Data 8/dk, Finnhub 50/dk, Alpha Vantage 5/dk + 25/gün sayacı,
  Yahoo 30/dk). Kova boşsa istek kuyrukta bekler (en fazla 20 sn), sonra sıradaki sağlayıcıya geçilir.
- Global eşzamanlılık: aynı anda en fazla 3 istek.
- Alpha Vantage günlük sayacı `localStorage`'da tarih anahtarıyla tutulur.

### 3.4 Önbellek ve "her açılışta güncel"

`stale-while-revalidate`:
1. Açılışta önbellekteki anlık görüntüler **anında** çizilir (çevrimdışıyken de).
2. Ardından her sembol için yenileme başlar. Önbellek yaşı < 60 sn ise atlanır (art arda açma/kapama
   kotayı yakmasın). Elle "yenile" bu eşiği yok sayar.
3. Piyasa kapalıyken TTL 6 saate çıkar (BIST 10:00–18:00 TRT, ABD 09:30–16:00 ET, hafta içi; resmî
   tatiller hesaba katılmaz).

Anahtarlar: `bc:snap:<id>` (anlık görüntü), `bc:news:<id>` (30 dk), `bc:fx:USDTRY` (15 dk).
Her kayıt `{ t: yazılma zamanı, ttl, v: değer }`. Kota dolarsa (`QuotaExceededError`) en eski önbellek
kayıtları silinir; kullanıcı verisi (`bs:*`) asla tahliye edilmez.

### 3.5 Sembol eşleme

| Kanonik | Yahoo | Twelve Data | Alpha V. / Finnhub |
|---|---|---|---|
| `BIST:THYAO` | `THYAO.IS` | `symbol=THYAO&exchange=BIST` | desteklenmiyor |
| `US:BRK.B` | `BRK-B` | `BRK.B` | `BRK.B` |

Girdi: "THYAO", "thyao.is", "AAPL". `.IS` soneki BIST'i zorlar; aksi halde seçilen piyasa kullanılır.
Kur: Yahoo `TRY=X` (USD/TRY), Twelve Data `USD/TRY`. Portföy toplamı bu kurla tek para birimine çevrilir.

## 4. Depolama (Store)

```js
bs:v1 = {
  schema: 1,
  watchlist: [{ id, symbol, market, name, addedAt,
                plan: { entry, stop, target, amount },          // What-If girdileri
                position: { qty, avgCost } | null,              // portföy
                thesis: '',                                      // yatırım tezi notu
                alerts: [{ id, dir: 'above'|'below', price, active, triggeredAt }] }],
  settings: { providerOrder, yahooProxyUrl, usePublicProxies,
              keys: { twelvedata, alphavantage, finnhub }, baseCurrency: 'TRY' }
}
```

- Tek anahtar altında tek JSON. Yazma atomik (önce serialize, sonra `setItem`). `schema` alanı ile
  ileride göç fonksiyonları.
- **Yedek:** `borsa-yedek-YYYY-MM-DD.json` indirir. API anahtarları varsayılan olarak **hariç**
  (isteğe bağlı dahil).
- **Geri yükleme:** dosya doğrulanır (sembol biçimi, sayısal alanlar). Seçenekler: değiştir veya birleştir.
  Birleştirmede çakışan sembolde dosyadaki kayıt kazanır.

## 5. Analitik matematik spesifikasyonu (Modül 2)

Notasyon: `C_t` kapanış, günlük log getiri `r_t = ln(C_t / C_{t-1})`, yıl = 252 işlem günü.

### 5.1 Oynaklık
- **HV_n** = stdev(r, son n gün, örneklem) · √252, n ∈ {20, 60, 252}. Ayrıca HV20'nin 1 yıllık
  yüzdelik dilimi (rejim için).
- **ATR(14)**, Wilder: `TR = max(H−L, |H−C₋₁|, |L−C₋₁|)`, `ATR_t = (13·ATR₋₁ + TR_t)/14`. ATR% = ATR / C.
- **Maks. düşüş (1y):** `min_t (C_t / max_{s≤t} C_s − 1)`.

### 5.2 Beklenen hareket konisi
σ = HV60 (yoksa HV20). Ufuk `h` ∈ {5, 21, 63} işlem günü (1 hafta/1 ay/3 ay). Sıfır sürüklenmeli lognormal:

```
bant_k(h) = P₀ · exp(± k · σ · √(h/252)),   k ∈ {1, 2}   (≈ %68 ve %95 kapanış aralığı)
```

Koni, gelecekteki her gün `d = 1…63` için çizilir. Ayrıca **ampirik koni**: geçmişteki tüm h-günlük getirilerin
%2,5 / %16 / %84 / %97,5 yüzdelikleri. Kalın kuyrukları normal varsayımdan daha dürüst gösterir. Notlar:
bu, *kapanış* aralığıdır; vade içinde *dokunma* olasılığı yaklaşık iki katıdır.

### 5.3 Teknik göstergeler
- SMA 20/50/200, EMA 12/26.
- **RSI(14)** Wilder yumuşatması. **MACD** = EMA12 − EMA26, sinyal = EMA9(MACD), histogram.
- **Bollinger(20, 2)** ve bant genişliği `BW = (üst−alt)/orta`. **Sıkışma**, BW'nin 1 yıllık %20 yüzdeliğinin altında olmasıdır.
- **ADX(14)** (Wilder +DI/−DI) trend gücü için.
- **Hacim patlaması:** `V_t / SMA20(V) ≥ 2`.
- **52 hafta:** `C/52hYüksek − 1` ve `C/52hDüşük − 1`.
- **Destek/direnç:** pencere 5 fraktal salınım tepe/dipleri (son 1 yıl). 0,5·ATR içinde kalan seviyeler
  kümelenir; puan = dokunma sayısı × yakınlık. Fiyatın altındaki en güçlü 2 seviye destek, üstündeki 2 seviye direnç.

### 5.4 Rejim sınıflandırıcı (öncelik sırasıyla, ilk eşleşen)
1. **Yüksek oynaklıkla düşüş:** 52h zirveden düşüş ≥ %20 **ve** HV20 yüzdeliği ≥ 80.
2. **Sıkışma / kırılım öncesi:** BW yüzdeliği ≤ 20 (+ hacim patlaması varsa "kırılım" etiketi).
3. **Yükseliş trendi:** ADX ≥ 25, C > SMA50 > SMA200. **Düşüş trendi:** ADX ≥ 25, C < SMA50 < SMA200.
4. **Ortalamaya dönüş:** ADX < 20. RSI ≤ 30 ise "aşırı satım", ≥ 70 ise "aşırı alım".
5. Aksi halde **Kararsız/Geçiş**.

Her rejim, kendisini tetikleyen ölçümlerle birlikte gösterilir (kara kutu yok).

### 5.5 Korelasyon
- Tarih (YYYY-AA-GG) üzerinden hizalanmış günlük log getiriler. Sadece iki sembolün de işlem gördüğü
  günler kullanılır. Pearson ρ, 90 gün ve 1 yıl pencereleri.
- |ρ| ≥ 0,7 → "birlikte hareket ediyor" uyarısı. BIST–ABD çiftlerinde saat farkı korelasyonu
  olduğundan düşük gösterebilir; arayüzde not düşülür.

### 5.6 What-If ve pozisyon büyüklüğü
Girdiler: yatırım tutarı `A`, giriş `E`, stop `S`, hedef `T`, boğa/baz/ayı çarpanları `m_bull, m_base, m_bear`.

```
adet          = floor(A / E)
risk/hisse    = E − S                 risk  = adet · (E − S)     (komisyon hariç)
ödül/hisse    = T − E                 R:R   = (T − E) / (E − S)
senaryo_i     = adet · (E · m_i − E)  → kâr/zarar ve %
P(kapanış > T, h) ≈ 1 − Φ( ln(T/P₀) / (σ√(h/252)) )         (sıfır sürüklenme, 5.2 ile tutarlı)
P(kapanış < S, h) ≈     Φ( ln(S/P₀) / (σ√(h/252)) )
Maks. düşüş etkisi = pozisyon değeri × 1y maks. düşüş
Yoğunlaşma        = pozisyon değeri / (portföy toplamı + pozisyon değeri)   → %25 üstü uyarı
Stop zararı / portföy = risk / portföy toplamı                              → %2 üstü uyarı
```

## 6. Mobil UX düzeni (Modül 3)

- Koyu tema, tek sütun, alt sekme çubuğu: **Liste · Portföy · Korelasyon · Ayarlar**. Tüm dokunma
  hedefleri ≥ 44 px, ana eylemler başparmak bölgesinde (altta).
- **Liste:** kart başına sembol, fiyat, % değişim, mini grafik, rejim rozeti, veri yaşı/kaynağı.
- **Detay** (karta dokununca alttan açılan tam sayfa): fiyat grafiği + 1σ/2σ konisi, rejim kartı,
  göstergeler, destek/direnç, haberler, tez notu, alarmlar, What-If kaydırıcıları.
- Üstte durum çubuğu: "Güncellendi 14:32 · Yahoo" ya da "Çevrimdışı — 2 sa önceki veri".

## 7. PWA

- `manifest.webmanifest` (standalone, koyu tema rengi, 192/512 PNG ikon).
- `sw.js`: uygulama kabuğu için cache-first, piyasa API'leri için **asla** önbellek yok (o iş DataEngine'de).
  Sürüm değişince eski kabuk silinir.

## 8. Güvenlik ve gizlilik

- API anahtarları yalnızca telefonun `localStorage`'ında durur ve yedeğe varsayılan olarak girmez.
- Dışarıdan gelen tüm metin (haber başlığı, şirket adı) `textContent` ile basılır; `innerHTML` ile kullanıcı/uzak veri basılmaz.
- Haber bağlantıları yalnızca `https:` ise açılır, `rel="noopener noreferrer"`.
- Worker yalnızca Yahoo'nun izin verilen yollarına gider (SSRF / açık proxy yok).
