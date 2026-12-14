import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
OUT = os.path.join(ROOT, 'preview', 'out')
os.makedirs(OUT, exist_ok=True)

with open(os.path.join(SRC, 'Index.html'), 'r', encoding='utf-8') as f:
    html = f.read()

def repl_include(m):
    name = m.group(1)
    path = os.path.join(SRC, f'{name}.html')
    if not os.path.exists(path):
        return ''
    with open(path, 'r', encoding='utf-8') as inc:
        return inc.read()

html = re.sub(r"<\?!= include_\('([^']+)'\) \?>", repl_include, html)
html = html.replace('<?= supportContact ?>', 'https://t.me/NitishFxEliteXBot')

with open(os.path.join(os.path.dirname(__file__), 'mock.js'), 'r', encoding='utf-8') as f:
    mock_js = f.read()

html = html.replace('</head>', f'<script>\n{mock_js}\n</script>\n</head>')

out_path = os.path.join(OUT, 'index.html')
with open(out_path, 'w', encoding='utf-8') as f:
    f.write(html)

print('Built preview:', out_path)
