"""Звуки для роликов, синтезом (без чужих файлов и лицензий): public/sfx/*.wav, 48 кГц моно.

    .venv/Scripts/python tools/make_sfx.py

pop — карточка/ярлык появились; whoosh — пролёт, что-то улетает; ding — ответ; coin — деньги/выгода;
buzz — проигрыш/ошибка; tick — счётчик щёлкает; air — тихий фон-воздух (петля 20 с); pad — мягкий фон-аккорд (петля 20 с).
В сцене: kit/Sfx.tsx (<SfxTrack cues=… bg="air" />). Громкость фона в ролике — около −30 дБ под голосом.
"""
import pathlib, wave
import numpy as np

SR = 48000
OUT = pathlib.Path(__file__).resolve().parents[1] / "public" / "sfx"
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)


def t(sec):
    return np.arange(int(SR * sec)) / SR


def env(n, a=0.005, r=0.1):
    x = np.arange(n) / SR
    e = np.minimum(1, x / max(a, 1e-4)) * np.exp(-x / r)
    return e


def lowpass(x, cut):
    a = np.exp(-2 * np.pi * cut / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def save(name, x, peak=0.8):
    x = x / (np.abs(x).max() + 1e-9) * peak
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())
    print("sfx", name, round(len(x) / SR, 2), "с")


# pop: короткий «бульк» — синус со спадом частоты
x = t(0.14); f = 900 * np.exp(-x * 18) + 300
save("pop", np.sin(2 * np.pi * np.cumsum(f) / SR) * env(len(x), 0.002, 0.04))
# whoosh: шум через фильтр, громкость колоколом
x = t(0.6); n = rng.standard_normal(len(x))
w = lowpass(n, 1800) - lowpass(n, 250)
save("whoosh", w * np.sin(np.pi * x / x[-1]) ** 2, 0.6)
# ding: два чистых тона с долгим хвостом
x = t(1.2)
save("ding", (np.sin(2 * np.pi * 1318.5 * x) + 0.6 * np.sin(2 * np.pi * 1975.5 * x) + 0.3 * np.sin(2 * np.pi * 2637 * x)) * env(len(x), 0.003, 0.35), 0.55)
# coin: два быстрых высоких «дзынь»
a = t(0.5); c = np.zeros(len(a))
for st, fr in ((0, 1975.5), (0.08, 2637.0)):
    k = int(st * SR); xx = a[: len(a) - k]
    c[k:] += np.sin(2 * np.pi * fr * xx) * env(len(xx), 0.002, 0.12)
save("coin", c, 0.55)
# buzz: низкий «неа» — два коротких квадратных тона
a = t(0.55); b = np.zeros(len(a))
for st in (0, 0.25):
    k = int(st * SR); xx = a[: int(0.2 * SR)]
    b[k:k + len(xx)] += np.sign(np.sin(2 * np.pi * 150 * xx)) * 0.5 * env(len(xx), 0.005, 0.15)
save("buzz", lowpass(b, 1200), 0.5)
# tick: щелчок
x = t(0.05)
save("tick", rng.standard_normal(len(x)) * env(len(x), 0.0005, 0.006), 0.6)
# air: тихий «воздух» — коричневый шум, петля 20 с со сшивкой концов
L = 20; n = np.cumsum(rng.standard_normal(SR * (L + 1)))
n = n - lowpass(n, 0.5)
n = lowpass(n, 700)
fade = SR
loop = n[:SR * L].copy(); loop[:fade] = loop[:fade] * np.linspace(0, 1, fade) + n[SR * L:SR * L + fade] * np.linspace(1, 0, fade)
save("air", loop, 0.5)
# pad: мягкий аккорд с медленным дыханием, петля 20 с (частоты кратны 0,05 Гц — сшивается без щелчка)
x = t(L)
chord = sum(np.sin(2 * np.pi * f * x) for f in (130.8, 164.8, 196.0, 261.6)) * (0.75 + 0.25 * np.sin(2 * np.pi * 0.1 * x))
save("pad", chord, 0.4)
