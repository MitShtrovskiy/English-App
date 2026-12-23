import base64
from _common import *
PORT = free_port()
BASE = f'http://localhost:{PORT}/'
FAKE_YT = r"""
window.YT = { PlayerState:{PLAYING:1}, Player: function(el, opts){
  const self=this; let t=(opts.playerVars&&opts.playerVars.start)||0, state=-1, rate=1;
  const ifr=document.createElement('iframe'); ifr.style.background='#334'; if (el.replaceWith) el.replaceWith(ifr);
  const ev=opts.events||{};
  this.getCurrentTime=()=>t; this.getDuration=()=>120;
  this.playVideo=()=>{state=1; ev.onStateChange&&ev.onStateChange({data:1})};
  this.pauseVideo=()=>{state=2; ev.onStateChange&&ev.onStateChange({data:2})};
  this.seekTo=x=>{t=x}; this.setPlaybackRate=r=>{rate=r}; this.getVideoData=()=>({title:'Naruto Episode 1 (English Dub)'});
  this.destroy=()=>{}; this.getPlaylist=()=>['aaaaaaaaaaa','bbbbbbbbbbb'];
  setInterval(()=>{ if(state===1) t+=0.05*rate; },50);
  setTimeout(()=>{ ev.onReady&&ev.onReady({target:self}); },100);
}};
setTimeout(()=>window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady(),10);
"""
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
async def main():
    srv = subprocess.Popen([sys.executable,'-m','http.server',str(PORT)],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    errors=[]
    async with async_playwright() as p:
        b = await launch(p)
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error',) else None)
        page.on('pageerror', lambda e: errors.append('PAGEERROR: '+str(e)))
        async def yt_api(route): await route.fulfill(status=200, content_type='text/javascript', body=FAKE_YT)
        async def thumb(route): await route.fulfill(status=200, content_type='image/png', body=PNG)
        async def mock(route):
            url = route.request.url
            if '/yt/playlist' in url:
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({'title':'Naruto (English Dub)','videos':[{'id':'aaaaaaaaaaa','title':'Naruto Episode 1 (English Dub)'},{'id':'bbbbbbbbbbb','title':'Naruto Episode 2 (English Dub)'}]}))
            elif '/yt/captions' in url and 'aaaaaaaaaaa' in url:
                cues=[{'s':0.2,'e':1.4,'text':"Hey, wait for me!"},{'s':1.5,'e':3.0,'text':"I won't give up, believe it!"},{'s':3.1,'e':5,'text':"We're running out of time."}]
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({'cues':cues,'kind':'manual','lang':'en','title':'Naruto Episode 1'}))
            elif '/yt/captions' in url:
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({'error':'YouTube не отдал субтитры (ANDROID: нет субтитров)'}))
            else:
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({'results':[{'id':11}]}))
        await page.route('https://www.youtube.com/iframe_api', yt_api)
        await page.route('https://i.ytimg.com/**', thumb)
        await page.route('https://mock-proxy.example.workers.dev/**', mock)
        await page.goto(BASE+'#settings'); await page.wait_for_timeout(500)
        await page.fill('#s-proxy','https://mock-proxy.example.workers.dev'); await page.click('[data-a="proxy"]'); await page.wait_for_timeout(600)
        await page.goto(BASE+'#anime'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('y1-empty.png'))
        await page.click('.empty [data-a="add"]'); await page.wait_for_timeout(400)
        await page.fill('#yt-url','https://youtube.com/playlist?list=PLabcdefghijklmnop')
        await page.screenshot(path=shot('y2-link.png'))
        await page.click('#yt-form button[type=submit]'); await page.wait_for_timeout(1500)
        await page.screenshot(path=shot('y3-series.png'))
        await page.click('.ep-main >> nth=0'); await page.wait_for_timeout(1500)
        await page.click('[data-a="auto"]'); await page.wait_for_timeout(200)
        await page.click('[data-a="play"]'); await page.wait_for_timeout(2000)
        await page.screenshot(path=shot('y4-watch.png'))
        st = await page.evaluate("document.querySelector('#cue-now').innerText")
        print('cue-now after autopause:', st)
        assert st.strip() == 'Hey, wait for me!', 'автопауза должна держать первую реплику'
        print('btn:', await page.evaluate("document.querySelector('#btn-play').innerHTML.includes('rect') ? 'pause-icon(playing)' : 'play-icon(paused)'"), await page.evaluate("document.querySelector('#t-cur').innerText"))
        await page.click('#cue-now .w >> nth=2'); await page.wait_for_timeout(700)
        await page.click('[data-a="learn"]'); await page.wait_for_timeout(300)
        await page.mouse.click(195,40); await page.wait_for_timeout(400)
        await page.click('#hdr-back'); await page.wait_for_timeout(800)
        await page.screenshot(path=shot('y5-series-after.png'))
        await page.click('.ep-main >> nth=1'); await page.wait_for_timeout(1500)
        await page.screenshot(path=shot('y6-nocaps.png'))
        await page.goto(BASE+'#anime'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('y7-list.png'))
        # одно видео в существующий сериал
        await page.click('#hdr-action [data-a="add"]'); await page.wait_for_timeout(400)
        await page.click('[data-m="yt"]'); await page.wait_for_timeout(500)
        await page.fill('#yt-url','https://youtu.be/ccccccccccc'); await page.click('#yt-form button[type=submit]'); await page.wait_for_timeout(600)
        await page.screenshot(path=shot('y8-choose.png'))
        await b.close()
    srv.terminate()
    print('\n'.join(errors[:30]) or 'NO ERRORS')
asyncio.run(main())
