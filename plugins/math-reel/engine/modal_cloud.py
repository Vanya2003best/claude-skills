"""Тяжёлые шаги монтажёра в облаке Modal: ноутбук только отправляет файлы.

  * Распознавание — faster-whisper large-v3 на GPU T4 (локально — turbo на процессоре, в разы дольше).
  * Рендер — Remotion в контейнере на 8 ядер (Chrome headless + ffmpeg), готовый mp4 возвращается сюда.

    .venv/Scripts/python modal_cloud.py deploy      # собрать образы и развернуть приложение `montazh` (~5 мин, один раз)
    .venv/Scripts/python modal_cloud.py versions    # что стоит в образе рендера
    .venv/Scripts/python modal_cloud.py render MathRope test/math/props_pl.json test/math/raw_math_pl.mp4
                                                    # любая композиция по props (анимация «сырого» ролика)

montazh.py зовёт transcribe() и render() сам, если есть ~/.modal.toml (флаг --local — всё на ноутбуке).
Аккаунт — активный профиль ~/.modal.toml или MODAL_PROFILE=<имя>.
Цены modal.com/pricing (2026-10-12): T4 $0.000164/с, CPU $0.0000131/ядро/с, RAM $0.00000222/ГиБ/с.
"""
from __future__ import annotations

import hashlib
import json
import os
import pathlib
import sys
import time
from pathlib import Path

import modal

APP_NAME = "montazh"
ROOT = pathlib.Path(__file__).resolve().parent
GPU_PRICE, CPU_PRICE, RAM_PRICE = 0.000164, 0.0000131, 0.00000222
W_CPU, W_MEM = 2.0, 8192
R_CPU, R_MEM = 8.0, 16384          # рендер: 8 физических ядер = 8 вкладок Chrome

whisper_image = (
    modal.Image.from_registry("nvidia/cuda:12.4.1-cudnn-runtime-ubuntu22.04", add_python="3.11")
    .pip_install("faster-whisper==1.2.1", "numpy")
)

# Зависимости Chrome headless shell для Remotion (remotion.dev/docs/miscellaneous/linux-dependencies).
render_image = (
    modal.Image.from_registry("node:22.14.0-bookworm-slim", add_python="3.12")
    .apt_install(
        "ca-certificates", "ffmpeg", "libnss3", "libdbus-1-3", "libatk1.0-0", "libatk-bridge2.0-0", "libgbm1",
        "libasound2", "libxrandr2", "libxkbcommon0", "libxfixes3", "libxcomposite1", "libxdamage1", "libpango-1.0-0",
        "libcairo2", "libcups2", "libdrm2", "libxshmfence1", "fonts-noto-core", "fonts-noto-color-emoji", "fontconfig")
    .add_local_file(str(ROOT / "package.json"), "/app/package.json", copy=True)
    .add_local_file(str(ROOT / "package-lock.json"), "/app/package-lock.json", copy=True)
    .run_commands("cd /app && npm ci --no-audit --no-fund && npx remotion browser ensure")
    .add_local_file(str(ROOT / "tsconfig.json"), "/app/tsconfig.json")
    .add_local_file(str(ROOT / "remotion.config.ts"), "/app/remotion.config.ts")
    .add_local_dir(str(ROOT / "src"), "/app/src")          # код композиции — при каждом запуске, без пересборки
)

app = modal.App(APP_NAME)
models_vol = modal.Volume.from_name("montazh-models", create_if_missing=True)
files_vol = modal.Volume.from_name("montazh-files", create_if_missing=True)


# ---------------------------------------------------------------- облако
@app.cls(image=whisper_image, gpu="T4", cpu=W_CPU, memory=W_MEM, volumes={"/models": models_vol},
         scaledown_window=30, timeout=1800, max_containers=2)
class Whisper:
    @modal.enter()
    def load(self):
        from faster_whisper import WhisperModel
        t = time.time()
        self.model = WhisperModel("large-v3", device="cuda", compute_type="float16", download_root="/models")
        models_vol.commit()
        self.load_s = round(time.time() - t, 1)

    @modal.method()
    def transcribe(self, wav: bytes, language: str | None) -> dict:
        import io
        t = time.time()
        segs, info = self.model.transcribe(
            io.BytesIO(wav), language=language, word_timestamps=True, beam_size=5,
            condition_on_previous_text=False, vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 300, "speech_pad_ms": 150})
        words = []
        for s in segs:
            for w in s.words or []:
                text = str(w.word).strip()
                if text:
                    words.append({"i": len(words), "w": text, "s": round(float(w.start), 3),
                                  "e": round(float(w.end), 3), "p": round(float(w.probability), 3)})
        return {"language": str(info.language), "duration": round(float(info.duration), 3), "words": words,
                "call_s": round(time.time() - t, 2), "load_s": self.load_s}


# Композиции с 3D (three.js): им нужен программный WebGL в контейнере без GPU. Список — на всякий случай;
# любая src/<Комп>.tsx, где есть @remotion/three, получает его и так.
GL_COMPS = {"TreeShadow"}


def _needs_gl(comp: str, src: pathlib.Path) -> bool:
    f = src / f"{comp}.tsx"
    return comp in GL_COMPS or (f.exists() and "@remotion/three" in f.read_text(encoding="utf-8", errors="ignore"))

@app.function(image=render_image, cpu=(R_CPU, R_CPU), memory=(R_MEM, R_MEM), volumes={"/files": files_vol},
              timeout=3600, max_containers=4)
def render_remote(manifest: list[list[str]], props_rel: str, concurrency: int, comp: str = "Reel") -> dict:
    """manifest: [[путь в public/, sha256], …] → файлы из /files/cas → композиция comp в Remotion → mp4 байтами."""
    import shutil
    import subprocess
    t0 = time.time()
    files_vol.reload()
    pub = pathlib.Path("/app/public")
    shutil.rmtree(pub, ignore_errors=True)
    for rel, sha in manifest:
        dst = pub / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f"/files/cas/{sha}", dst)   # копия: ссылки Remotion при сборке пропускает (404)
    out = pathlib.Path("/tmp/out.mp4")
    t1 = time.time()
    p = subprocess.run(["npx", "remotion", "render", "src/index.ts", comp, str(out), f"--props={pub / props_rel}",
                        "--codec=h264", "--crf=18", "--audio-bitrate=192k", f"--concurrency={concurrency}", *(["--gl=swangle"] if _needs_gl(comp, pathlib.Path("/app/src")) else [])],
                       cwd="/app", capture_output=True, text=True)
    ls = subprocess.run("find /app/public -maxdepth 4 | head -20; ls -la /app", shell=True, capture_output=True,
                        text=True).stdout
    full = p.stdout + p.stderr
    res = {"rc": p.returncode, "log": ls + "\n" + full[:2500] + "\n…\n" + full[-1500:], "render_s": round(time.time() - t1, 1),
           "container_s": round(time.time() - t0, 1)}
    if p.returncode == 0 and out.exists():
        res["mp4"] = out.read_bytes()
    return res


@app.function(image=render_image, cpu=0.25, memory=512, timeout=600)
def versions_remote() -> dict:
    import subprocess
    sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True, cwd="/app").stdout.strip()
    return {"node": sh("node -v"), "remotion": sh("npx remotion --version 2>/dev/null | tail -1"),
            "ffmpeg": sh("ffmpeg -hide_banner -version | head -1"), "nproc": sh("nproc")}


# ---------------------------------------------------------------- ноутбук
def configured() -> bool:
    if os.environ.get("MODAL_TOKEN_ID") and os.environ.get("MODAL_TOKEN_SECRET"):
        return True
    cfg = pathlib.Path(os.environ.get("MODAL_CONFIG_PATH") or pathlib.Path.home() / ".modal.toml")
    return cfg.exists() and "token_id" in cfg.read_text(encoding="utf-8", errors="replace")


def deploy() -> None:
    print("[облако] разворачиваю приложение montazh (первый раз ~5 мин на сборку образов)…", flush=True)
    with modal.enable_output():
        app.deploy(name=APP_NAME)


def _src_hash() -> str:
    h = hashlib.sha256()
    for f in sorted((ROOT / "src").rglob("*")) + [ROOT / "remotion.config.ts", ROOT / "package-lock.json", Path(__file__)]:
        if f.is_file():
            h.update(f.as_posix().encode() + f.read_bytes())
    return h.hexdigest()


def _ensure_fresh() -> None:
    """Код композиции попадает в облако при развёртывании: поменялся src/ — развернуть заново (~20 с)."""
    mark = ROOT / ".modal_deployed"
    cur = _src_hash()
    if not mark.exists() or mark.read_text() != cur:
        deploy()
        mark.write_text(cur)


def _lookup(name: str, kind: str):
    for attempt in (0, 1):
        try:
            obj = modal.Cls.from_name(APP_NAME, name) if kind == "cls" else modal.Function.from_name(APP_NAME, name)
            obj.hydrate()
            return obj
        except (modal.exception.NotFoundError, modal.exception.ExecutionError):
            if attempt:
                raise
            deploy()


def transcribe(wav: pathlib.Path, language: str | None) -> dict:
    t = time.time()
    r = _lookup("Whisper", "cls")().transcribe.remote(wav.read_bytes(), language)
    rate = GPU_PRICE + W_CPU * CPU_PRICE + W_MEM / 1024 * RAM_PRICE
    cost = (r["call_s"] + r["load_s"] + 30) * rate          # + загрузка модели и 30 с простоя
    print(f"[облако] whisper large-v3 на T4: {r['call_s']} с (+загрузка {r['load_s']} с), всего "
          f"{time.time() - t:.0f} с, ≈ ${cost:.4f}", flush=True)
    return {k: r[k] for k in ("language", "duration", "words")}


def _sync(paths: list[pathlib.Path], public: pathlib.Path) -> list[list[str]]:
    """Загрузить в том только то, чего там ещё нет (по sha256): повторный рендер шлёт килобайты."""
    rows, todo = [], {}
    for p in paths:
        sha = hashlib.sha256(p.read_bytes()).hexdigest()
        rows.append([p.relative_to(public).as_posix(), sha])
        todo[sha] = p
    try:
        have = {e.path.rsplit("/", 1)[-1] for e in files_vol.listdir("/cas")}
    except Exception:
        have = set()
    missing = {s: p for s, p in todo.items() if s not in have}
    if missing:
        mb = sum(p.stat().st_size for p in missing.values()) / 1048576
        print(f"[облако] отправляю {len(missing)} файлов, {mb:.1f} МБ", flush=True)
        with files_vol.batch_upload(force=True) as b:
            for sha, p in missing.items():
                b.put_file(str(p), f"/cas/{sha}")
    return rows


def _run_render(files: list[pathlib.Path], props: pathlib.Path, out: pathlib.Path, public: pathlib.Path,
                concurrency: int, comp: str) -> None:
    t = time.time()
    _ensure_fresh()
    manifest = _sync(files, public)
    print(f"[облако] рендер {comp} на 8 ядрах …", flush=True)
    r = _lookup("render_remote", "fn").remote(manifest, props.relative_to(public).as_posix(), concurrency, comp)
    cost = r["container_s"] * (R_CPU * CPU_PRICE + R_MEM / 1024 * RAM_PRICE)
    if r["rc"] != 0 or "mp4" not in r:
        raise RuntimeError("рендер в облаке упал:\n" + r["log"][-2000:])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(r["mp4"])
    print(f"[облако] рендер {r['render_s']} с, всего {time.time() - t:.0f} с, ≈ ${cost:.4f}", flush=True)


def render_comp(comp: str, props_file: pathlib.Path, out: pathlib.Path, public: pathlib.Path,
                concurrency: int = 8) -> None:
    """Любая композиция (например, анимация MathRope): props кладутся в public/_props/, с собой — все файлы
    из public/, на которые props ссылаются строкой (озвучка, картинки)."""
    props = json.loads(props_file.read_text(encoding="utf-8"))
    refs: set[str] = set()

    def walk(v):
        if isinstance(v, str) and v and (public / v).is_file():
            refs.add(v)
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    walk(props)
    dst = public / "_props" / (hashlib.sha256(props_file.read_bytes()).hexdigest()[:12] + ".json")
    dst.parent.mkdir(exist_ok=True)
    dst.write_bytes(props_file.read_bytes())
    _run_render([public / r for r in sorted(refs)] + [dst], dst, out, public, concurrency, comp)


def render(job: pathlib.Path, out: pathlib.Path, public: pathlib.Path, concurrency: int = 8) -> None:
    edit = json.loads((job / "edit.json").read_text(encoding="utf-8"))
    refs = {edit["video"]["src"], *(b["src"] for b in edit["broll"]), *(s["src"] for s in edit["sfx"])}
    if edit.get("music"):
        refs.add(edit["music"]["src"])
    files = [public / r for r in sorted(refs) if (public / r).exists()] + [job / "edit.json"]
    t = time.time()
    _ensure_fresh()
    manifest = _sync(files, public)
    print("[облако] рендер Remotion на 8 ядрах …", flush=True)
    r = _lookup("render_remote", "fn").remote(manifest, (job / "edit.json").relative_to(public).as_posix(),
                                               concurrency)
    cost = r["container_s"] * (R_CPU * CPU_PRICE + R_MEM / 1024 * RAM_PRICE)
    if r["rc"] != 0 or "mp4" not in r:
        raise RuntimeError("рендер в облаке упал:\n" + r["log"][-2000:])
    out.write_bytes(r["mp4"])
    print(f"[облако] рендер {r['render_s']} с, всего {time.time() - t:.0f} с, ≈ ${cost:.4f}", flush=True)


if __name__ == "__main__":
    for st in (sys.stdout, sys.stderr):
        try:
            st.reconfigure(encoding="utf-8")
        except Exception:
            pass
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "deploy":
        deploy()
        (ROOT / ".modal_deployed").write_text(_src_hash())
    elif cmd == "render" and len(sys.argv) >= 5:
        render_comp(sys.argv[2], pathlib.Path(sys.argv[3]).resolve(), pathlib.Path(sys.argv[4]).resolve(), ROOT / "public")
    elif cmd == "versions":
        print(json.dumps(_lookup("versions_remote", "fn").remote(), ensure_ascii=False, indent=1))
    else:
        print(__doc__)
