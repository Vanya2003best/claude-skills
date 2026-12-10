"""Рендер композиции (анимация «сырого» ролика): в облаке Modal, если он подключён, иначе на этом компьютере.

    .venv/Scripts/python tools/render.py <Комп> test/<имя>/props.json test/<имя>/raw_<имя>.mp4 [--local] [--frames 0-90]

На ПК 3D идёт через --gl=angle (видеокарта). 90 с ролика на обычном ПК — примерно 10–30 мин.
"""
from __future__ import annotations

import argparse
import pathlib
import shutil
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def needs_gl(comp: str) -> bool:
    f = ROOT / "src" / f"{comp}.tsx"
    return f.exists() and "@remotion/three" in f.read_text(encoding="utf-8", errors="ignore")


def main() -> None:
    for st in (sys.stdout, sys.stderr):
        st.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("comp")
    ap.add_argument("props")
    ap.add_argument("out")
    ap.add_argument("--local", action="store_true", help="не облако, а этот компьютер")
    ap.add_argument("--frames", help="только часть кадров, например 0-90 (проба)")
    a = ap.parse_args()
    props, out = pathlib.Path(a.props).resolve(), pathlib.Path(a.out).resolve()

    cloud = False
    if not a.local and not a.frames:
        try:
            import modal_cloud
            cloud = modal_cloud.configured()
        except Exception:
            cloud = False
    if cloud:
        modal_cloud.render_comp(a.comp, props, out, ROOT / "public")
        return

    npx = shutil.which("npx") or shutil.which("npx.cmd")
    cmd = [npx, "remotion", "render", "src/index.ts", a.comp, str(out), f"--props={props}",
           "--codec=h264", "--crf=18", "--audio-bitrate=192k"]
    if needs_gl(a.comp):
        cmd.append("--gl=angle")
    if a.frames:
        cmd.append(f"--frames={a.frames}")
    print(f"[рендер на этом ПК] {a.comp} → {out}", flush=True)
    t = time.time()
    r = subprocess.run(cmd, cwd=ROOT)
    if r.returncode:
        sys.exit(r.returncode)
    print(f"[рендер на этом ПК] готово за {(time.time() - t) / 60:.1f} мин: {out}", flush=True)


if __name__ == "__main__":
    main()
