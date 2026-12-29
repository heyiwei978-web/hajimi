"""Build and independently re-open the optional, isolated 3.0 comparisons."""
import argparse
from pathlib import Path

from atlas_build import audit_body, produce, EVIDENCE
from atlas_companion_source import load_companion, BASE3, ORIGIN
from atlas_geometry import BASE
from atlas_mutual import refine_mutual
from atlas_partial import fit_partial
from atlas_organs import check_organs
from atlas_refine import refine_fixed
from atlas_relax import solve, scan, sizes
from atlas_review import exported, recheck, near_areas, distance

DEST3 = EVIDENCE/"comparison"


def generate(source, output, dest=DEST3, manifest_root=BASE3):
    if output.resolve().is_relative_to(BASE.resolve()):
        raise ValueError("Keep model bytes outside the site checkout")
    dest.mkdir(exist_ok=True, parents=True)
    manifest_root.mkdir(exist_ok=True, parents=True)
    parts, raw = load_companion(source, BASE3/"comparison.tsv", output/"reference-cache", dest)
    before = scan(parts, raw)
    print("3.0 web baseline", sizes(before), flush=True)
    models, rejected = solve(parts, raw, before, output/"fit3cache")
    refine_fixed(parts, raw, models, rejected, dest)
    refine_mutual(parts, raw, models, rejected, dest)
    fit_partial(parts, raw, models, rejected, dest)
    audit_body(parts, raw, models, before, rejected, dest, ORIGIN)
    produce(parts, raw, models, output, manifest_root, ORIGIN)


def review(output, dest=DEST3, manifest_root=BASE3):
    content = exported(output, manifest_root)
    recheck(*content, dest)
    near_areas(*content, BASE3, dest)
    check_organs(*content, dest, distance, BASE3)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--review-only", action="store_true")
    args = parser.parse_args()
    if not args.review_only:
        if not args.source:
            parser.error("--source is required for building")
        generate(args.source, args.output)
    review(args.output)
