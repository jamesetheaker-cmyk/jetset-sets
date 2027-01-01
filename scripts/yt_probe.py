"""Opens the live app in a phone-sized browser, plays a YouTube set and logs what the player does."""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = "https://jamesetheaker-cmyk.github.io/jetset-sets/"

async def probe(p, kind):
    dev = p.devices["iPhone 15"] if kind == "webkit" else {"viewport": {"width": 390, "height": 844}}
    b = await (p.webkit.launch() if kind == "webkit" else p.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"]))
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
    hook = """(()=>{const v=document.querySelector('video'); if(!v) return 'no video'; if(v.__hooked) return 'ok';
      v.__hooked=1; window.__ev=[]; ['loadstart','emptied','playing','pause','waiting','seeking','seeked','ended','stalled','error','ratechange'].forEach(n=>v.addEventListener(n,()=>window.__ev.push(n+'@'+v.currentTime.toFixed(2)+' rs'+v.readyState))); return 'hooked'})()"""
    for i in range(30):
        await pg.wait_for_timeout(1000)
        fr = next((f for f in pg.frames if "youtube" in f.url), None)
        v = None
        if fr:
            try:
                h = await fr.evaluate(hook)
                v = await fr.evaluate("""(()=>{const v=document.querySelector('video');const err=document.querySelector('.ytp-error');
                  const ev=(window.__ev||[]).splice(0);
                  return {vt: v? Math.round(v.currentTime*10)/10 : null, paused: v? v.paused:null, ready: v? v.readyState:null,
                          msg: err? err.innerText.slice(0,160): null, ev}})()""")
            except Exception as e:
                v = {"frame_error": str(e)[:100]}
        app = await pg.evaluate("(async()=>({t: Math.round((await window.qPlayer.time())*10)/10, playing: window.qPlayer.playing, body: document.body.className}))()")
        samples.append({"app": app, "yt": v})
        if i == 5 and not app["playing"]:
            box = await pg.evaluate("(()=>{const r=document.querySelector('#stage iframe').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
            top = await pg.evaluate("(([x,y])=>{const e=document.elementFromPoint(x,y);return e? e.tagName+'#'+e.id+'.'+e.className:null})", box)
            print(kind, "element on top of the video centre:", top)
            await pg.mouse.click(*box); print(kind, "tapped the video centre")
    for s_ in samples: print(kind, json.dumps(s_))
    await pg.screenshot(path=f"yt_{kind}.png")
    for l in logs[-25:]: print(kind, l)
    await b.close()

async def main():
    async with async_playwright() as p:
        for kind in ("chromium", "webkit"):
            try: await probe(p, kind)
            except Exception as e: print(kind, "FAILED", e)
asyncio.run(main())
