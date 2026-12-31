# Third-party notices

The inline `typography`, `file-text`, and `chevron-right` SVG icons in
`library-ui.js` come from [Tabler Icons](https://github.com/tabler/tabler-icons).
The interface adapts selected layout patterns; it does not bundle Tabler Core
or its third-party plugins.

## Tabler Icons — MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Pinyin initials table — Unicode CLDR data

`config/pinyin-initials.json` (used at build time for pinyin-initials search;
not published) is derived from the CLDR pinyin collation order as distributed
in Perl's `Unicode::Collate::CJK::Pinyin` (Copyright (C) 2001-2021 SADAHIRO
Tomoyuki; free software under the same terms as Perl itself). The data has
been modified: only each character's initial letter is kept, and
`scripts/pinyin-initials.mjs` adds extra initials for some polyphonic
characters. Regenerate it with `scripts/pinyin-table.mjs`.

    COPYRIGHT AND PERMISSION NOTICE

    Copyright © 1991-2013 Unicode, Inc. All rights reserved. Distributed under
the Terms of Use in http://www.unicode.org/copyright.html.

    Permission is hereby granted, free of charge, to any person obtaining a
copy of the Unicode data files and any associated documentation (the "Data
Files") or Unicode software and any associated documentation (the "Software")
to deal in the Data Files or Software without restriction, including without
limitation the rights to use, copy, modify, merge, publish, distribute, and/or
sell copies of the Data Files or Software, and to permit persons to whom the
Data Files or Software are furnished to do so, provided that (a) the above
copyright notice(s) and this permission notice appear with all copies of the
Data Files or Software, (b) both the above copyright notice(s) and this
permission notice appear in associated documentation, and (c) there is clear
notice in each modified Data File or in the Software as well as in the
documentation associated with the Data File(s) or Software that the data or
software has been modified.

    THE DATA FILES AND SOFTWARE ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF THIRD
PARTY RIGHTS. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR HOLDERS INCLUDED IN
THIS NOTICE BE LIABLE FOR ANY CLAIM, OR ANY SPECIAL INDIRECT OR CONSEQUENTIAL
DAMAGES, OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR
PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS
ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THE
DATA FILES OR SOFTWARE.

    Except as contained in this notice, the name of a copyright holder shall
not be used in advertising or otherwise to promote the sale, use or other
dealings in these Data Files or Software without prior written authorization
of the copyright holder.

## PDF.js (`pdfjs-dist`) — Apache License 2.0

The personal materials library (`/materials/library`) uses Mozilla
[PDF.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) copied into
`dist/assets/pdfjs/` at build time for same-origin PDF page rendering, outline
reading, and local text extraction under strict `script-src 'self'`.

Copyright 2024 Mozilla Foundation

Licensed under the Apache License, Version 2.0 (the "License"); you may not use
this file except in compliance with the License. You may obtain a copy of the
License at <https://www.apache.org/licenses/LICENSE-2.0>. Unless required by
applicable law or agreed to in writing, software distributed under the License
is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
KIND, either express or implied.


## BodyParts3D 3.0

BodyParts3D, Copyright© The Database Center for Life Science, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The [official 20110915 archive](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/) supplies the separate detailed knee scenes and comparison renders. See the [version-specific license](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html#Sec3), [atomic source files and changes](content/anatomy/detail/manifest.json) and [visual comparison](docs/anatomy-detail.md). Changes include vertex merging, coordinate transformation, muscle decimation, per-bone ambient visibility, GLB export, lighting, framing, color and projection. The archive does not endorse this preview.

## BodyParts3D 4.0

BodyParts3D, © The Database Center for Life Science licensed under [CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)

The [official IS-A archive](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) supplies the anatomy meshes. See the [license](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) and [correction of older OBJ headers](https://dbarchive.biosciencedbc.jp/update_histories/180). Changes include structure selection, vertex merging, simplification, axis and unit conversion, GLB export, shading, highlighting and 2D projection. The screenshots in docs/anatomy-preview use these derivatives. See the [source manifest](content/anatomy/manifest.json) and [conversion notes](docs/anatomy-preview.md).

## Three.js 0.180.0

Only the anatomy viewer loads the self-hosted modules from https://github.com/mrdoob/three.js/tree/r180, including OrbitControls, GLTFLoader and BufferGeometryUtils.

The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Lower-limb teaching views

Jeevaraaj N Vivekanandan and Juliana Binti Usman, 2026.
[A Three-Dimensional Lower Extremity Musculoskeletal Geometry Model of An Asian Male](https://doi.org/10.22452/RD/5T6TZ7), Universiti Malaya,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The [source inventory](content/anatomy/context/manifest.json) and
[long-segment inventory](content/anatomy/context/leg.json) document selection,
reorientation and reduction of right-side surfaces. The [teaching additions](content/anatomy/context/limb.json)
include adapted BodyParts3D 3.0 toe templates, estimated paths and tissue interfaces.
The [skin envelope](content/anatomy/context/skin.json) is estimated.
The left teaching view and its screenshots reflect those surfaces in the sagittal
plane, using separate display IDs. They provide no independent left-side measurements.

## Regional BodyParts3D anatomy studies

BodyParts3D, © The Database Center for Life Science licensed under
[CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
The [4.0 IS-A release](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)
supplies the [regional source manifest](content/anatomy/body/manifest.json).
The regional selection includes the pelvis, pelvic floor, lower limbs, spine, thoracic cage,
shoulder girdle, back, abdominal wall, both upper limbs including hands,
skull, teeth, orbits, external nasal cartilage, throat, neck, named vessels
and nerves, the skin envelope, brain, ventricular system, ocular structures,
and separate cardiac, airway, digestive and urinary structures.
The in-browser views, review bundles and screenshots include bilingual indexing,
coordinate and unit conversion, vertex merging, exclusion of flagged fragments,
lossless GLB transport, separate muscle-interface derivatives, bounded local
adjustments to selected venous surfaces, shape-based illustrative fibre directions
and surface styling. Source and display versions share the same FMA identifiers. This release does not imply endorsement
or clinical validation by the authors or the database.

The separate [3.0 comparison](content/anatomy/body/comparison/manifest.json)
uses the [20110915 OBJ archive](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html)
already referenced by the toe templates. Attribution for these meshes and their
screenshots is BodyParts3D, © The Database Center for Life Science, under the
[current CC BY 4.0 terms](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html).
Changes include region and tissue selection, coordinate conversion, merged
vertices, selective simplification for the web, display-only adjustments of
muscle surfaces, bilingual labels, materials and shading. The web reference
is distinct from both the source archive and the adjusted surface. The two
releases are rendered separately without cross-release registration.

## Regional anatomical surface review

The additional [4.0 and 3.0 studies](docs/anatomy-refinement/) and the
4.0 toe-comparison images use the releases and CC BY 4.0 attribution above.
Changes include disconnected-component indexing, local separation and
partial restoration of display surfaces, surface measurements, color,
lighting, projection, Chinese labels and comparison marks. Source selection
and this study's variants are separate from the published model manifests.

The independent [4.3 reference](content/anatomy/refinement/segments.json)
and [spinal study](content/anatomy/refinement/spine.json) use BodyParts3D,
© The Database Center for Life Science (DBCLS), obtained from the
[archived revision of the 4.3 mesh collection](https://github.com/olivercase/body_parts_3d_api/tree/fd527e6f4daf732fd814314d9257df5877b844bc).
The 4.3 surface derivatives, their images (including the ansa cervicalis
and cervical gap views) and adapted data in this study are shared under
[CC BY-SA 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/).
Changes include selection, unit and axis conversion, vertex indexing,
component separation, separate principal-surface repairs, GLB encoding,
piecewise translation of the cauda equina display sections, lighting normals
for coincident two-sided fragments, translated labels and rendered overlays.
The [spinal measurements](docs/anatomy-refinement/spine-checks/) and
[display parameters](content/anatomy/refinement/spine-shift.json) document
the comparison. Original identifiers and SHA-256
digests are retained. The study infers no missing paths, is independent of
the earlier releases and implies no endorsement by DBCLS or the distributor.
