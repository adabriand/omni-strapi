// Kit mínimo do Motion, só com o que a cena da capa usa. Não é cópia do artefato.
// O script renderiza só o último quadro. Nele, todas as entradas da cena já terminaram
// (seg(...) vale 1), então as curvas de easing daqui não precisam ser iguais às do Motion.
// Se a cena passar a usar outra função do kit, a página mostra o erro e o script para.
(function () {
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const seg = (t, a, b) => clamp01((t - a) / (b - a));
  const eo = (x) => 1 - Math.pow(1 - x, 3);
  const eio = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const eob = (x, s = 1.70158) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
  const lerp = (a, b, u) => a + (b - a) * u;
  const TextFx = {
    fadeFromRight(el, t, start) {
      const u = eo(seg(t, start, start + 0.6));
      el.style.opacity = u;
      el.style.transform = 'translateX(' + lerp(40, 0, u).toFixed(1) + 'px)';
    },
  };
  const scenes = {};
  window.kit = {
    seg, eo, eio, eob, lerp, TextFx,
    stage: document.getElementById('stage'),
    h(html) {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      return tpl.content;
    },
    assets: { url: (name) => (window.CAPA_ASSETS || {})[name] || name },
    scene(name, def) { scenes[name] = def; },
    run(name, t) {
      const scene = scenes[name];
      scene.init(window.kit);
      scene.render(t);
    },
  };
})();
