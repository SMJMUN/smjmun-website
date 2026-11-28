/**
 * Development-only simulated player for COURSE_VIDEO_PROVIDER=mock.
 * Speaks the same player.js protocol as the Bunny embed (via the official
 * playerjs Receiver), so <SecurePlayer> runs the exact same code path.
 */

type Ctx = { params: Promise<{ videoId: string }> };

export async function GET(request: Request, ctx: Ctx) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const { videoId } = await ctx.params;
  const url = new URL(request.url);
  const expires = Number(url.searchParams.get("expires") ?? 0);
  const start = Number(url.searchParams.get("t") ?? 0) || 0;
  const autoplay = url.searchParams.get("autoplay") === "true";
  const expired = !expires || expires * 1000 < Date.now();
  const duration = Number(process.env.COURSE_MOCK_DURATION_SEC ?? 300);

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{margin:0;height:100%;background:#050505;color:#fff;font-family:system-ui,sans-serif;overflow:hidden}
  .stage{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;
    background:radial-gradient(circle at 30% 30%,#2a0608,#050505 60%)}
  .t{font-size:clamp(28px,7vw,64px);font-weight:700;font-variant-numeric:tabular-nums;color:#BB8B57}
  .lbl{font-size:11px;letter-spacing:.3em;text-transform:uppercase;color:#ffffff80}
  .err{color:#fca5a5}
</style></head><body>
${
  expired
    ? `<div class="stage"><div class="lbl err">Playback token expired</div><div class="lbl">Mock player · reload to continue</div></div>
       <script src="https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js"></script>
       <script>try{var r=new playerjs.Receiver();r.ready();setTimeout(function(){r.emit('error',{code:403})},50)}catch(e){}</script>`
    : `<div class="stage"><div class="lbl">Mock video · ${videoId.replace(/[^a-z0-9-]/gi, "").slice(0, 24)}</div><div class="t" id="t">0:00</div>
       <div class="lbl" id="st">Paused</div></div>
       <script src="https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js"></script>
       <script>
        var DUR=${duration}, cur=Math.min(${start},DUR), playing=false, timer=null, rate=1, vol=100, muted=false;
        var r=new playerjs.Receiver();
        function fmt(s){s=Math.floor(s);var m=Math.floor(s/60),x=s%60;return m+':'+(x<10?'0':'')+x}
        function paint(){document.getElementById('t').textContent=fmt(cur);
          document.getElementById('st').textContent=(playing?'Playing':'Paused')+' · '+rate+'x'+(muted?' · muted':'')}
        function tick(){cur=Math.min(DUR,cur+0.25*rate);r.emit('timeupdate',{seconds:cur,duration:DUR});paint();
          if(cur>=DUR){pause();r.emit('ended')}}
        function play(){if(playing)return;if(cur>=DUR)cur=0;playing=true;timer=setInterval(tick,250);r.emit('play');paint()}
        function pause(){if(!playing)return;playing=false;clearInterval(timer);r.emit('pause');paint()}
        r.on('play',play);r.on('pause',pause);
        r.on('getCurrentTime',function(cb){cb(cur)});r.on('getDuration',function(cb){cb(DUR)});r.on('getPaused',function(cb){cb(!playing)});
        r.on('setCurrentTime',function(v){cur=Math.max(0,Math.min(DUR,Number(v)||0));r.emit('timeupdate',{seconds:cur,duration:DUR});paint()});
        r.on('setPlaybackRate',function(v){rate=Number(v)||1;paint()});r.on('getPlaybackRate',function(cb){cb(rate)});
        r.on('mute',function(){muted=true;paint()});r.on('unmute',function(){muted=false;paint()});
        r.on('getMuted',function(cb){cb(muted)});r.on('setVolume',function(v){vol=Number(v);paint()});r.on('getVolume',function(cb){cb(vol)});
        window.__mock={get cur(){return cur},get rate(){return rate},get playing(){return playing}};
        paint();r.ready();${autoplay ? "setTimeout(play,300);" : ""}
       </script>`
}
</body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
