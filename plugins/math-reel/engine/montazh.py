#!/usr/bin/env python
"""ИИ-монтажёр разговорных рилсов: сырое видео → готовый вертикальный рилс (Remotion).

Шаги (каждый кладёт результат в public/jobs/<имя>/, повторный запуск берёт готовое):
  1. prep       — видео в рабочую копию 30 к/с, звук: срез гула, шумодав, громкость -14 LUFS
  2. transcribe — речь в текст с таймкодами слов (faster-whisper, локально)
  3. plan       — нейросеть (claude -p) читает текст: какие дубли оставить, оговорки,
                  заголовки, акценты, вставки, настроение музыки
  4. build      — склейка по словам, субтитры, зумы, вставки, звуки → edit.json
  5. render     — Remotion собирает mp4

Запуск:  .venv/Scripts/python montazh.py путь/к/видео.mov
Пересборка после ручной правки plan.json:  ... montazh.py путь/к/видео.mov --from build
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
JOBS = PUBLIC / "jobs"
ASSETS = PUBLIC / "assets"
FPS = 30
STEPS = ["prep", "transcribe", "plan", "build", "render"]

# Слова-паразиты, которые выбрасываем всегда (если whisper их записал).
FILLERS = {"ээ", "эээ", "э", "эм", "эмм", "ммм", "мм", "хм", "ам", "аа", "uh", "um", "erm", "hmm"}


def log(msg: str) -> None:
    print(f"[монтажёр] {msg}", flush=True)


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=True, **kw)


def ffprobe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
        check=True, capture_output=True, text=True, encoding="utf-8").stdout
    return json.loads(out)


# ---------------------------------------------------------------- 1. prep
def step_prep(src: Path, job: Path, denoise: bool = True) -> None:
    proxy, wav = job / "proxy.mp4", job / "audio16k.wav"
    if proxy.exists() and wav.exists():
        return
    log("готовлю рабочую копию: 30 к/с, чистый звук, громкость -14 LUFS")
    # Короткая сторона → 1080 (кадр 9:16 вырезает Remotion), ключевой кадр каждую секунду — быстрая перемотка.
    vf = "fps=30,scale='if(gt(a,9/16),-2,1080)':'if(gt(a,9/16),1920,-2)':flags=lanczos,setsar=1"
    # голос из синтеза чистый: без шумодава, иначе он съедает звуки сцены (свист, щелчки)
    af = ("highpass=f=70,afftdn=nf=-25," if denoise else "") + "loudnorm=I=-14:TP=-1.5:LRA=11"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", vf, "-af", af,
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-g", "30", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(proxy)])
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vn", "-ac", "1", "-ar", "16000", str(wav)])


# ---------------------------------------------------------------- 2. transcribe
def step_transcribe(job: Path, model_name: str, lang: str | None, cloud: bool = False) -> None:
    out = job / "transcript.json"
    if out.exists():
        return
    if cloud:
        log("распознаю речь в облаке Modal (whisper large-v3, GPU)")
        import modal_cloud
        tr = modal_cloud.transcribe(job / "audio16k.wav", lang)
        out.write_text(json.dumps(tr, ensure_ascii=False, indent=1), encoding="utf-8")
        log(f"слов: {len(tr['words'])}, язык: {tr['language']}")
        if not tr["words"]:
            out.unlink()
            raise SystemExit("в записи не найдено речи — монтировать нечего (проверь звук)")
        return
    log(f"распознаю речь (faster-whisper {model_name}, процессор) — на минуту видео уходит ~1 мин")
    from faster_whisper import WhisperModel

    import wave

    import numpy as np

    with wave.open(str(job / "audio16k.wav"), "rb") as wf:   # свой разбор wav: av в faster-whisper капризен
        audio = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    # condition_on_previous_text=False: иначе whisper «склеивает» повторные дубли и теряет их.
    segments, info = model.transcribe(
        audio, language=lang, word_timestamps=True, beam_size=5,
        condition_on_previous_text=False, vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 300, "speech_pad_ms": 150})
    words = []
    for seg in segments:
        for w in seg.words or []:
            text = w.word.strip()
            if text:
                words.append({"i": len(words), "w": text, "s": round(w.start, 3), "e": round(w.end, 3),
                              "p": round(w.probability, 3)})
    out.write_text(json.dumps({"language": info.language, "duration": info.duration, "words": words},
                              ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"слов: {len(words)}, язык: {info.language}")
    if not words:
        out.unlink()
        raise SystemExit("в записи не найдено речи — монтировать нечего (проверь звук)")


def split_phrases(words: list[dict]) -> list[dict]:
    """Фразы — по паузам и концу предложения: на них нейросеть выбирает дубли."""
    phrases, cur = [], []
    for w in words:
        if cur:
            gap = w["s"] - cur[-1]["e"]
            ends = re.search(r"[.!?…]$", cur[-1]["w"]) is not None
            if gap >= 0.45 or (ends and gap >= 0.15) or len(cur) >= 28:
                phrases.append(cur)
                cur = []
        cur.append(w)
    if cur:
        phrases.append(cur)
    return [{"id": n, "a": p[0]["i"], "b": p[-1]["i"], "s": p[0]["s"], "e": p[-1]["e"],
             "text": " ".join(x["w"] for x in p)} for n, p in enumerate(phrases)]


# ---------------------------------------------------------------- 3. plan (нейросеть)
PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "keep_phrases": {"type": "array", "items": {"type": "integer"},
                         "description": "id фраз, которые остаются, в порядке показа"},
        "drop_words": {"type": "array", "items": {"type": "integer"},
                       "description": "номера слов внутри оставленных фраз, которые вырезать (оговорки, фальстарты, паразиты)"},
        "hook": {"type": "string", "description": "крючок на первые 2 с: 2–5 слов, можно пусто"},
        "titles": {"type": "array", "items": {"type": "object", "properties": {
            "phrase": {"type": "integer"}, "text": {"type": "string"}, "sub": {"type": "string"}},
            "required": ["phrase", "text"]}},
        "emphasis": {"type": "array", "items": {"type": "integer"},
                     "description": "номера ключевых слов, их подсветить в субтитрах"},
        "broll": {"type": "array", "items": {"type": "object", "properties": {
            "phrase": {"type": "integer"}, "query_en": {"type": "string"},
            "kind": {"type": "string", "enum": ["video", "image"]},
            "mode": {"type": "string", "enum": ["full", "card", "pip"]}},
            "required": ["phrase", "query_en", "kind", "mode"]}},
        "fix_words": {"type": "array", "items": {"type": "object", "properties": {
            "i": {"type": "integer"}, "w": {"type": "string"}}, "required": ["i", "w"]},
            "description": "ошибки распознавания в оставленных словах: номер слова и верное написание (для субтитров)"},
        "music_mood": {"type": "string", "enum": ["calm", "upbeat", "dramatic", "inspiring", "none"]},
        "notes": {"type": "string", "description": "что вырезано и почему, коротко"},
    },
    "required": ["keep_phrases", "drop_words", "hook", "titles", "emphasis", "broll", "fix_words", "music_mood",
                 "notes"],
}

PLAN_SYSTEM = """Ты — монтажёр-редактор коротких вертикальных роликов (Reels/Shorts/TikTok) с десятилетним опытом.
Тебе дают расшифровку сырой записи человека, говорящего в камеру: фразы с номерами и слова с номерами.
Человек часто повторяет одну и ту же мысль несколькими дублями, сбивается, начинает заново, говорит «так, ещё раз».

Твоя редактура:
1. Дубли: из нескольких попыток одной фразы оставь ОДНУ — обычно последнюю полную и чистую. Остальные — вон.
2. Выбрось фальстарты, оговорки, паразиты (ну, короче, как бы, э-э), служебные реплики («снимаю?», «ещё раз»),
   и всё, что не работает на мысль ролика. Ролик должен быть плотным: без воды, но смысл и интонация целы.
   Мелкие оговорки внутри хорошей фразы вырезай через drop_words (номера слов), а не выкидывай всю фразу.
3. Порядок keep_phrases — порядок показа; обычно хронологический. Сильную фразу-крючок можно поставить первой,
   только если смысл не ломается.
4. hook — 2–5 слов на экран в первые 2 секунды: интрига или выгода, не пересказ.
5. titles — 2–5 крупных заголовков на ключевых мыслях: 1–4 слова в text, sub — необязательное уточнение 1–3 слова.
   Не на каждой фразе. Язык — язык ролика.
6. emphasis — 1 ключевое слово на 6–10 слов (числа, итог, эмоция); только из оставленных слов.
7. broll — 0–6 вставок там, где речь о конкретном предмете, месте, действии или цифре, которые стоит показать.
   query_en — 2–4 английских слова для поиска стокового видео/фото (Pexels). mode=full — на весь кадр
   (короткая перебивка), card — карточка по центру на размытом фоне (показать предмет, скриншот),
   pip — небольшая карточка на уровне груди, лицо остаётся в кадре. Не ставь вставку на первую фразу.
8. fix_words — явные ошибки распознавания в оставленных словах (опечатки, слитно/раздельно, числа);
   пиши слово так, как оно должно стоять в субтитрах, с той же пунктуацией. По-русски обязательно восстанавливай «ё»
   (верёвка, её, делённый, расчёте). Субтитры — это ровно то, что звучит: не заменяй сказанное слово буквой, символом
   или другим словом (если сказано «зазор» — так и пиши; «два пи эр» → «2πR» можно, это то же самое).
   Чтобы склеить несколько распознанных слов в одно («2» «pi» «r» → «2πR», «6» «,28» → «6,28»), первому дай склеенный
   вид, остальным — пустую строку "". Обычное слово (земля как почва, а не планета) с заглавной не пиши.
9. music_mood — настроение подложки.
Отвечай строго по схеме."""


def call_claude(system: str, prompt: str, schema: dict, model: str) -> dict:
    claude = shutil.which("claude")
    if not claude:
        raise RuntimeError("claude CLI не найден в PATH")
    cmd = [claude, "-p", "--model", model, "--tools", "", "--strict-mcp-config",
           "--no-session-persistence", "--setting-sources", "", "--system-prompt", system,
           "--json-schema", json.dumps(schema, ensure_ascii=False), "--output-format", "json"]
    res = subprocess.run(cmd, input=prompt, capture_output=True, text=True, encoding="utf-8", timeout=600)
    if res.returncode != 0:
        raise RuntimeError(f"claude -p: {(res.stderr or res.stdout)[:400]}")
    payload = json.loads(res.stdout)
    if payload.get("is_error"):
        raise RuntimeError(f"claude -p: {payload.get('result')} (вход: `claude auth login`)")
    data = payload.get("structured_output")
    if not isinstance(data, dict):
        txt = payload.get("result", "")
        m = re.search(r"\{.*\}", txt, re.S)
        data = json.loads(m.group(0)) if m else {}
    return data


def heuristic_plan(phrases: list[dict], words: list[dict]) -> dict:
    """Без нейросети: оставить всё, выбросить паразитов (паузы уберёт build)."""
    return {"keep_phrases": [p["id"] for p in phrases], "drop_words": [], "hook": "", "titles": [],
            "emphasis": [], "broll": [], "music_mood": "calm", "notes": "без нейросети: только паузы"}


def step_plan(job: Path, model: str, no_llm: bool, brief: str) -> None:
    out = job / "plan.json"
    if out.exists():
        return
    tr = json.loads((job / "transcript.json").read_text(encoding="utf-8"))
    words = tr["words"]
    phrases = split_phrases(words)
    (job / "phrases.json").write_text(json.dumps(phrases, ensure_ascii=False, indent=1), encoding="utf-8")
    if no_llm or not words:
        plan = heuristic_plan(phrases, words)
    else:
        log(f"нейросеть читает расшифровку ({len(phrases)} фраз) и решает, что оставить")
        lines = []
        for p in phrases:
            ws = " ".join(f"{w['i']}:{w['w']}" for w in words[p["a"]:p["b"] + 1])
            lines.append(f"P{p['id']} [{p['s']:.1f}–{p['e']:.1f} с] {p['text']}\n   слова: {ws}")
        prompt = ("Расшифровка сырой записи (язык: %s).\n%s\n\n%s\n\nСделай план монтажа."
                  % (tr.get("language"), ("Пожелание автора: " + brief) if brief else "", "\n".join(lines)))
        try:
            plan = call_claude(PLAN_SYSTEM, prompt, PLAN_SCHEMA, model)
        except Exception as e:  # нет подписки / лимит — монтаж всё равно собирается
            log(f"нейросеть недоступна ({e}); собираю без неё")
            plan = heuristic_plan(phrases, words)
    out.write_text(json.dumps(plan, ensure_ascii=False, indent=1), encoding="utf-8")
    log("план: " + plan.get("notes", "")[:300])


# ---------------------------------------------------------------- 4. build
def pexels_search(query: str, kind: str) -> str | None:
    key = os.environ.get("PEXELS_API_KEY")
    if not key:
        return None
    base = "https://api.pexels.com/videos/search" if kind == "video" else "https://api.pexels.com/v1/search"
    url = f"{base}?{urllib.parse.urlencode({'query': query, 'orientation': 'portrait', 'per_page': 5})}"
    req = urllib.request.Request(url, headers={"Authorization": key, "User-Agent": "montazh/0.1"})
    data = json.loads(urllib.request.urlopen(req, timeout=20).read())
    if kind == "video":
        for v in data.get("videos", []):
            files = [f for f in v.get("video_files", []) if f.get("file_type") == "video/mp4" and f.get("height")]
            files.sort(key=lambda f: abs(f["height"] - 1920))
            if files:
                return files[0]["link"]
    else:
        for p in data.get("photos", []):
            return p["src"].get("portrait") or p["src"].get("large2x")
    return None


def fetch_broll(job: Path, item: dict, n: int) -> str | None:
    """Вставка: сначала своя папка public/assets/broll (имя файла содержит слово запроса), потом Pexels."""
    q = item["query_en"].lower()
    local = ASSETS / "broll"
    if local.exists():
        for f in sorted(local.iterdir()):
            if any(tok in f.stem.lower() for tok in q.split() if len(tok) > 3):
                return f.relative_to(PUBLIC).as_posix()
    try:
        url = pexels_search(item["query_en"], item["kind"])
    except Exception as e:
        log(f"Pexels: {e}")
        url = None
    if not url:
        return None
    ext = ".mp4" if item["kind"] == "video" else ".jpg"
    dst = job / f"broll_{n}{ext}"
    if not dst.exists():
        req = urllib.request.Request(url, headers={"User-Agent": "montazh/0.1"})
        dst.write_bytes(urllib.request.urlopen(req, timeout=60).read())
        if ext == ".mp4":   # стоковые ролики бывают 4K/25 к/с: приводим к 1080 и 30 к/с, без звука
            tmp = dst.with_suffix(".tmp.mp4")
            run(["ffmpeg", "-v", "error", "-y", "-i", str(dst), "-an", "-t", "8", "-vf",
                 "fps=30,scale=-2:1920", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", str(tmp)])
            tmp.replace(dst)
    return dst.relative_to(PUBLIC).as_posix()


def pick_music(mood: str) -> str | None:
    folder = ASSETS / "music"
    if mood == "none" or not folder.exists():
        return None
    files = sorted(f for f in folder.iterdir() if f.suffix.lower() in {".mp3", ".wav", ".m4a", ".aac"})
    if not files:
        return None
    by_mood = [f for f in files if mood in f.stem.lower()]
    return (by_mood or files)[0].relative_to(PUBLIC).as_posix()


ENV_HOP = 0.01  # шаг огибающей громкости, с


def audio_envelope(wav_path: Path):
    """Громкость (RMS, дБ) с шагом 10 мс и порог тишины для файла 16 кГц моно."""
    import wave
    import numpy as np
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        x = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    hop = int(sr * ENV_HOP)
    n = len(x) // hop
    if n == 0:
        return None
    frames = x[: n * hop].reshape(n, hop)
    db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-6)
    floor = float(np.percentile(db, 10))  # уровень пауз
    peak = float(np.percentile(db, 95))
    thr = max(floor + 8, peak - 38)       # выше — «звучит»
    return {"db": db, "thr": thr}


def _snap_to_audio(env, start: float, end: float, min_start: float, max_end: float) -> tuple[float, float]:
    db, thr = env["db"], env["thr"]
    n = len(db)

    def loud(t: float) -> bool:
        i = int(t / ENV_HOP)
        return 0 <= i < n and db[i] > thr

    # конец: пока звучит — вперёд, потом ещё 60 мс на затухание
    e = end
    while e < max_end and loud(e):
        e += ENV_HOP
    end = min(max(end, e + 0.06), max_end) if e > end else end
    # начало: пока звучит перед началом — назад, плюс 30 мс
    s = start
    while s > min_start and loud(s - ENV_HOP):
        s -= ENV_HOP
    if s < start:
        start = max(s - 0.03, min_start)
    return round(start, 3), round(end, 3)


def build_segments(words: list[dict], kept: list[int], duration: float,
                   pad_in: float, pad_out: float, max_gap: float, env=None) -> list[dict]:
    """Склейка по словам: соседние оставленные слова — один кусок, пауза длиннее max_gap — разрез."""
    segs: list[dict] = []
    kept_set = set(kept)
    for idx in kept:
        w = words[idx]
        last = segs[-1] if segs else None
        if last and idx == last["last"] + 1 and w["s"] - words[last["last"]]["e"] <= max_gap:
            last["last"] = idx
            continue
        segs.append({"first": idx, "last": idx})
    out = []
    for s in segs:
        a, b = words[s["first"]], words[s["last"]]
        prev_end = words[s["first"] - 1]["e"] if s["first"] > 0 else 0.0
        next_start = words[s["last"] + 1]["s"] if s["last"] + 1 < len(words) else duration
        lo = (prev_end + 0.02) if s["first"] - 1 not in kept_set else 0.0
        hi = (next_start - 0.05) if s["last"] + 1 not in kept_set else duration
        start = max(a["s"] - pad_in, lo, 0.0)
        end = min(b["e"] + pad_out, hi, duration)
        if env is not None:
            # Whisper ставит границы слова раньше/позже настоящего звука — двигаем склейку по громкости:
            # конец тянем, пока звучит (хвосты согласных), начало — назад, пока звучит (до 0,15 с).
            start, end = _snap_to_audio(env, start, end, max(lo, a["s"] - 0.15), min(hi, b["e"] + 0.45))
        if end - start >= 0.12:
            out.append({"in": round(start, 3), "out": round(end, 3), "first": s["first"], "last": s["last"]})
    return out


STYLES = {
    # Жирные субтитры по словам с подсветкой — классика Shorts/TikTok.
    "bold": {"accent": "#FFD23F", "captions": "bold", "titles": "serif", "progress": True},
    # Редакционный (по разбору Shorts Акимова, декабрь 2026): мелкие строчные субтитры по центру кадра,
    # ключевое слово — огромным сжатым шрифтом красным на уровне груди, заголовки-«афиши», без полосы прогресса.
    "editorial": {"accent": "#E8392B", "captions": "editorial", "titles": "poster", "progress": False},
}


def style_of(args) -> dict:
    st = dict(STYLES[args.style])
    if args.accent:
        st["accent"] = args.accent
    if args.captions:
        st["captions"] = args.captions
    return st


def step_build(job: Path, args) -> None:
    tr = json.loads((job / "transcript.json").read_text(encoding="utf-8"))
    plan = json.loads((job / "plan.json").read_text(encoding="utf-8"))
    phrases = json.loads((job / "phrases.json").read_text(encoding="utf-8"))
    words = tr["words"]
    meta = ffprobe(job / "proxy.mp4")
    v = next(s for s in meta["streams"] if s["codec_type"] == "video")
    duration = float(meta["format"]["duration"])

    drop = set(plan.get("drop_words", []))
    kept: list[int] = []  # порядок показа
    for pid in plan.get("keep_phrases", []):
        if 0 <= pid < len(phrases):
            p = phrases[pid]
            kept += [i for i in range(p["a"], p["b"] + 1)
                     if i not in drop and words[i]["w"].lower().strip(".,!?…") not in FILLERS]
    env = audio_envelope(job / "audio16k.wav") if (job / "audio16k.wav").exists() else None
    segs = build_segments(words, kept, duration, args.pad_in, args.pad_out, args.max_gap, env)

    # Выходная шкала: куски встык; слово → время в готовом ролике.
    t, word_out = 0.0, {}
    for n, s in enumerate(segs):
        s["at"] = round(t, 3)
        # Зум-перебивка: каждый второй кусок крупнее — прячет склейку («jump cut»).
        s["zoom"] = 1.0 if n % 2 == 0 else args.punch
        for i in range(s["first"], s["last"] + 1):
            if i in kept or i == s["first"]:
                word_out[i] = (round(s["at"] + words[i]["s"] - s["in"], 3), round(s["at"] + words[i]["e"] - s["in"], 3))
        t += s["out"] - s["in"]
    total = t

    emph = set(plan.get("emphasis", []))
    fixes = {f["i"]: f["w"] for f in plan.get("fix_words", [])}
    caps: list[dict] = []
    for i in kept:
        if i not in word_out:
            continue
        w = fixes.get(i, words[i]["w"])
        if not w.strip():  # пустое исправление = слово влито в предыдущее («2» + «pi» → «2π»)
            if caps:
                caps[-1]["e"] = word_out[i][1]
            continue
        caps.append({"w": w, "s": max(0.0, word_out[i][0]), "e": word_out[i][1], "em": i in emph})

    def phrase_span(pid: int) -> tuple[float, float] | None:
        if not (0 <= pid < len(phrases)):
            return None
        ts = [word_out[i] for i in range(phrases[pid]["a"], phrases[pid]["b"] + 1) if i in word_out and i in kept]
        return (ts[0][0], ts[-1][1]) if ts else None

    titles = []
    if plan.get("hook") and not args.no_titles:
        titles.append({"text": plan["hook"], "sub": "", "s": 0.0, "e": min(2.2, total), "kind": "hook"})
    for tt in ([] if args.no_titles else plan.get("titles", [])):
        sp = phrase_span(tt["phrase"])
        if sp and sp[0] > 2.3:
            titles.append({"text": tt["text"], "sub": tt.get("sub", ""), "s": sp[0],
                           "e": min(sp[0] + max(1.4, min(sp[1] - sp[0], 3.0)), total), "kind": "title"})

    broll = []
    if not args.no_broll:
        for n, b in enumerate(plan.get("broll", [])):
            sp = phrase_span(b["phrase"])
            if not sp or sp[0] < 1.5:
                continue
            src = fetch_broll(job, b, n)
            if not src:
                log(f"вставка «{b['query_en']}» — не нашлась (нет файла в assets/broll и ключа PEXELS_API_KEY)")
                continue
            kind = "video" if src.endswith(".mp4") else "image"
            dur = max(1.5, min(sp[1] - sp[0], 4.0 if b["mode"] == "pip" else 3.2))
            broll.append({"src": src, "kind": kind, "mode": b["mode"], "s": sp[0], "e": min(sp[0] + dur, total)})

    sfx = []
    whoosh, pop = ASSETS / "sfx" / "whoosh.wav", ASSETS / "sfx" / "pop.wav"
    if whoosh.exists():
        sfx += [{"src": "assets/sfx/whoosh.wav", "at": max(0.0, b["s"] - 0.12), "vol": 0.35} for b in broll]
    if pop.exists():
        sfx += [{"src": "assets/sfx/pop.wav", "at": tt["s"], "vol": 0.4} for tt in titles]

    edit = {
        "fps": FPS, "durationInFrames": max(1, round(total * FPS)),
        "video": {"src": (job / "proxy.mp4").relative_to(PUBLIC).as_posix(),
                  "width": int(v["width"]), "height": int(v["height"])},
        "segments": [{"in": s["in"], "out": s["out"], "at": s["at"], "zoom": s["zoom"]} for s in segs],
        "captions": caps, "titles": titles, "broll": broll, "sfx": sfx,
        "music": ({"src": m, "volume": args.music_volume}
                  if (m := (args.music or pick_music(plan.get("music_mood", "calm")))) else None),
        "style": style_of(args),
    }
    (job / "edit.json").write_text(json.dumps(edit, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"монтаж: {duration:.1f} с → {total:.1f} с, кусков {len(segs)}, заголовков {len(titles)}, "
        f"вставок {len(broll)}, музыка: {'да' if edit['music'] else 'нет (положи файлы в public/assets/music)'}")


# ---------------------------------------------------------------- 5. render
def step_render(job: Path, out: Path, concurrency: str | None, cloud: bool = False) -> None:
    if cloud:
        import modal_cloud
        modal_cloud.render(job, out, PUBLIC, int(concurrency or 8))
        log(f"готово: {out}")
        return
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    cmd = [npx, "remotion", "render", "src/index.ts", "Reel", str(out),
           f"--props={job / 'edit.json'}", "--codec=h264", "--crf=18", "--audio-bitrate=192k"]
    if concurrency:
        cmd.append(f"--concurrency={concurrency}")
    log("рендер Remotion …")
    run(cmd, cwd=ROOT)
    log(f"готово: {out}")


def _modal_ready() -> bool:
    try:
        import modal_cloud
        return modal_cloud.configured()
    except Exception as e:
        log(f"облако Modal недоступно ({type(e).__name__}: {e}) — считаю на этом компьютере")
        return False


def ensure_sfx() -> None:
    """Звуки перебивок синтезируем сами (без чужих прав): «вжух» и «пок»."""
    d = ASSETS / "sfx"
    d.mkdir(parents=True, exist_ok=True)
    if not (d / "whoosh.wav").exists():
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=d=0.45:c=pink:a=0.6",
             "-af", "highpass=f=400,lowpass=f=5000,afade=t=in:d=0.25:curve=exp,afade=t=out:st=0.25:d=0.2,volume=1.6",
             "-ar", "48000", str(d / "whoosh.wav")])
    if not (d / "pop.wav").exists():
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=880:d=0.09",
             "-af", "afade=t=out:st=0.01:d=0.08,volume=0.7", "-ar", "48000", str(d / "pop.wav")])


def main() -> None:
    for stream in (sys.stdout, sys.stderr):   # консоль Windows в cp1251
        try:
            stream.reconfigure(encoding="utf-8")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="ИИ-монтажёр разговорных рилсов")
    ap.add_argument("video", type=Path)
    ap.add_argument("-o", "--out", type=Path, help="готовый mp4 (по умолчанию out/<имя>.mp4)")
    ap.add_argument("--from", dest="from_step", choices=STEPS, default=None,
                    help="переделать начиная с шага (после ручной правки plan.json — build)")
    ap.add_argument("--brief", default="", help="пожелание к монтажу словами")
    ap.add_argument("--lang", default=None, help="язык речи (ru, pl, en); по умолчанию — сам")
    ap.add_argument("--whisper", default="large-v3-turbo", help="модель распознавания (small — быстрее)")
    ap.add_argument("--model", default="opus", help="модель Claude для плана")
    ap.add_argument("--no-llm", action="store_true", help="без нейросети: только паузы")
    ap.add_argument("--no-broll", action="store_true")
    ap.add_argument("--no-titles", action="store_true",
                    help="без заголовков и крючка (когда текст уже нарисован в самом видео)")
    ap.add_argument("--style", default="bold", choices=sorted(STYLES), help="стиль оформления")
    ap.add_argument("--accent", default=None, help="цвет акцентов (по умолчанию — из стиля)")
    ap.add_argument("--captions", default=None, choices=["bold", "minimal", "editorial", "none"])
    ap.add_argument("--punch", type=float, default=1.12, help="зум перебивки")
    ap.add_argument("--max-gap", type=float, default=0.35, help="пауза длиннее — вырезать, с")
    ap.add_argument("--pad-in", type=float, default=0.06)
    ap.add_argument("--pad-out", type=float, default=0.22)
    ap.add_argument("--music-volume", type=float, default=0.12)
    ap.add_argument("--music", default=None, help="файл подложки в public/ (например sfx/air.wav), вместо выбора по настроению")
    ap.add_argument("--no-denoise", action="store_true", help="не чистить шум голоса (озвучка синтезом уже чистая)")
    ap.add_argument("--concurrency", default=None)
    ap.add_argument("--stop-after", choices=STEPS, help="остановиться после шага (например plan — поправить план руками)")
    ap.add_argument("--local", action="store_true", help="всё на этом компьютере, без облака Modal")
    args = ap.parse_args()

    src = args.video.resolve()
    if not src.exists():
        sys.exit(f"нет файла {src}")
    name = re.sub(r"[^\w\-]+", "_", src.stem, flags=re.U).strip("_") or "video"
    job = JOBS / name
    job.mkdir(parents=True, exist_ok=True)
    # Переделка с шага: стираем его результат и всё после.
    produced = {"prep": ["proxy.mp4", "audio16k.wav"], "transcribe": ["transcript.json"],
                "plan": ["plan.json", "phrases.json"], "build": ["edit.json"], "render": []}
    for st in (STEPS[STEPS.index(args.from_step):] if args.from_step else []):
        for f in produced[st]:
            (job / f).unlink(missing_ok=True)
    ensure_sfx()
    out = (args.out or ROOT / "out" / f"{name}.mp4").resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    cloud = not args.local and _modal_ready()
    log("тяжёлые шаги — в облаке Modal" if cloud else "всё считаю на этом компьютере")
    steps = [lambda: step_prep(src, job, not args.no_denoise), lambda: step_transcribe(job, args.whisper, args.lang, cloud),
             lambda: step_plan(job, args.model, args.no_llm, args.brief), lambda: step_build(job, args),
             lambda: step_render(job, out, args.concurrency, cloud)]
    first = STEPS.index(args.from_step) if args.from_step else 0
    for k, (name, fn) in enumerate(zip(STEPS, steps)):
        if k < first:  # с --from более ранние шаги не трогаем (их результаты уже лежат в job)
            continue
        fn()
        if name == args.stop_after:
            log(f"остановился после шага {name}: {job}")
            return


if __name__ == "__main__":
    main()
