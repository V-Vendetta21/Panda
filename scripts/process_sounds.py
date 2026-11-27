"""Trim, fade, balance and convert Panda's game sounds.

Input:  assets/sounds/raw/<cue>.mp3   (ElevenLabs Sound Effects v3 generations, kept as masters)
Output: src/renderer/src/assets/sounds/<cue>.ogg (+ stamp-1..4 pitch variants)

Run:  python scripts/process_sounds.py   (needs ffmpeg on PATH)
"""
import json, re, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets" / "sounds" / "raw"
OUT = ROOT / "src" / "renderer" / "src" / "assets" / "sounds"

# cue: (target seconds, peak dBFS). Miss and clear are kept gentle.
CUES = {
    "paper-open": (0.25, -6.0),
    "bamboo-tap": (0.15, -8.0),
    "tile-flip": (0.25, -6.0),
    "stamp": (0.20, -7.0),
    "ink-catch": (0.20, -7.0),
    "miss": (0.25, -12.0),
    "clear": (0.75, -9.0),
    "panda-nod": (0.30, -9.0),
}
# Pawprint Pattern: four pitches of the stamp (paw, sprout, crescent, tuft), roughly a major chord.
STAMP_PITCHES = [0.84, 1.0, 1.26, 1.5]


def peak_db(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True)
    m = re.search(r"max_volume: (-?[\d.]+) dB", r.stderr)
    return float(m.group(1)) if m else 0.0


def render(src, dest, seconds, peak, extra=""):
    fade = min(0.08, seconds / 3)
    # strip leading silence (relative to this recording's own peak), keep the target
    # length, fade the tail
    threshold = peak_db(src) - 30
    chain = f"silenceremove=start_periods=1:start_threshold={threshold:.1f}dB:start_silence=0.005,{extra}atrim=0:{seconds},afade=t=in:d=0.004,afade=t=out:st={seconds - fade:.3f}:d={fade:.3f}"
    tmp = dest.with_suffix(".tmp.wav")
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-af", chain, "-ac", "1", "-ar", "44100", str(tmp)], check=True)
    gain = peak - peak_db(tmp)
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp), "-af", f"volume={gain:.2f}dB", "-c:a", "libvorbis", "-q:a", "5", str(dest)], check=True)
    tmp.unlink()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for cue, (seconds, peak) in CUES.items():
        render(RAW / f"{cue}.mp3", OUT / f"{cue}.ogg", seconds, peak)
        manifest[cue] = {"seconds": seconds, "peak_db": peak}
    # panda-nod: the generation has one knock; the cue is two, so repeat it 130 ms later, softer.
    single = OUT / "panda-nod.tmp.ogg"
    render(RAW / "panda-nod.mp3", single, 0.16, -9.0)
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(single), "-i", str(single), "-filter_complex",
                    "[1]volume=-4dB,adelay=130[b];[0][b]amix=inputs=2:normalize=0,apad=pad_dur=0.05,atrim=0:0.30,afade=t=out:st=0.26:d=0.04",
                    "-c:a", "libvorbis", "-q:a", "5", str(OUT / "panda-nod.ogg")], check=True)
    single.unlink()
    for i, ratio in enumerate(STAMP_PITCHES, start=1):
        render(RAW / "stamp.mp3", OUT / f"stamp-{i}.ogg", 0.22, -7.0, extra=f"asetrate=44100*{ratio},aresample=44100,")
        manifest[f"stamp-{i}"] = {"seconds": 0.22, "peak_db": -7.0, "pitch": ratio}
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    for f in sorted(OUT.glob("*.ogg")):
        d = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)], capture_output=True, text=True).stdout.strip()
        print(f"{f.name:16} {float(d):.2f}s  peak {peak_db(f):.1f} dB  {f.stat().st_size} B")


if __name__ == "__main__":
    main()
