const { seg, eo, eio, eob, lerp, TextFx } = kit;
const F = (c) => ' style="fill:' + c + '"';
Object.assign(W, {
  // Fita cassete, 400 x 250. Os dois grupos -reel giram.
  cassette(cls) {
    const reel = (x) => '<circle cx="' + x + '" cy="2" r="' + (x < 0 ? 33 : 25) + '"' + F('var(--soft)') + '/><g transform="translate(' + x + ' 2)"><g class="' + cls + '-reel"><circle r="20"' + F('var(--paper)') + '/>' + [0, 120, 240].map((a) => '<rect x="-3.5" y="-20" width="7" height="11" transform="rotate(' + a + ')"' + F('var(--dark)') + '/>').join('') + '<circle r="6"' + F('var(--dark)') + '/></g></g>';
    return '<g class="' + cls + '"><rect x="-190" y="-111" width="400" height="250" rx="24"' + F('var(--shade)') + '/><rect x="-200" y="-125" width="400" height="250" rx="24"' + F('var(--main)') + '/>' +
      '<rect x="-172" y="-100" width="344" height="160" rx="12"' + F('var(--paper)') + '/><path d="M-172 -88 Q-172 -100 -160 -100 H160 Q172 -100 172 -88 V-66 H-172 Z"' + F('var(--accent)') + '/><rect x="-172" y="-58" width="344" height="8"' + F('var(--peach)') + '/>' +
      '<rect x="-115" y="-34" width="230" height="72" rx="36"' + F('var(--dark)') + '/>' + reel(-62) + reel(62) +
      '<path d="M-124 125 L-98 76 H98 L124 125 Z"' + F('var(--deep)') + '/><circle cx="-58" cy="103" r="9"' + F('var(--dark)') + '/><circle cx="58" cy="103" r="9"' + F('var(--dark)') + '/>' +
      [[-180, -105], [180, -105], [-180, 105], [180, 105]].map((p) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="6"' + F('var(--deep)') + '/>').join('') + '</g>';
  },
  // Discman generico, raio 175. O CD no grupo -spin gira.
  discman(cls) {
    // Tampa fechada: o CD so aparece pela janela pequena. Dois fones de ouvido pequenos, cada um no seu fio.
    const bud = (x, y, a) => '<g transform="translate(' + x + ' ' + y + ') rotate(' + a + ')"><rect x="-6" y="0" width="12" height="34" rx="6"' + F('var(--soft)') + '/><circle r="21"' + F('var(--accent)') + '/><circle r="10"' + F('var(--ember)') + '/></g>';
    return '<g class="' + cls + '"><path d="M160 70 C215 95 245 30 236 -26" style="fill:none;stroke:var(--soft);stroke-width:5;stroke-linecap:round"/><path d="M160 70 C240 150 330 100 316 34" style="fill:none;stroke:var(--soft);stroke-width:5;stroke-linecap:round"/>' + bud(238, -58, 8) + bud(320, 2, 14) +
      '<circle cx="10" cy="14" r="175"' + F('var(--shade)') + '/><rect x="-52" y="-186" width="104" height="30" rx="10"' + F('var(--pine)') + '/><circle r="175"' + F('var(--pine)') + '/><circle r="166"' + F('var(--spruce)') + '/><circle r="150" style="fill:none;stroke:var(--mint);stroke-width:3;opacity:.7"/>' +
      '<rect x="-56" y="-78" width="112" height="12" rx="6"' + F('var(--mint)') + '/><rect x="-34" y="-54" width="68" height="9" rx="4.5"' + F('var(--pine)') + '/><circle cx="118" cy="-14" r="10"' + F('var(--pine)') + '/><circle cx="118" cy="-14" r="4"' + F('var(--mint)') + '/>' +
      '<clipPath id="' + cls + '-clip"><rect x="-36" y="52" width="72" height="86" rx="16"/></clipPath><rect x="-44" y="44" width="88" height="102" rx="22"' + F('var(--dark)') + '/>' +
      '<g clip-path="url(#' + cls + '-clip)"><g class="' + cls + '-spin"><circle r="150"' + F('var(--sky)') + '/>' + [0, 120, 240].map((a) => '<path d="M0 0 L146 -34 A150 150 0 0 1 146 34 Z" transform="rotate(' + a + ')" style="fill:var(--paper);opacity:.6"/>').join('') + '</g></g></g>';
  },
  // Tocador de MP3 generico, 190 x 320. A barra -prog da tela anda com a musica.
  player(cls) {
    return '<g class="' + cls + '"><rect x="-85" y="-146" width="190" height="320" rx="28"' + F('var(--shade)') + '/><rect x="-95" y="-160" width="190" height="320" rx="28"' + F('var(--paper)') + '/>' +
      '<rect x="-68" y="-132" width="136" height="112" rx="10"' + F('var(--dark)') + '/>' + // Tela de musica tocando, generica: capa pequena, titulo e artista em linhas, barra de progresso e tempos.
      '<rect x="-58" y="-122" width="40" height="40" rx="5"' + F('var(--deep)') + '/><circle cx="-38" cy="-102" r="12"' + F('var(--accent)') + '/><circle cx="-38" cy="-102" r="4"' + F('var(--deep)') + '/>' +
      '<rect x="-10" y="-116" width="64" height="8" rx="4"' + F('var(--paper)') + '/><rect x="-10" y="-101" width="44" height="6" rx="3"' + F('var(--soft)') + '/><rect x="-10" y="-90" width="30" height="5" rx="2.5"' + F('var(--soft)') + '/>' +
      '<rect x="-58" y="-62" width="116" height="6" rx="3"' + F('var(--soft)') + '/><rect class="' + cls + '-prog" x="-58" y="-62" width="52" height="6" rx="3"' + F('var(--sky)') + '/>' +
      '<rect x="-58" y="-48" width="18" height="5" rx="2.5"' + F('var(--soft)') + '/><rect x="40" y="-48" width="18" height="5" rx="2.5"' + F('var(--soft)') + '/>' +
      '<circle cy="72" r="60"' + F('var(--sky)') + '/><circle cy="72" r="22"' + F('var(--paper)') + '/>' + [[0, 28], [0, 116], [-44, 72], [44, 72]].map((p) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4.5"' + F('var(--deep)') + '/>').join('') + '</g>';
  },
  // Radio toca-fitas, 380 x 220. Os cones -cone pulsam.
  boombox(cls) {
    const spk = (x) => '<g transform="translate(' + x + ' 30)"><circle r="66"' + F('var(--dark)') + '/><g class="' + cls + '-cone"><circle r="48"' + F('var(--sulphur)') + '/><circle r="31"' + F('var(--accent)') + '/><circle r="12"' + F('var(--dark)') + '/></g></g>';
    return '<g class="' + cls + '"><path d="M-150 -108 L-205 -200" style="fill:none;stroke:var(--soft);stroke-width:6;stroke-linecap:round"/><circle cx="-205" cy="-200" r="8"' + F('var(--soft)') + '/>' +
      '<path d="M-120 -104 V-146 Q-120 -168 -98 -168 H98 Q120 -168 120 -146 V-104" style="fill:none;stroke:var(--soft);stroke-width:14"/>' +
      '<rect x="-180" y="-96" width="380" height="220" rx="20"' + F('var(--shade)') + '/><rect x="-190" y="-110" width="380" height="220" rx="20"' + F('var(--grape)') + '/><path d="M-190 -64 V-90 Q-190 -110 -170 -110 H170 Q190 -110 190 -90 V-64 Z"' + F('var(--violet)') + '/>' +
      [0, 1, 2, 3, 4].map((i) => '<rect x="' + (-61 + i * 26) + '" y="-98" width="18" height="22" rx="4"' + F(i === 2 ? 'var(--accent)' : 'var(--dark)') + '/>').join('') + spk(-118) + spk(118) +
      '<rect x="-42" y="-50" width="84" height="22" rx="6"' + F('var(--sky)') + '/><rect x="8" y="-50" width="5" height="22"' + F('var(--accent)') + '/><rect x="-42" y="-16" width="84" height="64" rx="8"' + F('var(--paper)') + '/><circle cx="-18" cy="16" r="10"' + F('var(--dark)') + '/><circle cx="18" cy="16" r="10"' + F('var(--dark)') + '/></g>';
  },
});
kit.scene('capa', {
  init(kit) {
    this.vortex = W.vortex(kit, 'capa-vortex', 540, 640, 600);
    // Quatro aparelhos, um por canto: fita, tocador, discman e radio.
    this.things = [
      { k: 'cassette', x: 225, y: 285, s: 0.95, rot: -7, t0: -1, ph: 2.1 },
      { k: 'player', x: 890, y: 270, s: 0.95, rot: 7, t0: 0.3, ph: 5.5 },
      { k: 'discman', x: 215, y: 1170, s: 0.85, rot: -8, t0: 0.6, ph: 3.3 },
      { k: 'boombox', x: 770, y: 1195, s: 0.95, rot: 3, t0: 0.9, ph: 4.6 },
    ];
    kit.stage.append(kit.h('<div class="ground">' + this.vortex.markup +
      '<div class="words glass capa-words" style="left:80px;top:440px;width:920px"><p class="chip capa-chip">EDIÇÃO #1</p><h1 class="line capa-title">relembre</h1><p class="tag capa-tag">essa faixa passou batida?</p><p class="sub capa-sub">5 faixas do acervo para ouvir de novo</p><p class="site capa-site">OMNIMUSICS.COM.BR</p></div>' +
      '<svg class="art capa-front" viewBox="0 0 1080 1350">' + this.things.map((o) => '<g class="capa-p-' + o.k + '">' + W[o.k]('capa-' + o.k) + '</g>').join('') + '</svg>' +
      '<div class="capa-logo" style="position:absolute;left:430px;top:56px;width:220px;height:64px;background:url(' + kit.assets.url('omni-logo.webp') + ') center/contain no-repeat"></div></div>'));
    const q = (s) => kit.stage.querySelector(s), qa = (s) => Array.from(kit.stage.querySelectorAll(s));
    this.vortex.bind(q('.capa-vortex'));
    this.things.forEach((o) => { o.el = q('.capa-p-' + o.k); });
    Object.assign(this, { reels: qa('.capa-cassette-reel'), cd: q('.capa-discman-spin'), prog: q('.capa-player-prog'), cones: qa('.capa-boombox-cone'),
      tag: q('.capa-tag'), sub: q('.capa-sub'), site: q('.capa-site') });
  },
  render(t) {
    const back = eio(seg(t, 5, 6.2));   // a rebobinada: o vortice e as bobinas giram para tras uma vez
    this.vortex.render(t, back);
    for (const o of this.things) {
      const e = o.t0 < 0 ? 1 : eob(seg(t, o.t0, o.t0 + 0.7), 1.6);
      const y = o.y + 5 * Math.sin(t * 0.8 + o.ph) + (1 - e) * 60;
      const r = o.rot + 1.2 * Math.sin(t * 0.6 + o.ph);
      o.el.setAttribute('transform', 'translate(' + o.x + ' ' + y.toFixed(1) + ') rotate(' + r.toFixed(2) + ') scale(' + (o.s * e).toFixed(3) + ')');
      o.el.style.opacity = o.t0 < 0 ? 1 : seg(t, o.t0, o.t0 + 0.15);
    }
    this.reels.forEach((el, i) => el.setAttribute('transform', 'rotate(' + (200 * t - 480 * back + i * 40).toFixed(1) + ')'));
    this.cd.setAttribute('transform', 'rotate(' + (200 * t - 480 * back).toFixed(1) + ')');
    // A barra de progresso anda para a frente e volta na rebobinada; aos 10 s esta no mesmo ponto de 0 s, para o loop nao pular.
    const p = 0.45 + 0.05 * t - 0.5 * back;
    this.prog.setAttribute('width', (116 * p).toFixed(1));
    const beat = 1 + 0.05 * Math.sin(t * Math.PI * 3);
    this.cones.forEach((el) => el.setAttribute('transform', 'scale(' + beat.toFixed(3) + ')'));
    TextFx.fadeFromRight(this.tag, t, 1.4);
    const s = eo(seg(t, 2.4, 2.9));
    this.sub.style.opacity = s;
    this.sub.style.transform = 'translateY(' + lerp(16, 0, s).toFixed(1) + 'px)';
    this.site.style.opacity = eo(seg(t, 3.1, 3.6));
  },
});
