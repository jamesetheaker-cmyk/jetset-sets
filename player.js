// Plays one set at a time through the platform's own embedded player.
// Nothing is downloaded or re-hosted: each platform streams its own audio and video.
//
// load(set) puts the official player on screen, paused, so the listener's first tap
// lands on it. play() starts it through the platform's player API where the browser allows.

const scripts = {};
function loadScript(src) {
  return scripts[src] ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = ok; s.onerror = fail;
    document.head.appendChild(s);
  });
}
function ytReady() {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((ok, fail) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); ok(); };
    loadScript('https://www.youtube.com/iframe_api').catch(fail);
    setTimeout(() => fail(new Error('timeout')), 10000);
  });
}

export function createPlayer(stage, ytBox, { onEnded, onChange, onState, onStall, onVideo }) {
  let cur = null, api = null, gen = 0, playing = false, pending = null;
  const setPlaying = (p) => { playing = p; onState?.(p); };

  // One YouTube player for the whole visit, made as the app opens. A video is then cued into it
  // (instant) and started from the listener's tap. Making a new player on the tap would start it
  // outside the tap, which iPhone refuses, so a second tap was needed.
  let yt = null, ytVid = null, flips = 0, best = 0, since = 0, dog = null;
  const ytP = ytReady().then(() => new Promise((ok) => {
    const div = document.createElement('div');
    ytBox.appendChild(div);
    const p = new YT.Player(div, {
      width: '100%', height: '100%',
      playerVars: { playsinline: 1, rel: 0 },
      events: {
        onReady: () => { yt = p; ok(p); },
        onStateChange: (e) => {
          if (cur?.platform !== 'youtube' || cur.embed !== ytVid) return; // a cued preview, not what's playing
          flips++;
          if (e.data === 1) { setPlaying(true); if (!dog) watch(); }
          else if (e.data === 2) setPlaying(false);
          else if (e.data === 0) { setPlaying(false); onEnded?.(); }
        },
        onError: (e) => { if (cur?.platform === 'youtube') { clearInterval(dog); onStall?.(cur, 'error ' + e.data); } }
      }
    });
  })).catch(() => null);
  // Watchdog: if YouTube keeps starting and stopping without getting past the first seconds,
  // it isn't streaming on this connection. Say so.
  function watch() {
    clearInterval(dog); since = Date.now(); flips = 0; best = 0;
    const me = cur;
    dog = setInterval(() => {
      if (cur !== me || !yt) { clearInterval(dog); dog = null; return; }
      best = Math.max(best, yt.getCurrentTime?.() ?? 0);
      if (best > 4) { clearInterval(dog); return; }
      if (Date.now() - since > 10000 && flips >= 3) { clearInterval(dog); onStall?.(cur, 'stuck'); }
    }, 1000);
  }
  const ytApi = {
    play: () => yt.playVideo(), pause: () => yt.pauseVideo(), seek: (s) => yt.seekTo(s, true),
    time: async () => yt?.getCurrentTime?.() ?? 0, destroy: () => { try { yt.stopVideo(); } catch {} ytVid = null; }
  };
  function dropCurrent() {
    try { api?.destroy?.(); } catch {}
    if (cur?.platform === 'youtube') { try { yt?.stopVideo(); } catch {} ytVid = null; }
    clearInterval(dog); dog = null;
    api = null; stage.innerHTML = '';
  }

  async function load(set, { start = 0, autoplay = false } = {}) {
    const my = ++gen;
    dropCurrent();
    cur = set; setPlaying(false);
    pending = autoplay ? start || 0 : null;
    onChange?.(set);
    const ready = (a) => {
      if (my !== gen) return;
      api = a;
      if (start && !autoplay) a.seek(start);
      if (pending != null) { if (pending) a.seek(pending); a.play(); pending = null; }
    };

    if (set.platform === 'youtube') {
      const p = await ytP;
      if (my !== gen) return;
      if (!p) {
        stage.innerHTML = `<p class="note" style="padding:0 14px">YouTube's player didn't load. <a style="color:var(--lime)" href="${set.url}" target="_blank" rel="noopener">Open in YouTube ↗</a></p>`;
        return;
      }
      ytVid = set.embed; flips = 0;
      if (autoplay) p.loadVideoById({ videoId: set.embed, startSeconds: start || 0 });
      else p.cueVideoById({ videoId: set.embed, startSeconds: start || 0 });
      api = ytApi; pending = null;
      onChange?.(set);
    } else if (set.platform === 'mixcloud') {
      const f = document.createElement('iframe');
      f.height = 60; f.allow = 'autoplay; encrypted-media';
      f.title = 'Mixcloud player: ' + set.title;
      f.src = `https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&autoplay=${autoplay ? 1 : 0}&feed=` + encodeURIComponent(set.embed);
      stage.appendChild(f);
      loadScript('https://widget.mixcloud.com/media/js/widgetApi.js').then(async () => {
        if (my !== gen || !window.Mixcloud) return;
        const w = Mixcloud.PlayerWidget(f);
        await w.ready;
        w.events.play.on(() => setPlaying(true));
        w.events.pause.on(() => setPlaying(false));
        w.events.ended.on(() => { setPlaying(false); onEnded?.(); });
        ready({ play: () => w.play(), pause: () => w.pause(), seek: (s) => w.seek(s), time: () => w.getPosition() });
      }).catch(() => {});
    } else if (set.platform === 'soundcloud') {
      const f = document.createElement('iframe');
      f.height = 20; f.allow = 'autoplay';
      f.title = 'SoundCloud player: ' + set.title;
      f.src = `https://w.soundcloud.com/player/?visual=false&show_artwork=false&auto_play=${autoplay}&color=%23c6ff3a&url=` + encodeURIComponent(set.embed);
      stage.appendChild(f);
      loadScript('https://w.soundcloud.com/player/api.js').then(() => {
        if (my !== gen || !window.SC) return;
        const w = SC.Widget(f);
        w.bind(SC.Widget.Events.READY, () => {
          w.bind(SC.Widget.Events.PLAY, () => setPlaying(true));
          w.bind(SC.Widget.Events.PAUSE, () => setPlaying(false));
          w.bind(SC.Widget.Events.FINISH, () => { setPlaying(false); onEnded?.(); });
          ready({ play: () => w.play(), pause: () => w.pause(), seek: (s) => w.seekTo(s * 1000),
            time: () => new Promise((ok) => w.getPosition((ms) => ok(ms / 1000))) });
        });
      }).catch(() => {});
    }
  }

  // Show a YouTube set's video, cued and paused, while something else keeps playing, so that one
  // tap can switch to it. Not possible while another YouTube video plays (one player).
  function preview(set) {
    if (cur?.platform === 'youtube') return false;
    const go = (p) => { if (!p || cur?.platform === 'youtube') return; ytVid = set.embed; p.cueVideoById({ videoId: set.embed }); onVideo?.(); };
    if (yt) go(yt); else ytP.then(go);
    return true;
  }

  // Play this set now. Returns true if it started; false if the phone wants a tap on the player itself.
  async function play(set, start) {
    if (set.platform === 'youtube' && yt) {
      // Everything here runs inside the tap, which is what lets iPhone start the sound.
      if (cur?.id !== set.id) {
        gen++;
        const cued = ytVid === set.embed;
        try { if (cur?.platform !== 'youtube') api?.destroy?.(); } catch {}
        stage.innerHTML = ''; clearInterval(dog); dog = null;
        cur = set; api = ytApi; pending = null; setPlaying(false); flips = 0;
        if (cued && start == null) yt.playVideo();
        else { ytVid = set.embed; yt.loadVideoById({ videoId: set.embed, startSeconds: start || 0 }); }
        onChange?.(set);
      } else { if (start != null) yt.seekTo(start, true); yt.playVideo(); }
    } else if (cur?.id !== set.id) await load(set, { start, autoplay: true });
    else if (api) { if (start != null) api.seek(start); api.play(); }
    else pending = start || 0;
    await new Promise((r) => setTimeout(r, 1500));
    return playing;
  }

  function stop() {
    gen++;
    dropCurrent();
    try { yt?.stopVideo(); } catch {}
    ytVid = null;
    cur = null; setPlaying(false); onChange?.(null);
  }

  return {
    load, play, stop, preview,
    toggle: () => api && (playing ? api.pause() : api.play()),
    pause: () => { if (api && playing) api.pause(); },
    seek: (s) => api?.seek(s),
    time: () => (api ? api.time() : Promise.resolve(0)),
    get current() { return cur; },
    get playing() { return playing; },
    get ytVideo() { return ytVid; }
  };
}
