"""Подобрать голос Fish Audio: образцы одной фразой → послушать → выбрать.

    .venv/Scripts/python tools/voice_pick.py ru                      # 6 лучших голосов языка
    .venv/Scripts/python tools/voice_pick.py pl lektor narrator       # искать по словам в названии
    .venv/Scripts/python tools/voice_pick.py ru --text "Своя фраза" --n 8
    .venv/Scripts/python tools/voice_pick.py ru --set <id> --name "Как назвать"   # выбрать: пишет voices.json

Образцы — out/voices_<язык>/<N>_<название>.mp3, список с id — там же list.txt. Выбранные голоса — voices.json в корне
рабочей папки; tools/reel_voice.py берёт голос оттуда.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
VOICES_JSON = ROOT / "voices.json"
TEXT = {
    "ru": "Дерево у дома надо спилить. Упадёт оно на крышу или нет? Двенадцать метров восемьдесят сантиметров делим "
          "на метр шестьдесят — выходит ровно восемь!",
    "pl": "Drzewo przy domu trzeba ściąć. Spadnie na dach czy nie? Dwanaście metrów osiemdziesiąt centymetrów dzielimy "
          "przez metr sześćdziesiąt — wychodzi równo osiem!",
    "en": "The tree next to the house has to come down. Will it hit the roof or not? Twelve point eight meters divided "
          "by one point six — exactly eight!",
}


def main() -> None:
    for st in (sys.stdout, sys.stderr):
        st.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("lang")
    ap.add_argument("words", nargs="*", help="слова для поиска в названии голоса")
    ap.add_argument("--text")
    ap.add_argument("--n", type=int, default=6)
    ap.add_argument("--set", dest="set_id")
    ap.add_argument("--name", default="")
    a = ap.parse_args()

    if a.set_id:
        cur = json.loads(VOICES_JSON.read_text(encoding="utf-8")) if VOICES_JSON.exists() else {}
        cur[a.lang] = {"id": a.set_id, "name": a.name}
        VOICES_JSON.write_text(json.dumps(cur, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"голос для «{a.lang}»: {a.name or a.set_id} → voices.json")
        return

    import fish_tts
    text = a.text or TEXT.get(a.lang)
    if not text:
        sys.exit(f"для языка {a.lang} нет готовой фразы — дай свою: --text \"…\"")
    seen: dict[str, dict] = {}
    for q in (a.words or [None]):
        for v in fish_tts.voices(a.lang, q):
            seen.setdefault(v["_id"], v)
    pick = sorted(seen.values(), key=lambda v: -(v.get("task_count") or 0))[: a.n]
    if not pick:
        sys.exit("Fish ничего не нашёл — попробуй другие слова")
    out = ROOT / "out" / f"voices_{a.lang}"
    out.mkdir(parents=True, exist_ok=True)

    def go(item: tuple[int, dict]) -> str:
        k, v = item
        slug = re.sub(r"[^\w]+", "_", v["title"], flags=re.U).strip("_")[:30] or v["_id"][:8]
        f = out / f"{k}_{slug}.mp3"
        if not f.exists():
            fish_tts.say(text, v["_id"], f)
        return f.name

    with cf.ThreadPoolExecutor(2) as ex:
        names = list(ex.map(go, enumerate(pick, 1)))
    lines = []
    for (k, v), name in zip(enumerate(pick, 1), names):
        desc = (v.get("description") or "").replace("\n", " ")[:90]
        lines.append(f"{k}. {v['title']} — id {v['_id']} — использований {v.get('task_count', 0)} — {desc} — файл {name}")
    (out / "list.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    print(f"\nобразцы: {out}")


if __name__ == "__main__":
    main()
