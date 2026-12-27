"""Attach the corresponding notice without re-encoding the browser's WebP pixels.

Input files are isolated front-projection WebGL canvas exports (no book images).
"""
import json
import struct
import sys
from pathlib import Path

from convert import HERE, check, sha

ROOT = HERE.parents[1] / 'content' / 'anatomy'


def pack(name, folder, notice):
    data = bytearray((folder / (name + '.webp')).read_bytes())
    check(data[8:16] == b'WEBPVP8X' and not data[20] & 4, name)
    xmp = ('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
           '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:rights><rdf:Alt>'
           '<rdf:li xml:lang="x-default"><![CDATA[' + notice + ']]></rdf:li></rdf:Alt></dc:rights>'
           '</rdf:Description></rdf:RDF></x:xmpmeta>').encode()
    data[20] |= 4
    data += b'XMP ' + struct.pack('<I', len(xmp)) + xmp + bytes(len(xmp) % 2)
    struct.pack_into('<I', data, 4, len(data)-8)
    target = ROOT / ('projection-' + name + '.webp')
    target.write_bytes(data)
    return dict(file=target.name, sha256=sha(data), bytes=len(data))


if __name__ == '__main__':
    spl = (ROOT/'spl'/'NOTICE.txt').read_text(encoding='utf8')
    um = json.loads((ROOT/'context'/'manifest.json').read_text(encoding='utf8'))['notice']
    limb = json.loads((ROOT/'context'/'limb.json').read_text(encoding='utf8'))['notice']
    entries = {k: pack(k, Path(sys.argv[1]), v) for k, v in
               [('teaching', spl), ('original', spl), ('context', um), ('leg', um), ('limb', limb)]}
    (ROOT/'projections.json').write_text(json.dumps(entries, indent=2)+'\n',
                                         encoding='utf8', newline='\n')
