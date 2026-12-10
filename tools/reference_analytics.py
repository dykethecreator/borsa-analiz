"""Independent numpy reference for the Module 2 math, used to verify js/analytics/*.

1. Fetches real 2y daily candles (THYAO.IS, ASELS.IS, AAPL) from Yahoo via curl
   (Yahoo rejects Python's TLS fingerprint) into tests/fixtures/candles.json.
2. Recomputes every indicator with its own straightforward implementation and writes
   tests/fixtures/reference.json. tests/module2.test.js compares the JS results to it.

Usage: python tools/reference_analytics.py [--refetch]
"""
import json
import math
import pathlib
import subprocess
import sys

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIX = ROOT / "tests" / "fixtures"
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"
SYMBOLS = {"BIST:THYAO": "THYAO.IS", "BIST:ASELS": "ASELS.IS", "US:AAPL": "AAPL"}


def fetch():
    out = {}
    for cid, ysym in SYMBOLS.items():
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ysym}?range=2y&interval=1d"
        raw = subprocess.run(["curl", "-s", "-m", "20", "-A", UA, url], capture_output=True, check=True).stdout
        r = json.loads(raw)["chart"]["result"][0]
        q = r["indicators"]["quote"][0]
        candles = []
        for i, t in enumerate(r["timestamp"]):
            row = [q[k][i] for k in ("open", "high", "low", "close", "volume")]
            if row[3] is None:
                continue
            o, h, l, c, v = row
            o = o or c
            h = max(h or c, o, c)
            l = min(l or c, o, c)
            candles.append({"t": t * 1000, "o": o, "h": h, "l": l, "c": c, "v": v or 0})
        out[cid] = candles
    FIX.mkdir(parents=True, exist_ok=True)
    (FIX / "candles.json").write_text(json.dumps(out))
    return out


# ---------------------------------------------------------------- reference implementations
def sma(x, n):
    return float(np.mean(x[-n:]))


def ema_series(x, n):
    k = 2 / (n + 1)
    out = [None] * len(x)
    e = float(np.mean(x[:n]))
    out[n - 1] = e
    for i in range(n, len(x)):
        e = x[i] * k + e * (1 - k)
        out[i] = e
    return out


def rsi(c, n=14):
    d = np.diff(c)
    g, l = np.clip(d, 0, None), np.clip(-d, 0, None)
    ag, al = g[:n].mean(), l[:n].mean()
    for i in range(n, len(d)):
        ag = (ag * (n - 1) + g[i]) / n
        al = (al * (n - 1) + l[i]) / n
    return 100.0 if al == 0 else 100 - 100 / (1 + ag / al)


def macd(c):
    e12, e26 = ema_series(c, 12), ema_series(c, 26)
    line = [a - b for a, b in zip(e12[25:], e26[25:])]
    sig = ema_series(line, 9)
    return line[-1], sig[-1], line[-1] - sig[-1]


def bollinger(c, n=20, k=2):
    w = np.array(c[-n:])
    mid, sd = w.mean(), w.std(ddof=0)
    return mid + k * sd, mid - k * sd, (2 * k * sd) / mid


def tr(cs):
    return [max(cs[i]["h"] - cs[i]["l"], abs(cs[i]["h"] - cs[i - 1]["c"]), abs(cs[i]["l"] - cs[i - 1]["c"]))
            for i in range(1, len(cs))]


def atr(cs, n=14):
    t = tr(cs)
    a = sum(t[:n]) / n
    for v in t[n:]:
        a = (a * (n - 1) + v) / n
    return a


def adx(cs, n=14):
    t = tr(cs)
    pdm, mdm = [], []
    for i in range(1, len(cs)):
        up, dn = cs[i]["h"] - cs[i - 1]["h"], cs[i - 1]["l"] - cs[i]["l"]
        pdm.append(up if up > dn and up > 0 else 0.0)
        mdm.append(dn if dn > up and dn > 0 else 0.0)
    s_tr, s_p, s_m = sum(t[:n]), sum(pdm[:n]), sum(mdm[:n])
    dxs, pdi, mdi = [], None, None
    for i in range(n - 1, len(t)):
        if i > n - 1:
            s_tr, s_p, s_m = s_tr - s_tr / n + t[i], s_p - s_p / n + pdm[i], s_m - s_m / n + mdm[i]
        pdi, mdi = 100 * s_p / s_tr, 100 * s_m / s_tr
        dxs.append(0.0 if pdi + mdi == 0 else 100 * abs(pdi - mdi) / (pdi + mdi))
    a = sum(dxs[:n]) / n
    for v in dxs[n:]:
        a = (a * (n - 1) + v) / n
    return a, pdi, mdi


def hv(c, n):
    r = np.diff(np.log(c))[-n:]
    return float(np.std(r, ddof=1) * math.sqrt(252))


def max_dd(c):
    c = np.array(c)
    return float(np.min(c / np.maximum.accumulate(c) - 1))


def norm_cdf(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def bist_date(t_ms):  # Turkey is UTC+3 all year
    return int((t_ms / 1000 + 3 * 3600) // 86400)


def main():
    data = fetch() if "--refetch" in sys.argv or not (FIX / "candles.json").exists() \
        else json.loads((FIX / "candles.json").read_text())
    ref = {}
    for cid, cs in data.items():
        c = [x["c"] for x in cs]
        year = c[-252:]
        a, p, m = adx(cs)
        bu, bl, bw = bollinger(c)
        ml, ms, mh = macd(c)
        h60 = hv(c, 60)
        price = c[-1]
        rets21 = [math.log(c[i] / c[i - 21]) for i in range(21, len(c))]
        ref[cid] = {
            "bars": len(c),
            "sma20": sma(c, 20), "sma50": sma(c, 50), "sma200": sma(c, 200),
            "ema12": ema_series(c, 12)[-1],
            "rsi14": rsi(c), "macd": ml, "macdSignal": ms, "macdHist": mh,
            "bbUpper": bu, "bbLower": bl, "bbWidth": bw,
            "atr14": atr(cs), "adx14": a, "plusDI": p, "minusDI": m,
            "hv20": hv(c, 20), "hv60": h60,
            "maxDrawdown1y": max_dd(year),
            "band1m1s": [price * math.exp(-h60 * math.sqrt(21 / 252)), price * math.exp(h60 * math.sqrt(21 / 252))],
            "band3m2s": [price * math.exp(-2 * h60 * math.sqrt(63 / 252)), price * math.exp(2 * h60 * math.sqrt(63 / 252))],
            "pAbove110_1m": 1 - norm_cdf(math.log(1.10) / (h60 * math.sqrt(21 / 252))),
            "empirical1m_p16": price * math.exp(float(np.quantile(rets21, 0.16))),
            "empirical1m_p84": price * math.exp(float(np.quantile(rets21, 0.84))),
            "w52High": max(x["h"] for x in cs[-252:]), "w52Low": min(x["l"] for x in cs[-252:]),
        }
    # Correlation THYAO vs ASELS on the last 90 common dates
    def rets_by_date(cs):
        return {bist_date(cs[i]["t"]): math.log(cs[i]["c"] / cs[i - 1]["c"]) for i in range(1, len(cs))}
    ra, rb = rets_by_date(data["BIST:THYAO"]), rets_by_date(data["BIST:ASELS"])
    common = sorted(set(ra) & set(rb))[-90:]
    ref["corr_THYAO_ASELS_90"] = float(np.corrcoef([ra[d] for d in common], [rb[d] for d in common])[0, 1])
    (FIX / "reference.json").write_text(json.dumps(ref, indent=1))
    print(json.dumps({k: (v if not isinstance(v, dict) else {kk: v[kk] for kk in ("bars", "rsi14", "adx14", "hv60")})
                      for k, v in ref.items()}, indent=1))


if __name__ == "__main__":
    main()
