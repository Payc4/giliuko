"""Re-encode the big photo images in the built PDF as JPEG (their soft masks stay lossless).

Chromium stores every image losslessly (Flate). That is right for the drawings, but the food
photos then weigh ~700 KB each. Only RGB images that compress badly (photos) are touched.
Usage: python3 shrink-photos.py in.pdf out.pdf
"""
import io, sys, warnings
import pikepdf
from PIL import Image

src, dst = sys.argv[1:3]
warnings.simplefilter("ignore", DeprecationWarning)
pdf = pikepdf.open(src, allow_overwriting_input=True)
seen, n = set(), 0
for page in pdf.pages:
    for _, xo in page.images.items():
        if xo.objgen in seen:
            continue
        seen.add(xo.objgen)
        if xo.get('/Filter') != pikepdf.Name.FlateDecode or xo.get('/BitsPerComponent') != 8:
            continue
        w, h = int(xo.Width), int(xo.Height)
        raw = xo.read_bytes()
        if len(raw) != w * h * 3:
            continue  # only 3-channel 8-bit images
        if len(xo.read_raw_bytes()) < 0.3 * len(raw):
            continue  # compresses well: a drawing, keep it lossless
        buf = io.BytesIO()
        Image.frombytes('RGB', (w, h), raw).save(buf, 'JPEG', quality=88, optimize=True, subsampling=0)
        xo.write(buf.getvalue(), filter=pikepdf.Name.DCTDecode)
        if '/DecodeParms' in xo:
            del xo['/DecodeParms']
        n += 1
pdf.save(dst, compress_streams=True)
print('photos re-encoded:', n)
