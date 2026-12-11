"""Озвучка ролика по репликам: <папка>/lines.txt (или lines_pl.txt) → Fish (кэш по тексту) → голос + timing + props.

    .venv/Scripts/python tools/reel_voice.py test/tree          # русский
    .venv/Scripts/python tools/reel_voice.py test/tree pl       # польский
    .venv/Scripts/python tools/reel_voice.py test/tree pl <id>  # другой голос Fish
Голос → public/jobs/<имя папки>_src/voice{_pl}.wav; timing/props{_pl}.json — в папку ролика.
Реплики озвучиваются по 2 параллельно; уже озвученные берутся из <папка>/tts_cache.
"""
import hashlib, json, pathlib, subprocess, sys

HERE = pathlib.Path(sys.argv[1]).resolve()
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import fish_tts  # noqa: E402

LANG = sys.argv[2] if len(sys.argv) > 2 else "ru"
VOICES = {"ru": "48ec28a45588422b977a86460c11977f",  # «Энергичный Рассказчик»
          "pl": "48df424f77cb4aa9b459161ac858e1ef"}  # «POLISH» (#SHORT) — выбран Ваней 11.12, похож на голос hejMietek
_chosen = pathlib.Path(__file__).resolve().parent.parent / "voices.json"   # выбор человека: tools/voice_pick.py --set
_chosen = json.loads(_chosen.read_text(encoding="utf-8")) if _chosen.exists() else {}
# порядок: третий аргумент → voices.json → голоса автора скилла
VOICE = sys.argv[3] if len(sys.argv) > 3 else (_chosen.get(LANG) or {}).get("id") or VOICES.get(LANG)
if not VOICE:
    sys.exit(f"для языка {LANG} голос не выбран: .venv/Scripts/python tools/voice_pick.py {LANG}, потом --set <id>")
SUF = "" if LANG == "ru" else f"_{LANG}"
LEAD, GAP, TAIL, SR = 0.4, 0.5, 1.1, 48000

lines = [l.strip() for l in (HERE / f"lines{SUF}.txt").read_text(encoding="utf-8").splitlines() if l.strip()]
cache = HERE / "tts_cache"
cache.mkdir(exist_ok=True)
def _fill(text: str) -> None:
    mp3 = cache / (hashlib.sha1(f"{VOICE}|{text}".encode()).hexdigest()[:16] + ".mp3")
    for _ in range(3):
        if mp3.exists():
            return
        try:
            print(f"[fish] {text[:60]}", flush=True)
            fish_tts.say(text, VOICE, mp3)
        except Exception as e:  # обрыв у бесплатного Fish — повтор
            print(f"[fish] повтор: {e}", flush=True)


import concurrent.futures as _cf  # noqa: E402
with _cf.ThreadPoolExecutor(2) as _ex:
    list(_ex.map(_fill, lines))
parts, timing, t = [], [], LEAD
for n, text in enumerate(lines):
    mp3 = cache / (hashlib.sha1(f"{VOICE}|{text}".encode()).hexdigest()[:16] + ".mp3")
    if not mp3.exists():
        print(f"[fish] {n:02d}: {text[:60]}", flush=True)
        fish_tts.say(text, VOICE, mp3)
    wav = cache / (mp3.stem + ".wav")
    if not wav.exists():
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(mp3), "-ac", "1", "-ar", str(SR), str(wav)], check=True)
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(wav)],
                               capture_output=True, text=True, check=True).stdout)
    timing.append({"s": round(t, 3), "e": round(t + dur, 3)})
    parts.append((t, wav))
    t += dur + GAP
duration = round(t - GAP + TAIL, 3)

# Склейка: тишина нужной длины + реплики по своим местам (adelay), без обрезки хвостов.
inputs, filt = [], []
for k, (start, wav) in enumerate(parts):
    inputs += ["-i", str(wav)]
    ms = int(round(start * 1000))
    filt.append(f"[{k}:a]adelay={ms}|{ms}[a{k}]")
mix = "".join(f"[a{k}]" for k in range(len(parts)))
filt.append(f"{mix}amix=inputs={len(parts)}:normalize=0,apad,atrim=0:{duration}[out]")
out_dir = ROOT / "public" / "jobs" / f"{HERE.name}_src"
out_dir.mkdir(parents=True, exist_ok=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filt), "-map", "[out]",
                "-ar", str(SR), "-ac", "1", str(out_dir / f"voice{SUF}.wav")], check=True)
(HERE / f"timing{SUF}.json").write_text(json.dumps({"lines": timing, "duration": duration}), encoding="utf-8")
(HERE / f"props{SUF}.json").write_text(json.dumps({"lines": timing, "duration": duration, "lang": LANG,
                                                  "voice": f"jobs/{HERE.name}_src/voice{SUF}.wav",
                                                  # звуки сцены (tools/make_sfx.py): ссылки нужны, чтобы облако взяло файлы
                                                  "sfx": {f.stem: f"sfx/{f.name}" for f in sorted((ROOT / "public" / "sfx").glob("*.wav"))}}),
                                 encoding="utf-8")
print(f"[voice] {len(lines)} реплик, {duration} с")
