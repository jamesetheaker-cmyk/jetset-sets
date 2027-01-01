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

export function createPlayer(stage, { onEnded, onChange, onState, onStall }) {
  let cur = null, api = null, gen = 0, playing = false, pending = null;
  const setPlaying = (p) => { playing = p; onState?.(p); };

  async function load(set, { start = 0, autoplay = false } = {}) {
    const my = ++gen;
    try { api?.destroy?.(); } catch {}
    api = null; cur = set; setPlaying(false);
    pending = autoplay ? start || 0 : null;
    stage.innerHTML = '';
    onChange?.(set);
    const ready = (a) => {
      if (my !== gen) return;
      api = a;
      if (start && !autoplay) a.seek(start);
      if (pending != null) { if (pending) a.seek(pending); a.play(); pending = null; }
    };

    if (set.platform === 'youtube') {
      const div = document.createElement('div');
      div.className = 'yt';
      stage.appendChild(div);
      try { await ytReady(); } catch {
        if (my !== gen) return;
        div.className = '';
        div.innerHTML = `<p class="note" style="padding:0 14px">YouTube's player didn't load. <a style="color:var(--lime)" href="${set.url}" target="_blank" rel="noopener">Open in YouTube ↗</a></p>`;
        return;
      }
      if (my !== gen) return;
      // Watchdog: if YouTube keeps starting and stopping without getting past the first seconds,
      // it isn't streaming on this connection (often a VPN or a network YouTube has flagged). Say so.
      let flips = 0, best = 0, since = 0, dog = null;
      const watch = () => {
        clearInterval(dog); since = Date.now(); flips = 0; best = 0;
        dog = setInterval(() => {
          if (my !== gen) return clearInterval(dog);
          const t = p.getCurrentTime?.() ?? 0;
          best = Math.max(best, t);
          if (best > 4) return clearInterval(dog);
          if (Date.now() - since > 10000 && flips >= 3) { clearInterval(dog); onStall?.(set, 'stuck'); }
        }, 1000);
      };
      const p = new YT.Player(div, {
        videoId: set.embed, width: '100%',
        playerVars: { playsinline: 1, autoplay: autoplay ? 1 : 0, start: Math.floor(start), rel: 0 },
        events: {
          onReady: () => ready({ play: () => p.playVideo(), pause: () => p.pauseVideo(), seek: (s) => p.seekTo(s, true),
            time: async () => p.getCurrentTime?.() ?? 0, destroy: () => p.destroy() }),
          onStateChange: (e) => {
            flips++;
            if (e.data === 1) { setPlaying(true); if (!dog) watch(); }
            else if (e.data === 2) setPlaying(false);
            else if (e.data === 0) { setPlaying(false); onEnded?.(); }
          },
          onError: (e) => { clearInterval(dog); onStall?.(set, 'error ' + e.data); }
        }
      });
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

  // Play this set now. Returns true if it started; false if the phone wants a tap on the player itself.
  async function play(set, start) {
    if (cur?.id !== set.id) await load(set, { start, autoplay: true });
    else if (api) { if (start != null) api.seek(start); api.play(); }
    else pending = start || 0;
    await new Promise((r) => setTimeout(r, 1500));
    return playing;
  }

  function stop() {
    gen++;
    try { api?.destroy?.(); } catch {}
    api = null; cur = null; stage.innerHTML = ''; setPlaying(false); onChange?.(null);
  }

  return {
    load, play, stop,
    toggle: () => api && (playing ? api.pause() : api.play()),
    pause: () => { if (api && playing) api.pause(); },
    seek: (s) => api?.seek(s),
    time: () => (api ? api.time() : Promise.resolve(0)),
    get current() { return cur; },
    get playing() { return playing; }
  };
}
