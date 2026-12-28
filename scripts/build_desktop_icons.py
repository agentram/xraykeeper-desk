#!/usr/bin/env python3
"""Render native icons from the single Desk brand SVG (ImageMagick and iconutil)."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
source = root/'apps/desktop/frontend/public/brand/xraykeeper.svg'
assets = root/'apps/desktop/assets'
mark = ET.fromstring(source.read_text()).find('{http://www.w3.org/2000/svg}path')
if mark is None:
    raise SystemExit('Brand SVG has no path.')
path = mark.attrib['d']


def tile(place, size, radius, fill):
    return f'<rect x="{place}" y="{place}" width="{size}" height="{size}" rx="{radius}" {fill}/>'


def sign(scale):
    offset = 512-48*scale
    return f'<g transform="translate({offset} {offset}) scale({scale})"><path fill="#ffffff" d="{path}"/></g>'


def render(svg, target):
    source = target.with_suffix('.svg')
    source.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">'+svg+'</svg>')
    subprocess.run(['magick','-background','none',str(source),'-strip',str(target)],check=True)
    return str(target)


def painted(shape, top, bottom):
    """The shape in colours that go from the top of the canvas to its bottom."""
    return ['(','-size','1024x1024',f'gradient:{top}-{bottom}','(',shape,'-alpha','extract',')','-alpha','off','-compose','CopyOpacity','-composite',')']


def shadow(shape, percent, blur, down):
    return ['(',shape,'-alpha','extract','-virtual-pixel','black','-blur',f'0x{blur}','-evaluate','multiply',str(percent/100),
            '-background','black','-alpha','shape','-colorspace','sRGB','-type','TrueColorAlpha','-roll',f'+0+{down}',')']


with tempfile.TemporaryDirectory(prefix='xraykeeper-icons-') as temporary:
    temporary = Path(temporary)
    flat = render(tile(0, 1024, 216, 'fill="#2F5EE8"')+sign(6.75), temporary/'flat.png')
    shutil.copyfile(flat, assets/'icon.png')
    # The grid of macOS: a tile of 824 with a margin of 100 for its shadow, corners of 185, light from above.
    # The icons of the system measure the same.
    ground = render(tile(100, 824, 185, 'fill="#ffffff"'), temporary/'ground.png')
    edge = render(tile(103, 818, 182, 'fill="none" stroke="#ffffff" stroke-width="6"'), temporary/'edge.png')
    mark_only = render(sign(5.5), temporary/'mark.png')
    over = ['-compose','Over','-composite']
    subprocess.run(['magick','-size','1024x1024','canvas:rgba(0,0,0,0)','-colorspace','sRGB','-type','TrueColorAlpha',*shadow(ground, 30, 12, 10),*over,*painted(ground, '#6A93FF', '#1E45C6'),*over,
                    *painted(edge, 'rgb(170,196,255)', 'rgb(48,86,212)'),*over,
                    *shadow(mark_only, 30, 10, 10),*over,*painted(mark_only, '#ffffff', '#d5e1ff'),*over,
                    '-strip',str(assets/'icon-macos.png')],check=True)
    subprocess.run(['magick',str(assets/'icon.png'),'-strip','-define','icon:auto-resize=256,128,64,48,32,16',str(assets/'icon.ico')],check=True)
    if shutil.which('iconutil'):
        iconset=temporary/'xraykeeper.iconset'
        iconset.mkdir()
        for size in [16,32,128,256,512]:
            for scale in [1,2]:
                name=f'icon_{size}x{size}'+('@2x' if scale==2 else '')+'.png'
                subprocess.run(['magick',str(assets/'icon-macos.png'),'-resize',str(size*scale),'-strip',str(iconset/name)],check=True)
        subprocess.run(['iconutil','-c','icns',str(iconset),'-o',str(assets/'icon.icns')],check=True)
    else:
        raise SystemExit('Regenerate macOS icons on macOS with iconutil before updating the brand digest.')
(assets/'brand.sha256').write_text(hashlib.sha256(source.read_bytes().replace(b'\r\n', b'\n')).hexdigest()+'\n')
