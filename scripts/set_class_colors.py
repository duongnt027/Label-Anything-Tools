#!/usr/bin/env python3
"""Set class colors of a task through the app API.

Classes listed in the color dict get that color; every other class of the task
gets a random color that does not clash with any color in the dict (or with
each other).

Usage:
    python scripts/set_class_colors.py --task 6 --colors colors.json
    python scripts/set_class_colors.py --task 6 --colors '{"car": "#ff0000", "person": "#00ff00"}'
    python scripts/set_class_colors.py --task 6 --colors colors.json --dry-run

colors.json: {"car": "#ff0000", "person": "#00ff00"}
"""

import argparse
import colorsys
import json
import os
import random
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# Random colors must be at least this far (RGB euclidean, 0..441) from every used color.
MIN_DISTANCE = 60


def request(base_url: str, method: str, path: str, token: str | None = None, *, json_body=None, form=None):
    headers = {}
    data = None
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if json_body is not None:
        data = json.dumps(json_body).encode()
        headers["Content-Type"] = "application/json"
    elif form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(base_url.rstrip("/") + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        raise SystemExit(f"{method} {path} -> HTTP {e.code}: {detail}") from None


def load_colors(arg: str) -> dict[str, str]:
    text = Path(arg).read_text(encoding="utf-8") if Path(arg).is_file() else arg
    data = json.loads(text)
    if not isinstance(data, dict):
        raise SystemExit("--colors phải là dict JSON {class: color}")
    return {str(k).strip(): str(v).strip() for k, v in data.items() if str(v).strip()}


def hex_to_rgb(color: str) -> tuple[int, int, int] | None:
    c = color.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if len(c) != 6:
        return None
    try:
        return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
    except ValueError:
        return None


def random_color(used: list[str], rng: random.Random) -> str:
    used_norm = {u.strip().lower() for u in used}
    used_rgb = [rgb for rgb in (hex_to_rgb(u) for u in used) if rgb]
    for attempt in range(2000):
        # Vivid, mid-light colors so boxes stay visible on photos.
        h = rng.random()
        s = rng.uniform(0.6, 0.95)
        l = rng.uniform(0.45, 0.65)
        r, g, b = (round(x * 255) for x in colorsys.hls_to_rgb(h, l, s))
        hex_color = f"#{r:02x}{g:02x}{b:02x}"
        if hex_color in used_norm:
            continue
        # Relax the distance requirement if the palette gets crowded.
        min_d = MIN_DISTANCE if attempt < 1500 else 0
        if all(sum((a - c) ** 2 for a, c in zip((r, g, b), u)) ** 0.5 >= min_d for u in used_rgb):
            return hex_color
    raise SystemExit("Không tìm được màu ngẫu nhiên không trùng")


def main():
    p = argparse.ArgumentParser(description="Sửa màu class của 1 task qua API")
    p.add_argument("--task", type=int, required=True, help="Task ID")
    p.add_argument("--colors", required=True, help="File JSON hoặc chuỗi JSON {class: color}")
    p.add_argument("--url", default=os.environ.get("LA_URL", "http://localhost:8001"), help="API base URL")
    p.add_argument("--user", default=os.environ.get("LA_USER", "admin"))
    p.add_argument("--password", default=os.environ.get("LA_PASSWORD"), required="LA_PASSWORD" not in os.environ)
    p.add_argument("--seed", type=int, default=None, help="Seed cho màu ngẫu nhiên (để chạy lại ra cùng màu)")
    p.add_argument("--dry-run", action="store_true", help="Chỉ in kết quả, không ghi")
    args = p.parse_args()

    colors = load_colors(args.colors)
    rng = random.Random(args.seed)

    login = request(args.url, "POST", "/api/auth/login", form={"username": args.user, "password": args.password})
    token = login["access_token"]
    task = request(args.url, "GET", f"/api/tasks/{args.task}", token)
    classes: list[str] = task.get("classes") or []
    if not classes:
        raise SystemExit(f"Task {args.task} chưa có class nào")

    by_lower = {k.lower(): v for k, v in colors.items()}
    task_lower = {c.lower() for c in classes}
    for name in colors:
        if name.lower() not in task_lower:
            print(f"[bỏ qua] '{name}' không có trong task {args.task}", file=sys.stderr)

    used = list(colors.values())
    plan: list[tuple[str, str, bool]] = []
    for cls in classes:
        color = by_lower.get(cls.lower())
        is_random = color is None
        if is_random:
            color = random_color(used, rng)
            used.append(color)
        plan.append((cls, color, is_random))

    width = max(len(c) for c in classes)
    for cls, color, is_random in plan:
        print(f"{cls:<{width}}  {color}{'  (random)' if is_random else ''}")

    if args.dry_run:
        print("\n--dry-run: chưa ghi gì.")
        return

    for cls, color, _ in plan:
        name = urllib.parse.quote(cls, safe="")
        request(args.url, "PATCH", f"/api/tasks/{args.task}/classes/{name}", token, json_body={"color": color})
    print(f"\nĐã cập nhật màu {len(plan)} class cho task {args.task}.")


if __name__ == "__main__":
    main()
