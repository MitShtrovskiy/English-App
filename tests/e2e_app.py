from _common import *
PORT = free_port()
BASE = f'http://localhost:{PORT}/'
async def main():
    srv = subprocess.Popen([sys.executable,'-m','http.server',str(PORT)],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    errors=[]
    async with async_playwright() as p:
        b = await launch(p)
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error','warning') else None)
        page.on('pageerror', lambda e: errors.append('PAGEERROR: '+str(e)))
        await page.goto(BASE)
        await page.wait_for_timeout(800)
        await page.screenshot(path=shot('01-anime-empty.png'))
        # новый сериал из файлов
        await page.click('#hdr-action [data-a="add"]')
        await page.wait_for_timeout(400)
        await page.click('[data-m="files"]')
        await page.wait_for_timeout(500)
        await page.fill('#dlg-input','Naruto')
        async with page.expect_file_chooser() as fc:
            await page.click('#dlg-form button[type=submit]')
        chooser = await fc.value
        await chooser.set_files([os.path.join(FIX, 'ep1.srt'),os.path.join(FIX, 'ep1.mp4')])
        await page.wait_for_timeout(800)
        await page.screenshot(path=shot('02-series.png'))
        await page.click('.ep-main')
        await page.wait_for_timeout(1200)
        await page.click('[data-a="play"]')
        await page.wait_for_timeout(2500)
        await page.screenshot(path=shot('03-watch.png'))
        # тап по слову
        await page.click('#cue-now .w >> nth=1')
        await page.wait_for_timeout(1500)
        await page.screenshot(path=shot('04-wordsheet.png'))
        await page.click('[data-a="learn"]')
        await page.wait_for_timeout(500)
        await page.mouse.click(195, 40)
        await page.wait_for_timeout(400)
        # ещё одно слово из списка
        await page.click('.cue[data-i="2"] .w >> nth=2')
        await page.wait_for_timeout(1000)
        await page.click('[data-a="learn"]')
        await page.wait_for_timeout(300)
        await page.mouse.click(195, 40)
        await page.wait_for_timeout(300)
        await page.screenshot(path=shot('05-watch-marked.png'))
        # книги
        await page.goto(BASE+'#books'); await page.wait_for_timeout(600)
        async with page.expect_file_chooser() as fc:
            await page.click('.view [data-a="import"]')
        ch = await fc.value
        await ch.set_files(os.path.join(FIX, 'test.epub'))
        await page.wait_for_timeout(1500)
        await page.screenshot(path=shot('06-reader.png'))
        await page.click('.rd-text .w >> nth=2')
        await page.wait_for_timeout(800)
        await page.click('[data-a="learn"]'); await page.wait_for_timeout(300)
        await page.mouse.click(195, 40); await page.wait_for_timeout(300)
        await page.click('#hdr-action [data-a="toc"]'); await page.wait_for_timeout(500)
        await page.screenshot(path=shot('07-toc.png'))
        await page.mouse.click(195, 40); await page.wait_for_timeout(300)
        await page.goto(BASE+'#books'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('08-books.png'))
        await page.goto(BASE+'#catalog'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('09-catalog.png'))
        # слова
        await page.goto(BASE+'#words'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('10-words.png'))
        await page.click('.wrow'); await page.wait_for_timeout(500)
        await page.screenshot(path=shot('11-word-detail.png'))
        await page.mouse.click(195, 40); await page.wait_for_timeout(300)
        # практика
        await page.goto(BASE+'#practice'); await page.wait_for_timeout(800)
        await page.screenshot(path=shot('12-practice.png'))
        await page.click('[data-a="start"]'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('13-ex1.png'))
        for i in range(8):
            btn = None
            for sel in ['[data-a="next"]', '[data-r="3"]', '[data-a="show"]', '.opt:not(.locked)']:
                el = await page.query_selector(sel)
                if el and await el.is_visible(): btn = el; break
            if not btn:
                # listen or build
                if await page.query_selector('#lin'):
                    await page.fill('#lin','wait'); await page.click('#lform button'); await page.wait_for_timeout(300)
                    await page.screenshot(path=shot(f'14-ex-{i}.png')); 
                    continue
                pool = await page.query_selector_all('#pool .chip:not(.used)')
                if pool:
                    for c in pool: await c.click()
                    await page.click('#cb'); await page.wait_for_timeout(300)
                    await page.screenshot(path=shot(f'14-ex-{i}.png'))
                    continue
                break
            await btn.click(); await page.wait_for_timeout(400)
            await page.screenshot(path=shot(f'14-ex-{i}.png'))
        await page.goto(BASE+'#settings'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('15-settings.png'), full_page=True)
        # тёмная тема
        await page.emulate_media(color_scheme='dark')
        await page.goto(BASE+'#practice'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('16-practice-dark.png'))
        await page.goto(BASE+'#anime'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('17-anime-dark.png'))
        await b.close()
    srv.terminate()
    print('\n'.join(errors[:40]) or 'NO ERRORS')
asyncio.run(main())
