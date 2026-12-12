"""Nébuleuse spirale procédurale en Gaussian splats, encodée en SPZ v2 (gzip).

Produit tests/fixtures/nebuleuse.spz (smoke-splats) : python3 scripts/gen-nebuleuse-spz.py tests/fixtures/nebuleuse.spz
"""
import gzip, math, random, struct, sys
random.seed(7)
SH_C0 = 0.28209479177387814
pts = []
def add(x, y, z, rgb, s, a):
    pts.append((x, y, z, rgb, s, a))
def clamp(v): return max(0.0, min(1.0, v))
# bulbe
for i in range(1800):
    r = abs(random.gauss(0, 0.35))
    th, ph = random.uniform(0, 2*math.pi), math.acos(random.uniform(-1, 1))
    x, y, z = r*math.sin(ph)*math.cos(th), r*math.cos(ph)*0.55, r*math.sin(ph)*math.sin(th)
    w = math.exp(-r*2.5)
    add(x, y, z, (1.0, 0.85*w+0.55*(1-w), 0.55*w+0.35*(1-w)), random.uniform(0.03, 0.09)*(1+r), 0.35+0.4*w)
# bras
ARMS = 3
for i in range(6000):
    arm = i % ARMS
    t = random.random()**0.8
    r = 0.25 + t*2.4
    ang = arm*2*math.pi/ARMS + r*1.9 + random.gauss(0, 0.22/(0.6+t))
    spread = 0.08 + 0.18*t
    x = r*math.cos(ang) + random.gauss(0, spread)
    z = r*math.sin(ang) + random.gauss(0, spread)
    y = random.gauss(0, 0.05 + 0.04*t)
    k = random.random()
    if k < 0.18:   # poussière rouge
        rgb = (0.75, 0.25+0.1*random.random(), 0.3); s = random.uniform(0.05, 0.12); a = 0.25
    elif k < 0.75: # gaz bleu / violet
        mix = t
        rgb = (0.35+0.35*mix, 0.45-0.1*mix, 1.0); s = random.uniform(0.04, 0.11); a = 0.18 + 0.2*(1-t)
    else:          # nébuleuses roses
        rgb = (1.0, 0.45, 0.75); s = random.uniform(0.03, 0.07); a = 0.35
    add(x, y, z, rgb, s, a)
# étoiles
for i in range(1500):
    r = 0.2 + random.random()*3.2
    ang = random.uniform(0, 2*math.pi)
    b = random.uniform(0.75, 1.0)
    tint = random.choice([(1, 1, 1), (0.8, 0.9, 1), (1, 0.9, 0.7)])
    add(r*math.cos(ang), random.gauss(0, 0.12), r*math.sin(ang), tuple(c*b for c in tint), random.uniform(0.006, 0.014), 0.95)

n = len(pts); FB = 10
def u8(v): return max(0, min(255, int(round(v))))
pos = bytearray(); al = bytearray(); col = bytearray(); sc = bytearray(); rot = bytearray()
for x, y, z, rgb, s, a in pts:
    for v in (x, y, z):
        q = int(round(v*(1 << FB))) & 0xFFFFFF
        pos += bytes((q & 0xFF, (q >> 8) & 0xFF, (q >> 16) & 0xFF))
    al.append(u8(a*255))
    for c in rgb:
        dc = (clamp(c) - 0.5)/SH_C0
        col.append(u8(dc*0.15*255 + 127.5))
    ls = math.log(s)
    for _ in range(3): sc.append(u8((ls + 10.0)*16.0))
    rot += bytes((128, 128, 128))
head = struct.pack("<IIIBBBB", 0x5053474e, 2, n, 0, FB, 0, 0)
raw = head + pos + al + col + sc + rot
out = gzip.compress(bytes(raw), 9)
open(sys.argv[1], "wb").write(out)
print(n, "splats", len(raw), "->", len(out), "octets")
