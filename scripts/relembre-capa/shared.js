// O mundo da capa: o fundo escuro do site do Omni, com o vortice colorido e o nucleo preto no centro.
window.W = {
  // O vortice do site: disco de cores riscado por linhas em espiral, com nucleo preto e halo quente. Cores e linhas giram juntas, devagar.
  vortex(kit, cls, cx, cy, R) {
    let lines = '';
    const N = 24, STEPS = 64;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2; let d = '';
      for (let k = 0; k <= STEPS; k++) { const u = k / STEPS, r = 70 + (R - 70) * u, a = a0 + 1.3 * u; d += (k ? ' L' : 'M') + (r * Math.cos(a)).toFixed(2) + ' ' + (r * Math.sin(a)).toFixed(2); }
      lines += '<path d="' + d + '"/>';
    }
    const fade = 'radial-gradient(closest-side, #000 52%, transparent 100%)';
    return {
      markup: '<div class="' + cls + '" style="position:absolute;left:' + (cx - R) + 'px;top:' + (cy - R) + 'px;width:' + (2 * R) + 'px;height:' + (2 * R) + 'px">' +
        '<div class="' + cls + '-turn" style="position:absolute;inset:0">' +
        '<div style="position:absolute;inset:0;border-radius:50%;opacity:.9;background:conic-gradient(var(--main), var(--spruce), var(--sulphur), var(--peach), var(--accent), var(--violet), var(--main));-webkit-mask:' + fade + ';mask:' + fade + '"></div>' +
        '<svg viewBox="' + (-R) + ' ' + (-R) + ' ' + (2 * R) + ' ' + (2 * R) + '" style="position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:var(--ground);stroke-width:3;stroke-linecap:round;stroke-linejoin:round;opacity:.45">' + lines + '</svg></div>' +
        '<div style="position:absolute;left:50%;top:50%;width:320px;height:320px;margin:-160px 0 0 -160px;border-radius:50%;background:radial-gradient(closest-side, var(--ground) 44%, var(--halo) 48%, color-mix(in srgb, var(--halo) 35%, transparent) 60%, transparent 100%)"></div></div>',
      bind(root) { this.turn = root.querySelector('.' + cls + '-turn'); },
      render(t, back) { this.turn.style.transform = 'rotate(' + (10 * t - 140 * back).toFixed(2) + 'deg)'; },
    };
  },
};
