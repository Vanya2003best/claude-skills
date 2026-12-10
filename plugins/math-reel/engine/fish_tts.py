"""Озвучка через Fish Audio. Ключ — FISH_API_KEY в .env, модель s3-pro-free ($0).

    .venv/Scripts/python fish_tts.py voices ru [запрос]     # голоса библиотеки
    .venv/Scripts/python fish_tts.py say VOICE_ID "текст" out.mp3
"""
import http.client, json, os, pathlib, sys, time, urllib.parse, urllib.request, urllib.error

ROOT = pathlib.Path(__file__).resolve().parent
ENV = dict(l.split("=", 1) for l in (ROOT / ".env").read_text(encoding="utf-8").splitlines() if "=" in l) \
    if (ROOT / ".env").exists() else {}
KEY = (os.environ.get("FISH_API_KEY") or ENV.get("FISH_API_KEY", "")).strip()
MODEL = (os.environ.get("FISH_MODEL") or ENV.get("FISH_MODEL", "s3-pro-free")).strip()


def voices(lang: str, title: str | None = None) -> list[dict]:
    params = {"page_size": 30, "page_number": 1, "language": lang, "sort_by": "score"}
    if title:
        params["title"] = title
    req = urllib.request.Request("https://api.fish.audio/model?" + urllib.parse.urlencode(params),
                                 headers={"Authorization": f"Bearer {KEY}"})
    return json.load(urllib.request.urlopen(req, timeout=30)).get("items", [])


def say(text: str, voice: str, out: pathlib.Path, speed: float = 1.0) -> None:
    body = {"text": text, "reference_id": voice, "format": "mp3", "mp3_bitrate": 192,
            "prosody": {"speed": speed, "volume": 0}, "temperature": 0.7, "top_p": 0.7,
            "chunk_length": 200, "normalize": True, "latency": "normal"}
    for attempt in range(8):
        req = urllib.request.Request("https://api.fish.audio/v1/tts", data=json.dumps(body).encode("utf-8"),
                                     method="POST", headers={"Authorization": f"Bearer {KEY}", "model": MODEL,
                                                             "Content-Type": "application/json"})
        try:
            out.write_bytes(urllib.request.urlopen(req, timeout=120).read())
            return
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:200]
            if e.code in (401, 402):
                sys.exit(f"Fish API {e.code}: {msg}")
            print(f"  Fish {e.code}: {msg} — повтор через {10 * (attempt + 1)} с", flush=True)
            time.sleep(10 * (attempt + 1))
        except (OSError, http.client.HTTPException) as e:  # обрыв ответа, таймаут, сброс соединения
            print(f"  Fish: связь оборвалась ({type(e).__name__}) — повтор через {10 * (attempt + 1)} с", flush=True)
            time.sleep(10 * (attempt + 1))
    sys.exit("Fish API: 8 отказов подряд")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if sys.argv[1:2] == ["voices"]:
        for m in voices(sys.argv[2] if len(sys.argv) > 2 else "ru", sys.argv[3] if len(sys.argv) > 3 else None):
            d = (m.get("description") or "").replace("\n", " ")[:80]
            print(f"{m['_id']} | {m.get('title')!r} | {m.get('tags')} | uses={m.get('task_count')} | {d}")
    elif sys.argv[1:2] == ["say"]:
        say(sys.argv[3], sys.argv[2], pathlib.Path(sys.argv[4]))
    else:
        print(__doc__)
