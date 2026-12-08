import re, json
from PIL import Image

import os
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'dyno-grid.ts')
OUT = os.path.join(ROOT, 'assets', 'dyno-sheet.png')
s = open(SRC).read()
PAL_HEX = json.loads(re.search(r'palette:\s*(\[[^\]]*\])', s).group(1))
ROWS = re.findall(r"^\s*'([^']*)',?$", s, re.M)
A = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
W, H = 112, 111
assert len(ROWS) == H and all(len(r) == W for r in ROWS)

masks_txt = s[s.index('masks:'):]
def cells(name):
    start = masks_txt.index(name + ': [[') + len(name) + 2
    end = masks_txt.index(']]', start) + 2
    return json.loads(masks_txt[start:end])

EYE, FLAME, WING_L, WING_R = cells('eye'), cells('flame'), cells('wingL'), cells('wingR')

BASE = [[0 if ch == '~' else A.index(ch) for ch in r] for r in ROWS]
DARK = 1
TONGUE = len(PAL_HEX) - 1

def modal(x0, y0, x1, y1):
    counts = {}
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            v = BASE[y][x]
            if v:
                counts[v] = counts.get(v, 0) + 1
    return max(counts, key=counts.get)
LID = modal(26, 24, 86, 52)

def columns(cells_):
    byx = {}
    for x, y in cells_:
        byx.setdefault(x, []).append(y)
    out = []
    for x in sorted(byx):
        ys = sorted(byx[x]); runs = []; start = prev = ys[0]
        for y in ys[1:]:
            if y != prev + 1:
                runs.append((start, prev)); start = y
            prev = y
        runs.append((start, prev))
        out.append((x, runs))
    return out

WING_L_COLS, WING_R_COLS, FLAME_COLS = columns(WING_L), columns(WING_R), columns(FLAME)

def shear(work, x, runs, shift):
    if not shift: return
    for y0, y1 in runs:
        n = y1 - y0 + 1
        old = [BASE[y0 + k][x] for k in range(n)]
        if shift > 0:
            for k in range(shift): work[y0 + k][x] = old[0]
            for k in range(n): work[y0 + shift + k][x] = old[k]
        else:
            for k in range(n): work[y0 + shift + k][x] = old[k]
            for k in range(-shift): work[y1 - k][x] = old[n - 1]

def frame(wing=0, blink=False, mouth=0, flame_shift=0, flame_tip=False):
    work = [row[:] for row in BASE]
    if wing:
        for x, runs in WING_L_COLS:
            d = max(0.0, min(1.0, (33 - x) / 33)); shear(work, x, runs, round(d ** 1.4 * 1.7 * wing))
        for x, runs in WING_R_COLS:
            d = max(0.0, min(1.0, (x - 78) / 33)); shear(work, x, runs, round(d ** 1.4 * 1.7 * wing))
    if flame_shift or flame_tip:
        for x, runs in FLAME_COLS:
            shear(work, x, runs, flame_shift)
            if flame_tip:
                top = runs[0][0] + flame_shift
                if top >= 0: work[top][x] = 0
    if blink:
        mids = {}
        for side in (0, 1):
            ys = [y for x, y in EYE if (x < 56) == (side == 0)]
            mids[side] = round(sum(ys) / len(ys))
        for x, y in EYE:
            work[y][x] = DARK if y == mids[0 if x < 56 else 1] else LID
    if mouth:
        widths = [7, 9, 11]
        for row in range(mouth):
            half = widths[min(row, 2)] // 2
            for x in range(56 - half, 56 + half + 1):
                work[45 + row][x] = TONGUE if row == mouth - 1 and mouth > 1 else DARK
    return work

FRAMES = [
    ('idle',   frame()),
    ('flap',   frame(wing=1.0, flame_shift=1)),
    ('blink',  frame(blink=True)),
    ('talk',   frame(mouth=2, wing=0.4)),
]

def rgb(hexs):
    return None if hexs == 'transparent' else (int(hexs[1:3],16), int(hexs[3:5],16), int(hexs[5:7],16))

def to_image(work):
    im = Image.new('RGBA', (W, H), (0,0,0,0)); px = im.load()
    for y in range(H):
        for x in range(W):
            c = rgb(PAL_HEX[work[y][x]])
            if c: px[x, y] = c + (255,)
    return im

frames = [to_image(w) for _, w in FRAMES]
strip = Image.new('RGBA', (W * len(frames), H), (0,0,0,0))
for i, f in enumerate(frames):
    strip.paste(f, (i * W, 0))

# palette-reduced strip: FASTOCTREE keeps alpha as a transparency index
import os

strip.quantize(colors=24, method=Image.FASTOCTREE).save(OUT, optimize=True)
print('wrote', OUT, os.path.getsize(OUT), 'bytes,', strip.size, 'px, frames:', [n for n, _ in FRAMES])
