# Yahoo proxy'sini kurmak (Cloudflare Workers, ücretsiz)

Yahoo Finance tarayıcıya CORS izni vermiyor. Bu küçük Worker, Yahoo'nun yalnızca iki uç noktasını
(`/v8/finance/chart/…` ve `/v1/finance/search`) iletir ve CORS başlığı ekler. Ücretsiz plan günde
100.000 isteğe izin verir; bu uygulama günde birkaç yüz istek yapar.

## Adımlar (telefondan bile yapılabilir, ~5 dk)

1. <https://dash.cloudflare.com/sign-up> adresinden ücretsiz hesap aç (hesabı sen açarsın).
2. Sol menü: **Workers & Pages → Create → Create Worker**. İsim: `borsa-proxy` → **Deploy**.
3. **Edit code**'a gir, editördeki her şeyi sil, bu klasördeki `yahoo-proxy.js` içeriğini yapıştır → **Deploy**.
4. Worker adresini kopyala: `https://borsa-proxy.<hesap-adın>.workers.dev`
5. Test: tarayıcıda `https://borsa-proxy.<hesap-adın>.workers.dev/v8/finance/chart/THYAO.IS?range=5d&interval=1d`
   adresini aç. JSON görmelisin.
6. Uygulamada **Ayarlar → Kendi Cloudflare Worker adresin** alanına 4. adımdaki adresi yapıştır
   (sonuna `/` koyma).

## İsteğe bağlı: yalnızca senin uygulaman kullanabilsin

Worker → **Settings → Variables and Secrets → Add**: ad `ALLOWED_ORIGIN`, değer
`https://<github-kullanıcı-adın>.github.io`. Bundan sonra başka sitelerden gelen istekler reddedilir.
