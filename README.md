# Borsa Analiz (kişisel PWA)

BIST ve ABD hisseleri için kişisel izleme ve senaryo analiz uygulaması. Tamamen tarayıcıda çalışır,
GitHub Pages'ten sunulur, Android'de "Ana ekrana ekle" ile uygulama gibi açılır. Her açılışta ve
uygulamaya geri dönüşte güncel veri çeker.

> Analiz aracıdır, yatırım tavsiyesi vermez.

Mimari ve matematik: [docs/MIMARI.md](docs/MIMARI.md)

## Durum

| Modül | İçerik | Durum |
|---|---|---|
| 1 | Canlı veri motoru (çok sağlayıcılı yedekleme, önbellek, hız sınırı), izleme listesi, alarmlar, ayarlar, JSON yedek | ✔ |
| 2 | Oynaklık konisi (1σ/2σ + ampirik), ATR, RSI/MACD/BB/ADX, destek/direnç, rejim sınıflandırıcı, korelasyon, What-If matematiği (`js/analytics/`) — numpy referansıyla doğrulandı | ✔ |
| 3 | Sekmeli mobil pano (Liste · Portföy · Korelasyon · Ayarlar), detay ekranı (koni + BB + D/R grafiği, analiz, What-If simülatörü, pozisyon, alarmlar, tez, haberler), TRY/USD portföy özeti, korelasyon ısı haritası | ✔ |

Matematik doğrulaması: `python tools/reference_analytics.py --refetch` gerçek veriyi çekip bağımsız
numpy hesaplarını `tests/fixtures/` altına yazar; test sayfası JS sonuçlarını bunlarla karşılaştırır.

## Yerelde çalıştırma

```powershell
python tools/dev_server.py 8765
```

<http://localhost:8765> adresini aç. Ayarlar'da proxy adresi olarak `http://localhost:8765/yproxy` gir.
Bu yerel sunucu, Cloudflare Worker'ın yaptığını taklit eder (Yahoo'yu curl üzerinden çağırır).

Testler: <http://localhost:8765/tests/> (tarayıcıda çalışır, mevcut verine dokunmaz).

## Telefona kurulum

1. **Veri proxy'si:** [worker/README.md](worker/README.md) adımlarıyla ücretsiz Cloudflare Worker kur.
   Yedek olarak <https://twelvedata.com> adresinden ücretsiz API anahtarı da alabilirsin.
2. **Yayınlama:** Bu klasörü bir GitHub deposuna yükle → **Settings → Pages → Branch: main / root**.
   Adres `https://<kullanıcı>.github.io/<depo>/` olur.
3. Telefonda Chrome ile bu adresi aç → menü → **Ana ekrana ekle**.
4. Uygulamada **Ayarlar** → Worker adresini (ve varsa Twelve Data anahtarını) gir.

## Klasörler

```
index.html, manifest.webmanifest, sw.js   PWA kabuğu
css/app.css                               koyu mobil tema
js/config.js                              sabitler (TTL, limitler, sağlayıcı sırası)
js/storage.js                             izleme listesi, plan, pozisyon, tez, alarm, ayarlar, yedek
js/cache.js                               localStorage TTL önbelleği (kullanıcı verisinden ayrı)
js/net.js                                 zaman aşımı, tekrar deneme, token bucket, soğuma, günlük kota
js/symbols.js                             sembol eşleme, piyasa saatleri
js/providers/*.js                         Yahoo, Twelve Data, Alpha Vantage, Finnhub adaptörleri
js/dataEngine.js                          stale-while-revalidate + sağlayıcı zinciri
js/app.js, js/ui/dom.js                   arayüz
worker/                                   Cloudflare Worker proxy + kurulum
tools/                                    yerel geliştirme sunucusu, ikon üretici
tests/                                    tarayıcıda çalışan testler
```
