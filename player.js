// Plays one set at a time through the platform's own embedded player.
// Nothing is downloaded or re-hosted: each platform streams its own audio and video.

const scripts = {};
function load(src) {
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
    load('https://www.youtube.com/iframe_api').catch(fail);
    setTimeout(() => fail(new Error('timeout')), 10000);
  });
}

export function createPlayer(stage, { onEnded, onChange }) {
  let cur = null;   // the set playing
  let api = null;   // { seek(sec), time() -> Promise<sec>, stop() }
  let gen = 0;

  async function play(set, start = 0) {
    const my = ++gen;
    stop(true);
    cur = set;
    onChange?.(set);
    stage.innerHTML = '';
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
      const p = new YT.Player(div, {
        videoId: set.embed,
        width: '100%',
        playerVars: { playsinline: 1, autoplay: 1, start: Math.floor(start), rel: 0 },
        events: { onStateChange: (e) => { if (e.data === 0) onEnded?.(); } }
      });
      api = {
        seek: (s) => p.seekTo?.(s, true),
        time: async () => p.getCurrentTime?.() ?? 0,
        stop: () => p.destroy?.()
      };
    } else if (set.platform === 'mixcloud') {
      const f = document.createElement('iframe');
      f.height = 60;
      f.allow = 'autoplay';
      f.title = 'Mixcloud player: ' + set.title;
      f.src = 'https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&autoplay=1&feed=' + encodeURIComponent(set.embed);
      stage.appendChild(f);
      api = { seek() {}, time: async () => 0, stop() {} };
      load('https://widget.mixcloud.com/media/js/widgetApi.js').then(async () => {
        if (my !== gen || !window.Mixcloud) return;
        const w = Mixcloud.PlayerWidget(f);
        await w.ready;
        if (start) w.seek(start);
        w.events.ended.on(() => onEnded?.());
        api = { seek: (s) => w.seek(s), time: () => w.getPosition(), stop() {} };
      }).catch(() => {});
    } else if (set.platform === 'soundcloud') {
      const f = document.createElement('iframe');
      f.height = 166;
      f.allow = 'autoplay';
      f.title = 'SoundCloud player: ' + set.title;
      f.src = 'https://w.soundcloud.com/player/?visual=false&auto_play=true&color=%23c6ff3a&url=' + encodeURIComponent(set.embed);
      stage.appendChild(f);
      api = { seek() {}, time: async () => 0, stop() {} };
      load('https://w.soundcloud.com/player/api.js').then(() => {
        if (my !== gen || !window.SC) return;
        const w = SC.Widget(f);
        w.bind(SC.Widget.Events.READY, () => {
          if (start) w.seekTo(start * 1000);
          w.bind(SC.Widget.Events.FINISH, () => onEnded?.());
          api = { seek: (s) => w.seekTo(s * 1000), time: () => new Promise((ok) => w.getPosition((ms) => ok(ms / 1000))), stop() {} };
        });
      }).catch(() => {});
    }
  }

  function stop(quiet) {
    try { api?.stop(); } catch {}
    api = null;
    if (!quiet) { cur = null; stage.innerHTML = ''; onChange?.(null); }
  }

  return {
    play, stop,
    seek: (s) => api?.seek(s),
    time: () => (api ? api.time() : Promise.resolve(0)),
    get current() { return cur; }
  };
}
