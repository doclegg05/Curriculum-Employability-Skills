"""Build just Money Management Part 2 without registering a draft as a released lesson."""
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copy2
from zipfile import ZipFile
import runpy
import re

ROOT = Path(__file__).resolve().parents[1]
lesson = ROOT / 'lesson-Money-Management'
part = lesson / 'Part-2-Save-Money-Before-You-Spend-It-Britt'
offline = runpy.run_path(str(ROOT / 'scripts/build-offline-package.py'))
out = ROOT / 'dist' / 'Save-First.zip'


def build(package):
    # Preserve the deck's relative URLs. Only the opening page moves to the ZIP root.
    entry = (lesson / 'START HERE.html').read_text()
    entry = entry.replace('../fonts/', 'fonts/').replace('../SPOKES-Logo.png', 'SPOKES-Logo.png')
    entry = re.sub(r'href="(Part-2-|Teacher-Resources/|Handouts/)', r'href="lesson-Money-Management/\1', entry)
    entry = entry.replace('src="Part-2-', 'src="lesson-Money-Management/Part-2-')
    (package / 'START HERE.html').write_text(entry)
    paths = [ROOT / 'SPOKES-Logo.png', ROOT / 'scripts/print-slides.js',
             lesson / 'Handouts/Money_Management_Rubric.pdf']
    paths.extend(ROOT / 'fonts' / name for name in
                 ['dm-serif-display-latin.woff2', 'dm-serif-display-italic-latin.woff2', 'outfit-latin.woff2'])
    paths.extend(lesson / 'Teacher-Resources' / ('Part2_' + name) for name in
                 ['Save_First_Lesson_Plan.pdf', 'Save_First_Lesson_Plan.docx',
                  'Save_First_Teachers_Guide.pdf', 'My_First_Step_Cards.pdf'])
    paths.extend(part / name for name in
                 ['teaching-notes.pdf', 'teaching-notes.html', 'cushion-challenge.html', 'save-first.html', 'print/manifest.js'])
    paths.extend(part.glob('scene-*.jpg'))
    paths.extend(part.glob('print/slide-*.jpg'))
    for clip in ('meet-jess-intro', 'flat-tire', 'save-first'):
        paths.extend(part / (clip + ext) for ext in ['.vtt', '.mp4', '.jpg'])
    for source in paths:
        target = package / source.relative_to(ROOT)
        target.parent.mkdir(parents=True, exist_ok=True)
        copy2(source, target)
    pages = list(package.rglob('*.html'))
    problems = offline['broken_references'](package, pages)
    problems += offline['missing_print_pictures']([package / part.relative_to(ROOT)])
    problems += offline['overlong_paths'](package)
    if problems:
        raise SystemExit('\n'.join(problems))


if __name__ == '__main__':
    out.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as tmp:
        package = Path(tmp) / 'Save First'
        package.mkdir()
        build(package)
        archive = Path(tmp) / out.name
        offline['zip_package'](package, archive)
        with ZipFile(archive) as z:
            if z.testzip():
                raise SystemExit('Invalid ZIP')
        archive.replace(out)
    print(out)
