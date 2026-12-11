"""Проверка ролика одной командой — перед тем как показать его Ване (SKILL § 4 и § 7).

    .venv/Scripts/python tools/check.py <Комп> test/<имя> [pl]          # до облака: мерцание
    .venv/Scripts/python tools/check.py <Комп> test/<имя> [pl] --final out/<имя>.mp4 --job raw_<имя>

1) Мерцание: в 4 местах ролика рендерит по 16 соседних кадров на этом ПК и ищет пиксели, которые туда-обратно
   меняются 3+ раза (контур, сдвинутый камерой, меняется один раз; снежинка пролетает — тоже один). Карта — <папка>/check/.
2) Субтитры (--job): слова субтитров, которых нет в репликах (склейки вроде «Do grzania»), и правки из <папка>/fixes.txt
   («было -> стало»): «было» не должно остаться, «стало» должно быть.
3) Длина итога (--final) против длины озвучки.
Итог: ГОТОВО или список, что не так (код выхода 1).
"""
from __future__ import annotations

import argparse, json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
PY = sys.executable


def frames_flicker(comp: str, props: pathlib.Path, work: pathlib.Path, at: list[int], n: int = 16) -> list[str]:
    import numpy as np
    bad = []
    work.mkdir(parents=True, exist_ok=True)
    for f0 in at:
        mp4 = work / f"fl_{f0}.mp4"
        r = subprocess.run([PY, str(ROOT / "tools/render.py"), comp, str(props), str(mp4), "--local", "--frames", f"{f0}-{f0 + n - 1}"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode or not mp4.exists():
            bad.append(f"мерцание: не отрендерил кадры {f0}…: {r.stderr[-300:]}")
            continue
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(mp4), "-vf", "scale=540:-1,format=gray", "-f", "rawvideo", "-"],
                             capture_output=True).stdout
        fr = np.frombuffer(raw, np.uint8)
        h = 960
        fr = fr[: (len(fr) // (540 * h)) * 540 * h].reshape(-1, h, 540).astype(np.int16)
        d = np.diff(fr, axis=0)
        sig = np.where(np.abs(d) > 40, np.sign(d), 0)
        flips = np.zeros(sig.shape[1:], np.int16)
        last = np.zeros(sig.shape[1:], np.int16)
        for s in sig:
            flips += ((s != 0) & (last != 0) & (s != last)).astype(np.int16)
            last = np.where(s != 0, s, last)
        mask = flips >= 3
        # пиксели вспышек в зоне панели и субтитров не считаем: там цифры и текст меняются по смыслу
        mask[:110, :] = False
        cnt = int(mask.sum())
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "540x960", "-i", "-",
                        str(work / f"flicker_{f0}.png")], input=(mask * 255).astype(np.uint8).tobytes())
        if cnt > 60:
            ys, xs = np.nonzero(mask)
            bad.append(f"мерцание у кадра {f0}: {cnt} пикселей, около x={int(xs.mean()) * 2}, y={int(ys.mean()) * 2} "
                       f"(карта {work / f'flicker_{f0}.png'})")
    return bad


def norm(w: str) -> str:
    return re.sub(r"[^\wąćęłńóśźż]", "", w.lower())


def captions(job: str) -> list[str]:
    e = json.loads((ROOT / "public/jobs" / job / "edit.json").read_text(encoding="utf-8"))
    return [c["w"] for c in e["captions"] if c.get("w")]


def check_captions(folder: pathlib.Path, suf: str, job: str) -> list[str]:
    bad = []
    caps = captions(job)
    text = " ".join(caps)
    lines = (folder / f"lines{suf}.txt").read_text(encoding="utf-8")
    vocab = {norm(w) for w in lines.split()}
    unknown = []
    for w in caps:
        for part in w.split():
            n = norm(part)
            if not n or n.isdigit() or re.fullmatch(r"[\d,./%]+", part.strip(".,?!")) or n in {"zł", "zl", "h", "km", "l"}:
                continue
            if n not in vocab:
                unknown.append(part)
    if unknown:
        bad.append("субтитры: слов нет в репликах — проверь склейки и опечатки: " + ", ".join(dict.fromkeys(unknown)))
    fx = folder / "fixes.txt"
    if fx.exists():
        for row in fx.read_text(encoding="utf-8").splitlines():
            if "->" not in row:
                continue
            was, now = (x.strip() for x in row.split("->", 1))
            if was and was in text:
                bad.append(f"субтитры: осталось «{was}» (надо «{now}», fixes.txt)")
            if now and now not in text:
                bad.append(f"субтитры: нет «{now}» (fixes.txt)")
    return bad


def main() -> None:
    for st in (sys.stdout, sys.stderr):
        st.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("comp")
    ap.add_argument("folder")
    ap.add_argument("lang", nargs="?", default="ru")
    ap.add_argument("--final")
    ap.add_argument("--job")
    ap.add_argument("--no-flicker", action="store_true")
    a = ap.parse_args()
    folder = (ROOT / a.folder).resolve()
    suf = "" if a.lang == "ru" else f"_{a.lang}"
    props = folder / f"props{suf}.json"
    P = json.loads(props.read_text(encoding="utf-8"))
    bad: list[str] = []
    if not a.no_flicker:
        fps = 30
        L = P["lines"]
        picks = [L[k] for k in (1, len(L) // 3, (2 * len(L)) // 3, len(L) - 2) if 0 <= k < len(L)]
        at = [int(((l["s"] + l["e"]) / 2) * fps) for l in picks]
        bad += frames_flicker(a.comp, props, folder / "check", at)
    if a.job:
        bad += check_captions(folder, suf, a.job)
    if a.final:
        d = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.final],
                                 capture_output=True, text=True).stdout or 0)
        if abs(d - P["duration"]) > 4:
            bad.append(f"длина итога {d:.1f} с, а озвучки {P['duration']:.1f} с — монтаж что-то вырезал")
    if bad:
        print("НЕ ГОТОВО:")
        for b in bad:
            print(" •", b)
        sys.exit(1)
    print("ГОТОВО: мерцания нет, субтитры сходятся с репликами")


if __name__ == "__main__":
    main()
