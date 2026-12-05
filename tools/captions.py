"""Burn short captions onto the recorded demo.

Two passes on purpose:

1. The screencast is variable frame rate — a held shot is one frame with a long duration. Cue
   timings are evaluated against each *frame's* timestamp, so burning captions straight onto a VFR
   timeline draws them at the wrong moments (this is exactly how the Codegeist video lost its last
   line). Normalising to 30 fps first gives every cue a frame to land on.
2. Then burn, then check the duration against the source.

Filter is written to a script file rather than passed on the command line: drawtext arguments need
colons and commas escaped per shell, and the Windows font path needs its own escaping on top.
"""

import json
import subprocess
import sys

SRC = "C:/Users/sibop/Desktop/self-earn-test/reddit/video/called-it-raw.mp4"
CFR = "C:/Users/sibop/Desktop/self-earn-test/reddit/video/called-it-30.mp4"
OUT = "C:/Users/sibop/Desktop/self-earn-test/reddit/video/called-it.mp4"
SCRIPT = "C:/Users/sibop/Desktop/self-earn-test/reddit/video/captions.filter"
FONT = "C:/Windows/Fonts/segoeuib.ttf"

CAPTIONS = [
    # Timings come from ffmpeg scene detection on the raw capture, not from the recorder's sleeps:
    # modal opens 5.1s, band hover 13.6s, band click 16.0s, post click 23.2s.
    (0.2, 4.7, "One real comment a day, from a real thread."),
    (6.0, 9.6, "No title, no author, no score. Just the comment."),
    (10.0, 15.7, "Pick the band you think it landed in."),
    (16.4, 20.4, "Frozen at midnight — everyone plays the same number."),
    (20.8, 23.1, "Then post your result into the thread."),
    (23.5, 25.4, "The comments are the second half of the game."),
]


def dur(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", path],
        capture_output=True,
        text=True,
    )
    return float(json.loads(out.stdout)["format"]["duration"])


def esc(text):
    return (
        text.replace("\\", "\\\\")
        .replace(":", "\\:")
        .replace("'", "\u2019")
        .replace(",", "\\,")
        .replace("%", "\\%")
    )


def main():
    print(f"source {dur(SRC):.2f}s")
    # `-r 30` as an *output* option re-times the VFR input and stretched 27.5s into 30.4s. The `fps`
    # filter converts by timestamp instead, so frame count and duration both stay honest.
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", SRC,
            "-vf", "fps=30", "-fps_mode", "passthrough",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
            CFR,
        ],
        check=True,
        capture_output=True,
    )

    font = FONT.replace(":", "\\:")
    parts = []
    for start, end, text in CAPTIONS:
        parts.append(
            "drawtext="
            f"fontfile='{font}'"
            f":text='{esc(text)}'"
            ":fontcolor=white:fontsize=25"
            ":x=(w-text_w)/2:y=h-52"
            # A box, not a shadow: the frame below the app card is white, and white-on-white with a
            # drop shadow is unreadable. The box works over any background.
            ":box=1:boxcolor=black@0.72:boxborderw=12"
            f":enable='between(t,{start},{end})'"
        )
    open(SCRIPT, "w", encoding="utf-8").write(",".join(parts))

    subprocess.run(
        [
            "ffmpeg", "-y", "-i", CFR,
            "-filter_complex_script", SCRIPT,
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
            "-movflags", "+faststart",
            OUT,
        ],
        check=True,
        capture_output=True,
    )
    print(f"output {dur(OUT):.2f}s  -> {OUT}")
    if abs(dur(OUT) - dur(SRC)) > 0.5:
        print("WARNING duration drifted")
        sys.exit(1)


if __name__ == "__main__":
    main()
