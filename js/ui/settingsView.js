// Settings tab: data sources, provider order/status, alerts permission, backup/restore, cache.
import { APP_VERSION } from '../config.js';
import { cacheClear, cacheSizeBytes } from '../cache.js';
import { h, toast } from './dom.js';

export function mountSettings(container, ctx) {
  let dirty = false;
  const mark = () => { dirty = true; };

  function render() {
    const s = ctx.store.settings;
    const proxyIn = h('input', { type: 'url', value: s.yahooProxyUrl, placeholder: 'https://borsa-proxy.KULLANICI.workers.dev', inputmode: 'url' });
    proxyIn.addEventListener('change', () => {
      const v = proxyIn.value.trim();
      if (v && !/^https:\/\//i.test(v) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(v)) {
        toast('Proxy adresi https:// ile başlamalı', 'warn');
        return;
      }
      ctx.store.updateSettings({ yahooProxyUrl: v }); mark(); render();
    });

    const keyField = (name, label, hint) => {
      const inp = h('input', { type: 'password', value: s.keys[name], autocomplete: 'off', placeholder: 'API anahtarı' });
      inp.addEventListener('change', () => { ctx.store.updateSettings({ keys: { [name]: inp.value } }); mark(); render(); });
      return h('div', { class: 'field' }, h('label', {}, label),
        h('div', { class: 'tool-row' }, h('div', { class: 'grow' }, inp),
          h('button', { type: 'button', class: 'btn small', onclick: () => { inp.type = inp.type === 'password' ? 'text' : 'password'; } }, 'Göster')),
        h('small', {}, hint));
    };

    const publicChk = h('input', { type: 'checkbox', checked: s.usePublicProxies });
    publicChk.addEventListener('change', () => { ctx.store.updateSettings({ usePublicProxies: publicChk.checked }); mark(); render(); });

    const move = (name, d) => {
      const order = [...s.providerOrder];
      const i = order.indexOf(name), j = i + d;
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      ctx.store.updateSettings({ providerOrder: order }); mark(); render();
    };

    const inclKeys = h('input', { type: 'checkbox' });
    const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const modeSel = h('select', { style: { width: '150px' } },
      h('option', { value: 'merge' }, 'Birleştir'), h('option', { value: 'replace' }, 'Değiştir'));
    fileIn.addEventListener('change', async () => {
      const file = fileIn.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (modeSel.value === 'replace' && !confirm('Mevcut liste yedektekiyle DEĞİŞTİRİLECEK. Emin misin?')) return;
        const { imported, skipped } = ctx.store.importBackup(data, modeSel.value);
        toast(`${imported} hisse yüklendi${skipped ? `, ${skipped} geçersiz kayıt atlandı` : ''}`);
        ctx.resetSnaps(); mark(); render();
      } catch (err) {
        toast(`Yedek okunamadı: ${err.message}`, 'warn', 6000);
      } finally {
        fileIn.value = '';
      }
    });

    const notifBtn = 'Notification' in window
      ? h('button', {
        class: 'btn small', type: 'button', disabled: Notification.permission !== 'default',
        onclick: async () => { await Notification.requestPermission(); render(); },
      }, Notification.permission === 'granted' ? 'Bildirimler açık' : Notification.permission === 'denied' ? 'Bildirimler engelli' : 'Bildirim izni ver')
      : h('span', { class: 'muted' }, 'Bu tarayıcı bildirim desteklemiyor');

    container.replaceChildren(h('div', { class: 'page settings-page' },
      null,
      h('section', { class: 'panel' },
        h('h3', {}, 'Veri kaynağı: Yahoo proxy'),
        h('div', { class: 'field' },
          h('label', {}, 'Kendi Cloudflare Worker adresin (önerilen)'), proxyIn,
          h('small', {}, 'BIST + ABD, 2 yıllık geçmiş ve haberler. Kurulum: depodaki worker/README.md.')),
        h('label', { class: 'check' }, publicChk, 'Son çare olarak halka açık proxy\'leri dene (güvenilmez)')),
      h('section', { class: 'panel' },
        h('h3', {}, 'Yedek sağlayıcılar (ücretsiz anahtar)'),
        keyField('twelvedata', 'Twelve Data', 'ABD + (planına bağlı) BIST. Dakikada 8, günde 800 istek.'),
        keyField('alphavantage', 'Alpha Vantage', 'Yalnızca ABD, günde 25 istek, son 100 gün.'),
        keyField('finnhub', 'Finnhub', 'Yalnızca ABD anlık fiyat ve haber.')),
      h('section', { class: 'panel' },
        h('h3', {}, 'Sağlayıcı sırası ve durumu'),
        h('ul', { class: 'plist' }, ctx.engine.providerStatus().map((p) => h('li', {},
          h('div', { class: 'pinfo' }, h('b', {}, p.label),
            h('small', {}, `${p.markets.map((m) => (m === 'US' ? 'ABD' : m)).join(', ')} · `,
              h('span', { class: p.problem ? 'bad' : 'ok' }, p.problem ?? 'hazır'),
              p.usedToday ? ` · bugün ${p.usedToday}` : '')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${p.label} yukarı`, onclick: () => move(p.name, -1) }, '↑'),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${p.label} aşağı`, onclick: () => move(p.name, 1) }, '↓'))))),
      h('section', { class: 'panel' },
        h('h3', {}, 'Alarmlar'),
        h('div', { class: 'tool-row' }, notifBtn),
        h('small', { class: 'muted' }, 'Alarmlar uygulama açıldığında ya da öne geldiğinde kontrol edilir; kapalıyken arka planda çalışmaz.')),
      h('section', { class: 'panel' },
        h('h3', {}, 'Yedekleme'),
        h('label', { class: 'check' }, inclKeys, 'API anahtarlarını da yedeğe ekle'),
        h('div', { class: 'tool-row' },
          h('button', { class: 'btn small', type: 'button', onclick: () => downloadBackup(ctx.store, inclKeys.checked) }, 'JSON yedeği indir')),
        h('div', { class: 'tool-row' }, modeSel,
          h('button', { class: 'btn small', type: 'button', onclick: () => fileIn.click() }, 'Yedekten geri yükle'), fileIn)),
      h('section', { class: 'panel' },
        h('h3', {}, 'Önbellek'),
        h('div', { class: 'tool-row' },
          h('span', { class: 'grow muted' }, `${(cacheSizeBytes() / 1024).toFixed(0)} KB piyasa verisi`),
          h('button', {
            class: 'btn small', type: 'button',
            onclick: () => { cacheClear(); ctx.resetSnaps(); mark(); render(); toast('Önbellek temizlendi'); },
          }, 'Temizle'))),
      h('p', { class: 'muted small disclaimer' },
        `Sürüm ${APP_VERSION} · Veriler yalnızca bu cihazda saklanır. Bu uygulama yatırım tavsiyesi vermez.`),
    ));
  }

  render();
  return {
    destroy() { if (dirty) ctx.refreshAll(); },
  };
}

function downloadBackup(store, includeKeys) {
  const data = store.exportBackup({ includeKeys });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `borsa-yedek-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
