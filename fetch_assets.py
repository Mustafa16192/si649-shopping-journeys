"""Bundle pinned D3 and openly licensed fonts; no runtime third-party requests."""
import hashlib
import json
from pathlib import Path
import re
from urllib.request import Request, urlopen

ROOT = Path(__file__).parent
ASSETS = ROOT / 'assets'


def fetch(url):
    req = Request(url, headers={'User-Agent': 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36'})
    with urlopen(req, timeout=45) as response:
        return response.read()


def main():
    ASSETS.mkdir(exist_ok=True)
    manifest = []
    def save(name, url):
        content = fetch(url)
        (ASSETS / name).write_bytes(content)
        manifest.append({'file': name, 'url': url, 'bytes': len(content),
                         'sha256': hashlib.sha256(content).hexdigest()})
    save('d3.v7.9.0.min.js', 'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js')
    save('D3-LICENSE.txt', 'https://cdn.jsdelivr.net/npm/d3@7.9.0/LICENSE')
    families = [('Newsreader', 'newsreader', 'newsreader/Newsreader%5Bopsz%2Cwght%5D.ttf', '200 800'),
                ('Source Sans 3', 'source-sans', 'sourcesans3/SourceSans3%5Bwght%5D.ttf', '200 900')]
    for family, filename, remote, weights in families:
        save(filename+'.ttf', 'https://raw.githubusercontent.com/google/fonts/main/ofl/'+remote)
        (ASSETS / (filename+'.css')).write_text(
            f"@font-face {{font-family:'{family}';font-style:normal;font-weight:{weights};"
            f"font-display:swap;src:url('{filename}.ttf') format('truetype');}}\n")
    save('Newsreader-OFL.txt', 'https://raw.githubusercontent.com/google/fonts/main/ofl/newsreader/OFL.txt')
    save('SourceSans3-OFL.txt', 'https://raw.githubusercontent.com/google/fonts/main/ofl/sourcesans3/OFL.txt')
    (ASSETS / 'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n')
    print(json.dumps(manifest, indent=2))


if __name__ == '__main__':
    main()
