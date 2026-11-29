import asyncio
from playwright.async_api import async_playwright
import os
URL=os.environ.get('URL','http://127.0.0.1:8080/index.html?peerhost=127.0.0.1:9000')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path':os.environ['CHROME']} if os.environ.get('CHROME') else {}))
        errs=[]
        async def mk(name):
            ctx = await b.new_context(viewport={'width':1300,'height':900})
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(name+':'+str(e)))
            await pg.goto(URL); await pg.fill('#name', name); return ctx, pg
        hc, host = await mk('Pavels')
        await host.click('#btnCreate')
        await host.wait_for_function("document.getElementById('lobbyCode').textContent.trim().length===4 && document.getElementById('lobbyCode').textContent!=='····'", timeout=15000)
        code = (await host.text_content('#lobbyCode')).strip(); print('code', code)
        clients=[]
        for n in ['Janis','Andris']:
            c, pg = await mk(n); await pg.fill('#joinCode', code); await pg.click('#btnJoin'); clients.append((c,pg))
        await host.wait_for_function("document.querySelectorAll('#lobbyPlayers li').length===3", timeout=20000)
        print('lobby ok'); await host.click('#btnStart')
        pages=[host]+[pg for _,pg in clients]
        for pg in pages:
            await pg.wait_for_selector('#keepBtn', timeout=10000); await pg.click('#pick .ticket >> nth=0'); await pg.click('#pick .ticket >> nth=1'); await pg.click('#keepBtn')
        await asyncio.sleep(1)
        # play 6 turns: current player draws deck twice
        for t in range(6):
            for pg in pages:
                if 'mine' in (await pg.get_attribute('#banner','class') or ''):
                    await pg.click('#deckBtn'); await asyncio.sleep(.4); await pg.click('#deckBtn'); await asyncio.sleep(.6); break
        texts=[await pg.text_content('#log') for pg in pages]
        print('logs equal:', texts[0]==texts[1]==texts[2]); print(texts[0][-200:])
        # disconnect Janis and reconnect
        c,pg = clients[0]; await pg.close(); await asyncio.sleep(2)
        print('host sees offline:', 'offline' in await host.text_content('#players'))
        pg2 = await c.new_page(); pg2.on('pageerror', lambda e: errs.append('re:'+str(e)))
        await pg2.goto(URL); await pg2.fill('#joinCode', code); await pg2.click('#btnJoin')
        await pg2.wait_for_selector('#game:not(.hidden)', timeout=15000); await asyncio.sleep(1)
        print('reconnected, host offline badge gone:', 'offline' not in await host.text_content('#players'))
        print('cards restored:', await pg2.text_content('#cards'))
        await pg2.screenshot(path='client.png')
        print('errs', errs)
        await b.close()
asyncio.run(main())
