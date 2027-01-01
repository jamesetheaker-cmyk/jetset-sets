"""Opens the live app in a phone-sized browser, plays a YouTube set and logs what the player does."""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = "https://jamesetheaker-cmyk.github.io/jetset-sets/"

async def probe(p, kind):
    dev = p.devices["iPhone 15"] if kind == "webkit" else {"viewport": {"width": 390, "height": 844}}
    b = await (p.webkit if kind == "webkit" else p.chromium).launch()
    ctx = await b.new_context(**dev)
    pg = await ctx.new_page()
    logs = []
    pg.on("console", lambda m: logs.append(f"console {m.type}: {m.text[:200]}"))
    pg.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    sets = await pg.evaluate("fetch('data/sets.json').then(r=>r.json())")
    yt = [s for s in sets if s["platform"] == "youtube" and not s.get("audio")][:1]
    hid = await pg.evaluate("(id)=>{const rows=[...document.querySelectorAll('.row[data-hid]')];return rows.length}", None)
    # open the first YouTube-only row on Home
    rows = await pg.query_selector_all(".row[data-hid]")
    opened = False
    for r in rows:
        if "YOUTUBE" in (await r.inner_text()).upper():
            await r.click(position={"x": 150, "y": 30}); opened = True; break
    await pg.wait_for_timeout(4000)
    print(kind, "opened YouTube set:", opened, await pg.evaluate("location.hash"))
    await pg.click("#playBtn"); 
    samples = []
    for i in range(25):
        await pg.wait_for_timeout(1000)
        st = await pg.evaluate("""(async()=>{const f=document.querySelector('#stage iframe');return {t: Math.round((await window.qPlayer.time())*10)/10, playing: window.qPlayer.playing, body:document.body.className, w:f?f.clientWidth:0, h:f?f.clientHeight:0}})()""")
        samples.append(st)
    # ask the player for its time via the app's player object is not exposed; read the YouTube iframe state via postMessage events
    for s in samples: print(kind, json.dumps(s))
    await pg.screenshot(path=f"yt_{kind}.png")
    for l in logs[-25:]: print(kind, l)
    await b.close()

async def main():
    async with async_playwright() as p:
        for kind in ("chromium", "webkit"):
            try: await probe(p, kind)
            except Exception as e: print(kind, "FAILED", e)
asyncio.run(main())
