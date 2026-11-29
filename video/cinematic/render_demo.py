#!/usr/bin/env python3
"""Offline, editable SaaS film compositor. Python + Pillow + FFmpeg; no services.

All paths in the manifest are relative to that manifest, never to the shell cwd.
The CLI refuses overwrite, validates before encoding, and publishes atomically.
"""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFilter, ImageFont


def probe(path):
    return json.loads(sp.check_output([
        "ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)
    ]))


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def sample(keys, t, default):
    if not keys:
        return default
    if t <= keys[0]["t"]:
        return {**default, **keys[0]}
    for a, b in zip(keys, keys[1:]):
        if a["t"] <= t <= b["t"]:
            p = ease((t - a["t"]) / (b["t"] - a["t"]))
            return {k: a.get(k, default[k]) + (b.get(k, default[k]) - a.get(k, default[k])) * p
                    for k in default}
    return {**default, **keys[-1]}


def resolve(base, name):
    return (base / name).resolve()


def validate(p, base):
    w, h = p.get("size", [1920, 1080])
    fps = p.get("fps", 30)
    if not all(isinstance(v, int) and v > 0 and v % 2 == 0 for v in [w, h]):
        raise ValueError("size must contain positive even integers")
    if w < 640 or h < 360 or w > 3840 or h > 2160 or w / h < 1.4:
        raise ValueError("starter supports landscape 640x360 through 3840x2160; adapt layout for portrait")
    if not isinstance(fps, int) or not 1 <= fps <= 60:
        raise ValueError("fps must be an integer between 1 and 60")
    if not p.get("scenes"):
        raise ValueError("at least one scene is required")
    for s in p["scenes"]:
        if not isinstance(s.get("duration"), (int, float)) or not math.isfinite(s["duration"]) or not 0 < s["duration"] <= 180:
            raise ValueError("each scene needs duration > 0 and <= 180 seconds")
        if round(s["duration"] * fps) < 1:
            raise ValueError("each scene must contain at least one output frame")
        if s.get("kind", "product") not in ("product", "title", "cards", "end"):
            raise ValueError("unknown scene kind")
        for key in ("camera", "cursor", "clicks"):
            prev = -1
            for k in s.get(key, []):
                if not all(isinstance(v, (int, float)) and math.isfinite(v)
                           for v in [k.get("t"), k.get("x", .5), k.get("y", .5), k.get("z", 1)]):
                    raise ValueError("keyframes must have finite numeric coordinates and time")
                if not 0 <= k["t"] <= s["duration"] or k["t"] <= prev:
                    raise ValueError("keyframe times must be strictly increasing and within the scene")
                if not 0 <= k.get("x", .5) <= 1 or not 0 <= k.get("y", .5) <= 1 or not 1 <= k.get("z", 1) <= 4:
                    raise ValueError("x/y must be normalized 0..1 and zoom z must be 1..4")
                prev = k["t"]
        if s.get("kind", "product") == "product" and not s.get("media"):
            raise ValueError("product scene requires actual media")
        if s.get("media"):
            path = resolve(base, s["media"])
            if not path.is_file():
                raise ValueError(f"media not found: {path}")
            s["_media"] = str(path)
            if path.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
                meta = probe(path)
                if not any(v["codec_type"] == "video" for v in meta["streams"]):
                    raise ValueError("media has no video stream")
                available = float(meta["format"].get("duration", 0))
                start, speed = s.get("in", 0), s.get("speed", 1)
                if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (start, speed)) or start < 0 or speed <= 0:
                    raise ValueError("in must be nonnegative and speed must be positive")
                if start + s["duration"] * speed > available + 1 / fps and not s.get("hold_last", False):
                    raise ValueError("scene exceeds media duration; shorten it or explicitly set hold_last")
        if s.get("art"):
            if not resolve(base, s["art"]).is_file():
                raise ValueError("art asset not found")
    for name in ("narration", "music"):
        if p.get(name):
            path = resolve(base, p[name])
            if not path.is_file() or not any(x["codec_type"] == "audio" for x in probe(path)["streams"]):
                raise ValueError(f"{name} requires a valid local audio file")
    # Fail before encoding for invalid fonts/colors and keep typography repeatable.
    for color in (p.get("accent", "#b9f568"), *p.get("background", ["#121c2c", "#24445a"])):
        Image.new("RGB", (1, 1), color)
    return w, h, fps


class Media:
    def __init__(self, scene, fps, max_width):
        self.p = None
        self.last = None
        self.hold = scene.get("hold_last", False)
        path = Path(scene["_media"])
        if path.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp"):
            self.still = Image.open(path).convert("RGB")
            self.still.thumbnail((max_width, max_width), Image.Resampling.LANCZOS)
            return
        self.still = None
        v = next(s for s in probe(path)["streams"] if s["codec_type"] == "video")
        # Display dimensions, including common phone rotation metadata.
        sw, sh = v["width"], v["height"]
        rotations = [d.get("rotation", 0) for d in v.get("side_data_list", [])]
        if rotations and abs(rotations[0]) % 180 == 90:
            sw, sh = sh, sw
        self.w = min(sw, max_width)
        self.h = round(sh * self.w / sw)
        speed = scene.get("speed", 1)
        vf = f"setpts=(PTS-STARTPTS)/{speed},fps={fps},scale={self.w}:{self.h}"
        self.errors = tempfile.TemporaryFile()
        self.p = sp.Popen(["ffmpeg", "-v", "error", "-threads", "2", "-ss", str(scene.get("in", 0)),
                           "-i", str(path), "-an", "-vf", vf, "-pix_fmt", "rgb24",
                           "-f", "rawvideo", "pipe:1"], stdout=sp.PIPE, stderr=self.errors)

    def frame(self):
        if self.still is not None:
            return self.still.copy()
        data = self.p.stdout.read(self.w * self.h * 3)
        if len(data) != self.w * self.h * 3:
            if self.last is not None and self.hold:
                return self.last.copy()
            self.errors.seek(0)
            raise ValueError("source ended early or failed to decode: " + self.errors.read().decode()[-800:])
        self.last = Image.frombytes("RGB", (self.w, self.h), data)
        return self.last.copy()

    def close(self):
        if self.p:
            self.p.stdout.close()
            if self.p.poll() is None:
                self.p.terminate()
            try:
                self.p.wait(timeout=5)
            except sp.TimeoutExpired:
                self.p.kill()
                self.p.wait()
            self.errors.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("project", type=Path)
    ap.add_argument("--output", type=Path, required=True)
    ap.add_argument("--overwrite", action="store_true")
    ap.add_argument("--check", action="store_true", help="validate media and manifest without encoding")
    args = ap.parse_args()
    for tool in ("ffmpeg","ffprobe"):
        if not shutil.which(tool):
            raise ValueError(f"missing local dependency: {tool}")
    p = json.loads(args.project.read_text())
    base = args.project.resolve().parent
    w,h,fps = validate(p,base)
    out = args.output.resolve()
    if out in [resolve(base,s["media"]) for s in p["scenes"] if s.get("media")]:
        raise ValueError("output must not replace source media")
    if out.exists() and not args.overwrite:
        raise ValueError("output exists; use a new name or --overwrite")
    from brand_compositor import BrandCompositor
    compositor = BrandCompositor(p,base,w,h)
    compositor.font(30)
    compositor.font(30,True)
    if args.check:
        print(json.dumps({"valid":True,"size":[w,h],"fps":fps,"duration":sum(s["duration"] for s in p["scenes"])}))
        return
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".demo-render-",dir=out.parent) as td:
        silent, final = Path(td)/"silent.mp4",Path(td)/"final.mp4"
        errors = tempfile.TemporaryFile()
        encoder = sp.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{w}x{h}",
                            "-r",str(fps),"-i","pipe:0","-an","-c:v","libx264","-preset","fast","-crf","18",
                            "-pix_fmt","yuv420p","-movflags","+faststart",str(silent)],stdin=sp.PIPE,stderr=errors)
        frames = 0
        try:
            for index,s in enumerate(p["scenes"]):
                media = Media(s,fps,w) if s.get("media") else None
                try:
                    for f in range(round(s["duration"]*fps)):
                        im = compositor.frame(s,f/fps,media.frame() if media else None)
                        encoder.stdin.write(im.tobytes())
                        frames += 1
                finally:
                    if media:
                        media.close()
                print(f"scene {index+1}/{len(p['scenes'])} rendered",file=sys.stderr)
            encoder.stdin.close()
            if encoder.wait(timeout=120):
                errors.seek(0)
                raise ValueError("encoder failed: "+errors.read().decode()[-1500:])
        finally:
            if not encoder.stdin.closed:
                encoder.stdin.close()
            if encoder.poll() is None:
                encoder.kill()
                encoder.wait()
            errors.close()
        cmd = ["ffmpeg","-v","error","-y","-i",str(silent)]
        audio = []
        for key in ("narration","music"):
            if p.get(key):
                if key == "music":
                    cmd += ["-stream_loop","-1"]
                cmd += ["-i",str(resolve(base,p[key]))]
                audio.append(key)
        duration = frames/fps
        if audio:
            filters = []
            for i,key in enumerate(audio,1):
                gain = .14 if key=="music" else 1.0
                filters.append(f"[{i}:a]asetpts=PTS-STARTPTS,volume={gain},apad,atrim=duration={duration},afade=t=out:st={max(0,duration-.5)}:d=0.5[a{i}]")
            filters.append("".join(f"[a{i}]" for i in range(1,len(audio)+1))+f"amix=inputs={len(audio)}:normalize=0:duration=longest,alimiter=limit=0.95[a]")
            cmd += ["-filter_complex",";".join(filters),"-map","0:v","-map","[a]","-c:a","aac","-b:a","192k"]
        else:
            cmd += ["-an"]
        cmd += ["-c:v","copy","-t",str(duration),"-movflags","+faststart",str(final)]
        sp.run(cmd,check=True)
        sp.run(["ffmpeg","-v","error","-i",str(final),"-f","null","-"],check=True,stdout=sp.DEVNULL)
        os.replace(final,out)
    report = {"output":str(out),"frames":frames,"duration":duration,"size":[w,h],"fps":fps,
              "audio":audio,"decoded_without_errors":True,"visual_review":"required; not an automatic quality certification",
              "sources":[{"path":s["media"],"evidence":s.get("evidence","unclassified")} for s in p["scenes"] if s.get("media")]}
    out.with_suffix(".render.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError,OSError,sp.SubprocessError,KeyError,TypeError) as e:
        print(f"render error: {e}",file=sys.stderr)
        sys.exit(1)
