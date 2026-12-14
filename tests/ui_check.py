import os
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREVIEW = 'file:///' + os.path.join(ROOT, 'preview', 'out', 'index.html').replace('\\', '/')
OUT_DIR = os.path.join(ROOT, 'preview', 'out')

WIDTHS = [(360, 800), (768, 1024), (1440, 900)]

def run():
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for w, h in WIDTHS:
            page = browser.new_page(viewport={'width': w, 'height': h})
            page.on('pageerror', lambda e: errors.append(f'{w}px pageerror: {e}'))
            page.goto(PREVIEW)
            page.wait_for_load_state('networkidle')

            # 1. Login screen
            overflow = page.evaluate('document.documentElement.scrollWidth > window.innerWidth')
            assert not overflow, f'Horizontal overflow on login at {w}px'
            page.screenshot(path=os.path.join(OUT_DIR, f'shot_{w}_login.png'))

            # 2. Log in via mock OTP
            page.fill('#login-email', 'fake@example.com')
            page.fill('#login-mt5', '9990001')
            page.click('#btn-send-code')
            page.wait_for_selector('#login-code', state='visible')
            page.fill('#login-code', '123456')
            page.click('#btn-verify-code')
            page.wait_for_selector('#view-shell:not(.hidden)')
            page.wait_for_timeout(150)

            overflow_home = page.evaluate('document.documentElement.scrollWidth > window.innerWidth')
            assert not overflow_home, f'Horizontal overflow on home at {w}px'
            page.screenshot(path=os.path.join(OUT_DIR, f'shot_{w}_home.png'))

            # 3. Check Journal & Learn
            if w < 768:
                page.click('#bottom-nav button:has-text("Journal")')
            else:
                page.click('#sidebar-nav button:has-text("Journal")')
            page.wait_for_timeout(150)
            assert not page.evaluate('document.documentElement.scrollWidth > window.innerWidth'), f'Overflow on journal at {w}px'
            page.screenshot(path=os.path.join(OUT_DIR, f'shot_{w}_journal.png'))

            if w < 768:
                page.click('#bottom-nav button:has-text("Learn")')
            else:
                page.click('#sidebar-nav button:has-text("Learn")')
            page.wait_for_timeout(150)
            page.screenshot(path=os.path.join(OUT_DIR, f'shot_{w}_learn.png'))

            page.close()
        browser.close()
    assert not errors, f'Console/page errors: {errors}'
    print('Playwright UI checks passed at 360, 768, 1440px!')

if __name__ == '__main__':
    run()
