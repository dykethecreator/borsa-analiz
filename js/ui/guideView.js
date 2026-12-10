// "Rehber" page: what every label, metric and warning in the app means.
// Sections are collapsible; #/rehber/<key> opens and scrolls to one of them.
import { h } from './dom.js';

const SECTIONS = [
  {
    key: 'veri', title: 'Verinin durumu',
    intro: 'Listede, kartlarda ve üst çubukta görünür.',
    items: [
      ['az önce · 3 dk önce', 'Verinin ne kadar yeni olduğu.'],
      ['Yahoo (kendi proxy)', 'Verinin hangi kaynaktan geldiği.'],
      ['5/5 canlı', 'Listedeki hisselerin hepsi şimdi güncellendi.'],
      ['⚠ eski veri · 2 eski', 'Canlı veri alınamadı; gösterilen önceden kaydedilmiş son veri. Karar vermeden önce yenile.'],
      ['piyasa açık / kapalı', 'Kapalıyken fiyat bir önceki kapanıştır, gün içinde değişmez.'],
      ['USD/TRY', 'ABD hisselerini TL\'ye çevirmekte kullanılan kur.'],
    ],
    note: 'Alarmlar yalnızca canlı veriyle tetiklenir; eski veriyle tetiklenmez.',
  },
  {
    key: 'rejim', title: 'Rejim etiketi',
    intro: 'Hissenin şu an ne tür bir dönemde olduğunun özeti. Kurallar yukarıdan aşağı sırayla denenir; ilk tutan kural etiketi belirler. Detay ekranında etikete neyin yol açtığı da yazar.',
    items: [
      ['🔴 Yüksek oynaklıkla düşüş', '52 haftalık zirvenin %20\'den fazla altında ve oynaklık son bir yılın en yüksek %20\'lik diliminde. Sert ve dalgalı bir düşüş; stoplar kolay patlar. "Ucuzladı" demek için tek başına yeterli değil.'],
      ['🟠 Sıkışma (kırılım öncesi)', 'Bollinger bantları son bir yılın en dar %20\'lik diliminde. Fiyat dar bir aralığa sıkışmış; ardından çoğunlukla sert bir hareket gelir ama yönünü söylemez.'],
      ['🟠 Sıkışmadan kırılım', 'Sıkışmaya ek olarak hacim ortalamanın 2 katından fazla. Çıkış başlamış olabilir; yönü grafikten bak.'],
      ['🟢 Yükseliş trendi', 'ADX ≥ 25 ve fiyat > SMA50 > SMA200. Güçlü bir yükseliş; ne zaman biteceğini söylemez.'],
      ['🔴 Düşüş trendi', 'ADX ≥ 25 ve fiyat < SMA50 < SMA200. Güçlü bir düşüş.'],
      ['⚪ Yatay / ortalamaya dönüş', 'ADX < 20. Net bir trend yok; fiyat genelde bir bant içinde gidip geliyor.'],
      ['⚪ Kararsız / geçiş', 'Hiçbir kural tutmuyor; trendler karışık ya da dönem değişiyor olabilir.'],
      ['aşırı alım', 'RSI ≥ 70: kısa sürede çok yükselmiş.'],
      ['aşırı satım', 'RSI ≤ 30: kısa sürede çok düşmüş.'],
      ['hacim patlaması', 'Bugünkü hacim ortalamanın 2 katından fazla.'],
    ],
    note: 'Aşırı alım ya da satım, fiyatın hemen döneceği anlamına gelmez; güçlü trendlerde haftalarca sürebilir.',
  },
  {
    key: 'metrik', title: 'Analiz kutuları',
    items: [
      ['HV60 (yıllık)', 'Son 60 günün oynaklığı, yıllık %. %38 demek: yılda kabaca ±%38 oynama eğilimi. Büyük sayı, daha riskli ve daha geniş aralık.'],
      ['HV yüzdelik', 'Şu anki oynaklığın son bir yılla kıyasla sırası (0–100). Düşük sayı sakin dönem; 80 ve üstü (kırmızı) olağanüstü dalgalı dönem.'],
      ['ATR(14)', 'Bir günde ortalama ne kadar oynadığı (₺ ve %). Stop\'u bunun 1–2 katından daha yakına koyarsan, normal günlük dalgalanma bile stop\'u tetikleyebilir.'],
      ['RSI(14)', 'Son 14 günün alım/satım baskısı (0–100). 70 üstü aşırı alım, 30 altı aşırı satım, 50 civarı nötr.'],
      ['ADX(14)', 'Trendin gücü, yönü değil. 25 üstü güçlü trend, 20 altı trendsiz.'],
      ['MACD hist.', 'Kısa vadeli ivme. Pozitif (yeşil): yükseliş ivmesi artıyor. Negatif (kırmızı): zayıflıyor.'],
      ['SMA50 / SMA200 farkı', 'Fiyatın 50 ve 200 günlük ortalamaya uzaklığı. Çok üstünde: kısa sürede çok yükselmiş. Altında: zayıf dönem.'],
      ['52h zirveden', '52 haftanın en yüksek fiyatına göre ne kadar aşağıda. −%5 zirveye yakın, −%40 çok altında.'],
      ['1y maks. düşüş', 'Son bir yılda yaşanan en büyük zirve-dip kaybı: "en kötü anda bu kadar kaybedebilirdim."'],
      ['Hacim / ort.', 'Bugünkü hacmin ortalamaya oranı. 2× ve üstü olağandışı ilgi; bir haber ya da olay olabilir.'],
      ['Bant genişliği yzd.', 'Bollinger bantlarının darlığı (0–100). 20 ve altı sıkışma.'],
    ],
  },
  {
    key: 'koni', title: 'Olasılık konisi',
    intro: 'Tablo 1 hafta, 1 ay ve 3 ay için fiyatın sürenin sonunda nerede kapanabileceğini gösterir. Grafikteki mavi yelpaze aynı aralıkların çizimidir.',
    items: [
      ['1σ (~%68)', 'Fiyatın 10 seferden yaklaşık 7\'sinde bu aralıkta kapanması beklenir.'],
      ['2σ (~%95)', '20 seferden yaklaşık 19\'unda bu aralıkta kapanması beklenir. Dışına çıkmak nadirdir ama olur.'],
      ['±% (satır başında)', 'O süre için "normal" sayılan hareket büyüklüğü.'],
      ['≈ satırı', 'Aynı sürelerde bu hissenin geçmişte gerçekten yaptığı hareketler. Modele yakınsa model güvenilir; belirgin şekilde genişse hisse modelin öngördüğünden sert oynamış demektir, geniş olanı ciddiye al.'],
    ],
    note: 'Koni yön tahmini yapmaz; yukarı ve aşağı simetriktir. Yalnızca "ne kadar oynayabilir" sorusunu yanıtlar.',
  },
  {
    key: 'seviye', title: 'Destek / Direnç',
    items: [
      ['D (destek)', 'Fiyatın geçmişte birkaç kez düşüp geri döndüğü seviye.'],
      ['R (direnç)', 'Fiyatın birkaç kez yükselip geri döndüğü seviye.'],
      ['3 temas', 'Seviyeye 3 kez gelinmiş. Temas arttıkça seviye daha çok dikkate alınıyor demektir.'],
      ['yüzde', 'Seviyenin şimdiki fiyata uzaklığı.'],
    ],
    note: 'Bu seviyeler kesin duvarlar değildir, sık sık delinirler. Delinen seviye çoğunlukla rol değiştirir: eski direnç destek, eski destek direnç olur.',
  },
  {
    key: 'whatif', title: 'What-If simülatörü',
    intro: '"Şu planı yaparsam ne olur?" sorusunun cevabı.',
    items: [
      ['Adet / kalan', 'Tutarınla kaç tam hisse alınabildiği ve artan para.'],
      ['Yatırılan', 'Gerçekte harcanan para (komisyon dahil).'],
      ['Portföy payı', 'Bu pozisyonun portföydeki ağırlığı. Başka pozisyon girmediysen "—".'],
      ['Risk (stop)', 'Fiyat stop\'a inip satarsan kaybedeceğin para.'],
      ['Ödül (hedef)', 'Fiyat hedefe çıkıp satarsan kazanacağın para.'],
      ['Risk : Ödül', 'Göze aldığın her 1 birim kayba karşılık beklediğin kazanç. "1 : 0,59" = 1 ₺ riske karşılık 0,59 ₺ kazanç. 1\'in altı: kazancın, göze aldığın kayıptan küçük.'],
      ['Hedef %41 · dokunma %81', '%41: sürenin sonunda hedefin üstünde kapanma olasılığı. %81: süre içinde hedefe en az bir kez değme olasılığı.'],
      ['Stop %34 · dokunma %67', 'Aynısı, stop için.'],
      ['1Y maks. düşüş', 'Geçen yılın en kötü düşüşü tekrarlanırsa bu tutarda ne kadar kaybedeceğin.'],
      ['Boğa / Baz / Ayı', 'Fiyat seçtiğin sürede ±1σ kadar giderse ya da değişmezse sonuç. Senaryo çarpanlarını değiştirebilirsin.'],
    ],
    note: 'Dokunma olasılıkları kabaca kapanış olasılıklarının iki katıdır. Hedef ve stop olasılıkları toplanıp 100 etmez: fiyat önce stop\'a değip sonra hedefe gidebilir.',
    warnings: [
      ['Risk/ödül oranı düşük (< 1,5)', 'Kazancın kaybına göre küçük. Uzun vadede kârlı kalmak için çok yüksek bir isabet oranı gerekir.'],
      ['Portföyün %X\'i olur (> %25)', 'Tek bir hisseye çok yükleniyorsun; o hisse kötü giderse portföyün büyük kısmı etkilenir.'],
      ['Stop olursa kayıp portföyün %X\'i (> %2)', 'Yaygın bir risk yönetimi kuralı, tek işlemde portföyün %1–2\'sinden fazlasını riske atmamaktır. Bu sınır aşılıyor.'],
      ['Giriş fiyatı güncel fiyattan %X uzak', 'Plan güncel fiyattan %15\'ten fazla uzak; hesaplar o fiyata göre. Bilerek mi girdin, kontrol et.'],
      ['Kırmızı hatalar', '"Stop, girişin altında olmalı" gibi: plan mantıksız, hesap yapılmaz.'],
    ],
    after: 'Stop bir garanti değildir: fiyat bir gece boşlukla (gap) stop\'un çok altında açılabilir ve satış o fiyattan gerçekleşir. Vergi ve kayma hesaplara dahil değildir.',
  },
  {
    key: 'portfoy', title: 'Pozisyonum ve Portföy',
    items: [
      ['Maliyet / Değer / K/Z', 'Adet × ortalama maliyet, adet × şimdiki fiyat ve aradaki fark.'],
      ['Bugün', 'Bugünkü fiyat değişiminin portföyüne etkisi.'],
      ['Stoplara risk', 'Bütün stoplar aynı anda tetiklenirse toplam kayıp. "stop tanımlı değil": hiçbir pozisyonda stop yok, risk sınırsız sayılır.'],
      ['BIST / ABD dağılımı', 'ABD hisselerinin TL değeri dolar kuruyla da değişir: hisse yerinde dursa bile kur arttıkça TL değeri artar, düştükçe azalır.'],
      ['X portföyün %Y\'i (> %25)', 'Yoğunlaşma uyarısı.'],
      ['kur alınamadı / eksik', 'Dolar kuru gelmediyse ABD hisseleri TL toplamına katılamaz.'],
    ],
  },
  {
    key: 'korelasyon', title: 'Korelasyon',
    intro: 'ρ (ro): iki hissenin günlük hareketlerinin ne kadar birlikte gittiği, −1 ile +1 arası.',
    items: [
      ['+0,7 ve üstü (turuncu)', 'Çoğunlukla aynı yöne giderler. İkisini birden almak riski bölmez, aynı riski iki kez almış olursun.'],
      ['0 civarı', 'Birbirinden bağımsız hareket ederler; riski dağıtmaya gerçekten katkı sağlar.'],
      ['Negatif (mavi)', 'Biri yükselirken diğeri düşme eğiliminde.'],
      ['"Birlikte hareket edenler" uyarısı', 'Listende 0,7 üstü çiftler olduğunu, çeşitlendirmenin sınırlı olabileceğini söyler.'],
    ],
    note: 'Korelasyonlar sabit değildir; kriz dönemlerinde neredeyse her şey birlikte düşer.',
  },
  {
    key: 'alarm', title: 'Fiyat alarmları',
    items: [
      ['≥ üstüne çıkarsa / ≤ altına inerse', 'Fiyat seviyeyi geçince bir kez tetiklenir.'],
      ['Ne zaman çalışır', 'Uygulama açıkken ya da öne geldiğinde fiyat kontrol edilir. Kapalıyken bildirim gönderemez; bunun için bir sunucu gerekirdi.'],
    ],
    note: 'Alarmları "uygulamayı açınca ilk göreceğim uyarı" olarak düşün.',
  },
  {
    key: 'sira', title: 'Bir hisseye bakarken sıra',
    steps: [
      'Veri canlı mı? (az önce mi, eski veri mi)',
      'Rejim ne? Trend mi, sıkışma mı, sert düşüş mü?',
      'Ne kadar oynuyor? HV, ATR ve koni ile normal hareket alanını gör.',
      'Plan bu oynaklığa uygun mu? Stop ATR\'ye göre fazla yakın mı? Risk:Ödül ve dokunma olasılıkları ne diyor?',
      'Portföye etkisi ne? Pay %25\'i, risk %2\'yi aşıyor mu? Elindeki başka bir hisseyle yüksek korelasyonlu mu?',
    ],
  },
];

export const GUIDE_KEYS = SECTIONS.map((s) => s.key);

const defs = (items) => h('dl', { class: 'g-defs' },
  items.map(([term, text]) => [h('dt', {}, term), h('dd', {}, text)]));

export function mountGuide(container, ctx, { section } = {}) {
  const blocks = SECTIONS.map((s) => h('details', { class: 'panel g-sec', id: `g-${s.key}`, open: s.key === section },
    h('summary', {}, s.title),
    s.intro ? h('p', { class: 'g-intro' }, s.intro) : null,
    s.items ? defs(s.items) : null,
    s.note ? h('p', { class: 'g-note' }, s.note) : null,
    s.warnings ? [h('div', { class: 'g-sub' }, 'Uyarılar'), defs(s.warnings)] : null,
    s.after ? h('p', { class: 'g-note' }, s.after) : null,
    s.steps ? h('ol', { class: 'g-steps' }, s.steps.map((t) => h('li', {}, t))) : null));

  container.replaceChildren(h('div', { class: 'page guide' },
    h('div', { class: 'g-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Geri', onclick: () => ctx.back() }, '←'),
      h('div', {},
        h('div', { class: 'g-title' }, 'Uyarılar ve çıkarımlar nasıl okunur'),
        h('div', { class: 'muted small' }, 'Bir başlığa dokun, açılsın.'))),
    h('div', { class: 'g-rule' },
      h('b', {}, 'En önemli kural: '),
      'Buradaki her şey geçmiş fiyat hareketinin ölçümüdür. Hiçbir etiket "al" ya da "sat" anlamına gelmez. ',
      'Olasılıklar "geçmişteki oynaklık aynen sürerse" varsayımıyla hesaplanır; haberleri, bilançoları, faiz kararlarını ve ani olayları bilmez.'),
    blocks,
    h('p', { class: 'muted small g-foot' },
      'Bu uygulama bir analiz aracıdır, yatırım tavsiyesi vermez. Karar ve sorumluluk sana aittir.')));

  if (section) {
    // After the router's scrollTo(0, 0).
    requestAnimationFrame(() => document.getElementById(`g-${section}`)?.scrollIntoView({ block: 'start' }));
  }
  return {};
}

/** Small "?" button that opens the guide at a section. */
export function helpLink(ctx, key, label = 'Bu bölüm ne anlatıyor?') {
  return h('button', {
    type: 'button', class: 'help-btn', 'aria-label': label, title: label,
    onclick: (e) => { e.stopPropagation(); ctx.go(`#/rehber/${key}`); },
  }, '?');
}
