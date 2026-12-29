"""Packs each person's textures side by side into one colour and one normal picture. python pictures.py <files> <out> name=folder ..."""
import json, gzip, struct, sys
from pathlib import Path
from PIL import Image
src, out = Path(sys.argv[1]), Path(sys.argv[2]); S = 1024
for job in sys.argv[3:]:
    name, folder = job.split('=')
    raw = gzip.decompress((out / f'{name}.body').read_bytes()); n = struct.unpack('<I', raw[:4])[0]
    mats = json.loads(raw[4:4 + n])['materials']; files = list((src / folder / 'Textures').glob('*.tga'))
    col, nor = Image.new('RGBA', (S * len(mats), S), (0, 0, 0, 255)), Image.new('RGB', (S // 2 * len(mats), S // 2), (128, 128, 255))
    for i, m in enumerate(mats):
        find = lambda kind: next((f for f in files if f.name.lower().startswith(m.lower()) and kind in f.name), None)
        c = find('color'); b = find('normal')
        if c: col.paste(Image.open(c).convert('RGBA').resize((S, S), Image.LANCZOS), (i * S, 0))
        if b: nor.paste(Image.open(b).convert('RGB').resize((S // 2, S // 2), Image.LANCZOS), (i * S // 2, 0))
    col.save(out / f'{name}.webp', quality=82, method=6, exact=False); nor.save(out / f'{name}-n.webp', quality=80, method=6)
    print(name, mats, col.size, (out / f'{name}.webp').stat().st_size // 1024, 'KB', (out / f'{name}-n.webp').stat().st_size // 1024, 'KB')
