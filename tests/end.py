import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width':1400,'height':900}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://127.0.0.1:8080/index.html?sandbox'); await pg.click('#pick .ticket >> nth=0'); await pg.click('#pick .ticket >> nth=1'); await pg.click('#keepBtn')
        await pg.evaluate("""()=>{const h=__G.players.find(p=>p.id==='host'); ['red','orange','yellow','green','blue','purple','black','white'].forEach(c=>h.hand[c]+=8); h.hand.loco+=6; h.trains=8; hostBroadcast();}""")
        await pg.wait_for_function("document.getElementById('banner').classList.contains('mine')", timeout=10000)
        # click Riga-Jurmala route
        rid = await pg.evaluate("MAP.routes.find(r=>(r.a==='JUR'&&r.b==='RIX')||(r.a==='RIX'&&r.b==='JUR')).id")
        await pg.evaluate(f"document.querySelector('.route[data-id=\"{rid}\"]').dispatchEvent(new MouseEvent('click',{{bubbles:true}}))")
        await asyncio.sleep(.3); await pg.screenshot(path='claim.png')
        await pg.click('.opt'); await asyncio.sleep(.3)
        # keep claiming biggest affordable routes on my turns until over
        for i in range(80):
            done = await pg.evaluate("__G.phase==='over'")
            if done: break
            await pg.evaluate("""()=>{ if(__G.players[__G.turn].id!=='host'||__G.phase!=='play') return; const h=__G.players.find(p=>p.id==='host');
               const r=MAP.routes.filter(r=>!Engine.routeBlocked(__G,r,h)&&Engine.payOptions(h,r).length).sort((a,b)=>b.len-a.len)[0];
               if(r) send({type:'claim',routeId:r.id,color:Engine.payOptions(h,r)[0].key}); else send({type:'drawDeck'}); }""")
            await asyncio.sleep(.8)
        await asyncio.sleep(.5); await pg.screenshot(path='over.png')
        print('phase', await pg.evaluate("__G.phase"), errs)
        m = await b.new_page(viewport={'width':390,'height':844}, device_scale_factor=2)
        await m.goto('http://127.0.0.1:8080/index.html?sandbox'); await m.click('#pick .ticket >> nth=0'); await m.click('#pick .ticket >> nth=1'); await m.click('#keepBtn'); await asyncio.sleep(.5)
        await m.screenshot(path='mobile.png', full_page=True)
        await b.close()
asyncio.run(main())
