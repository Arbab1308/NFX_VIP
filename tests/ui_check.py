import os
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'preview', 'out')
PREVIEW = 'file:///' + os.path.join(OUT_DIR, 'index.html').replace('\\', '/')

WIDTHS = [(360, 800), (768, 1024), (1440, 900)]
SIDEBAR_FROM = 900  # below this the bottom bar and its More sheet are shown instead
TAB_COUNT = {'member': 5, 'admin': 10}


def check_role(browser, role, w, h, query=''):
    where = f'{role}{query} at {w}px'
    errors = []
    page = browser.new_page(viewport={'width': w, 'height': h})
    page.on('pageerror', lambda e: errors.append(str(e)))

    def check(name):
        page.wait_for_timeout(200)
        assert not page.evaluate('document.documentElement.scrollWidth > window.innerWidth'), f'Overflow on {name}, {where}'
        assert not errors, f'Page errors on {name}, {where}: {errors}'
        page.screenshot(path=os.path.join(OUT_DIR, f'shot_{w}_{role}{query.replace("&", "_").replace("=", "")}_{name}.png'))

    page.goto(f'{PREVIEW}?role={role}{query}')
    page.wait_for_load_state('networkidle')
    check('login')
    page.fill('#login-email', 'fake1@example.com')
    page.fill('#login-mt5', '9990001')
    page.click('#btn-send-code')
    page.wait_for_selector('#login-code', state='visible')
    page.fill('#login-code', '123456')
    page.click('#btn-verify-code')

    if role == 'pending':
        page.wait_for_selector('#view-locked:not(.hidden)')
        check('locked')
        page.close()
        return

    page.wait_for_selector('#view-shell:not(.hidden)')
    wide = w >= SIDEBAR_FROM
    assert page.is_visible('#sidebar-nav') == wide, f'Wrong sidebar state, {where}'
    assert page.is_visible('#bottom-nav') != wide, f'Wrong bottom bar state, {where}'

    # (nav selector, position) for every tab, taken from the rendered buttons
    if wide:
        tabs = [('#sidebar-nav button', i) for i in range(page.locator('#sidebar-nav button').count())]
    else:
        more = page.locator('#more-sheet button').count()
        primary = page.locator('#bottom-nav button').count() - (1 if more else 0)  # the last one is More
        tabs = [('#bottom-nav button', i) for i in range(primary)]
        tabs += [('#more-sheet button', i) for i in range(more)]
    assert len(tabs) == TAB_COUNT[role], f'Expected {TAB_COUNT[role]} tabs, found {len(tabs)}, {where}'

    for sel, i in tabs:
        if sel.startswith('#more-sheet'):
            page.locator('#bottom-nav button').last.click()
        btn = page.locator(sel).nth(i)
        name = btn.locator('span').inner_text()
        btn.click()
        page.wait_for_selector('#main-view .skeleton', state='detached')
        assert page.locator('#main-view').inner_text().strip(), f'Empty tab {name}, {where}'
        check(name.replace(' ', '-'))
    page.close()


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for w, h in WIDTHS:
            check_role(browser, 'pending', w, h)
            for role in TAB_COUNT:
                for query in ('', '&empty=1'):
                    check_role(browser, role, w, h, query)
            check_role(browser, 'member', w, h, '&setup=1')
        browser.close()
    print('Playwright UI checks passed at 360, 768, 1440px.')


if __name__ == '__main__':
    run()
