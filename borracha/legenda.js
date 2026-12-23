// Acha as frases da legenda (onde, quando e o molde das letras) e as redesenha limpas.
// Ideia: letras de uma mesma frase entram e saem JUNTAS e não mudam nem um ponto enquanto estão na tela.
// Estampa, brilho e objetos não fazem isso. Só contas com pixels; quem lê o vídeo é a página.
(function (raiz) {
  const { dilatar } = raiz.Limpar;
  const CORES = { branco: (r, g, b) => Math.min(r, g, b) >= 165 && Math.max(r, g, b) - Math.min(r, g, b) <= 45, amarelo: (r, g, b) => Math.min(r, g) >= 180 && b <= 140 };

  // Pedaços ligados da imagem: caixa e quantidade de pontos.
  function pedacos(m, w, h) {
    const id = new Int32Array(w * h), fila = new Int32Array(w * h), r = [];
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || id[s]) continue;
      let a = 0, b = 1, x0 = w, y0 = h, x1 = 0, y1 = 0; fila[0] = s; id[s] = r.length + 1;
      while (a < b) {
        const i = fila[a++], x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x && m[i - 1] && !id[i - 1]) { id[i - 1] = id[s]; fila[b++] = i - 1; }
        if (x < w - 1 && m[i + 1] && !id[i + 1]) { id[i + 1] = id[s]; fila[b++] = i + 1; }
        if (y && m[i - w] && !id[i - w]) { id[i - w] = id[s]; fila[b++] = i - w; }
        if (y < h - 1 && m[i + w] && !id[i + w]) { id[i + w] = id[s]; fila[b++] = i + w; }
      }
      r.push({ x0, y0, x1, y1, n: b });
    }
    return { lista: r, id };
  }

  // Acompanha cada pedaço claro ao longo do vídeo (imagem reduzida, uma amostra a cada PASSO segundos).
  class Rastreio {
    constructor(w, h, cor = 'branco', reforco = false) { Object.assign(this, { w, h, reforco, ehCor: CORES[cor], vivas: [], prontas: [], tempos: [] }); }
    adiciona(t, px) {
      const { w, h } = this, k = this.tempos.length; let m = new Uint8Array(w * h); this.tempos.push(t);
      for (let i = 0, j = 0; i < m.length; i++, j += 4) if (this.ehCor(px[j], px[j + 1], px[j + 2])) m[i] = 1;
      // Reforço: só o que ficou claro em 3 amostras seguidas. Descola da letra a estampa que passa por trás,
      // mas também inventa letras; por isso só vale junto com o rastreio normal (ver escolhe).
      if (this.reforco) { const [a1, a2] = this.ultimos || [m, m], cru = m; this.ultimos = [cru, a1]; m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = cru[i] & a1[i] & a2[i]; }
      const novos = pedacos(m, w, h).lista.filter((c) => c.n >= 8 && c.y1 - c.y0 >= 3 && c.y1 - c.y0 < h * 0.09 && c.x1 - c.x0 < w * 0.5);
      const grade = new Map(); for (const c of novos) { const g = ((c.x0 + c.x1) >> 4) + ((c.y0 + c.y1) >> 4) * 1000; (grade.get(g) || grade.set(g, []).get(g)).push(c); }
      const seguem = [];
      for (const v of this.vivas) {
        const gx = (v.x0 + v.x1) >> 4, gy = (v.y0 + v.y1) >> 4; let achou = null;
        for (let b = -1; b <= 1 && !achou; b++) for (let a = -1; a <= 1 && !achou; a++) achou = (grade.get(gx + a + (gy + b) * 1000) || []).find((c) => !c.usado && Math.abs(c.x0 - v.x0) <= 1 && Math.abs(c.x1 - v.x1) <= 1 && Math.abs(c.y0 - v.y0) <= 1 && Math.abs(c.y1 - v.y1) <= 1 && Math.abs(c.n - v.n) <= Math.max(5, v.n * 0.16));
        if (achou) { achou.usado = true; v.fim = k; v.vistos++; seguem.push(v); }
        else if (k - v.fim <= 3) seguem.push(v); else this.fecha(v);
      }
      for (const c of novos) if (!c.usado) seguem.push({ ...c, ini: k, fim: k, vistos: 1 });
      this.vivas = seguem;
    }
    fecha(v) { if (v.fim - v.ini >= (this.reforco ? 1 : 2) && v.vistos >= 0.6 * (v.fim - v.ini + 1)) this.prontas.push(v); }
    // Devolve as frases: [{ t0, t1, x0, y0, x1, y1, alt }], na escala reduzida.
    termina() {
      this.vivas.forEach((v) => this.fecha(v)); this.vivas = [];
      const { w, h, tempos } = this, P = this.prontas, usado = new Set(), frases = [];
      const altura = (c) => c.y1 - c.y0 + 1, dura = (c) => c.fim - c.ini;
      P.sort((a, b) => altura(b) - altura(a));
      for (const s of P) {
        if (usado.has(s) || altura(s) < h * 0.009 || altura(s) > h * 0.07) continue;
        // Mesma linha, mesma entrada e mesma saída.
        const A = altura(s), linha = P.filter((c) => !usado.has(c) && Math.abs(c.ini - s.ini) <= 2 && Math.abs(c.fim - s.fim) <= 2 && c.y1 <= s.y1 + A * 0.45 && c.y0 >= s.y0 - A * 0.45 && altura(c) >= A * 0.12).sort((a, b) => a.x0 - b.x0);
        const i0 = linha.indexOf(s); let a = i0, b = i0;
        while (a > 0 && linha[a].x0 - linha[a - 1].x1 < A * 2) a--;
        while (b < linha.length - 1 && linha[b + 1].x0 - linha[b].x1 < A * 2) b++;
        const g = linha.slice(a, b + 1), letras = g.filter((c) => altura(c) >= A * 0.5);
        if (letras.length < 3) continue;
        const x0 = Math.min(...g.map((c) => c.x0)), x1 = Math.max(...g.map((c) => c.x1)), larg = x1 - x0;
        if (larg < A * 1.6) continue;
        // Letra é traço: ocupa só parte da própria caixa. Grade de luz, janela etc. são blocos cheios.
        const cheio = letras.map((c) => c.n / ((c.x1 - c.x0 + 1) * altura(c))).sort((p, q) => p - q), media = cheio[cheio.length >> 1];
        // Linha de texto apoia quase todas as letras na mesma base.
        const bases = letras.map((c) => c.y1).sort((p, q) => p - q), base = bases[bases.length >> 1], naBase = letras.filter((c) => Math.abs(c.y1 - base) <= Math.max(1, A * 0.09)).length / letras.length;
        const larguras = letras.map((c) => (c.x1 - c.x0 + 1) / A).sort((p, q) => p - q);
        if (media > 0.86 || naBase < 0.55 || larguras[larguras.length >> 1] > 1.6) continue;
        g.forEach((c) => usado.add(c));
        frases.push({ i0: Math.max(0, Math.min(...letras.map((c) => c.ini)) - (this.reforco ? 2 : 0)), i1: Math.max(...letras.map((c) => c.fim)), x0, x1, y0: Math.min(...g.map((c) => c.y0)), y1: Math.max(...g.map((c) => c.y1)), alt: A, letras: letras.length });
      }
      // Pingo, acento e letra solta: entram na caixa pela folga. Linhas da mesma frase continuam separadas.
      return frases.map((f) => ({ ...f, t0: tempos[f.i0], t1: tempos[f.i1] })).sort((a, b) => a.t0 - b.t0);
    }
  }

  // Junta os dois rastreios: o reforço só entra na mesma linha e altura de uma legenda já confirmada, onde ela falta.
  function escolhe(certas, reforcos) {
    const toca = (f, g) => f.x0 < g.x1 && g.x0 < f.x1 && f.y0 < g.y1 && g.y0 < f.y1 && Math.min(f.t1, g.t1) - Math.max(f.t0, g.t0) > 0.15, r = [];
    for (const f of [...certas].sort((a, b) => b.letras - a.letras)) if (!r.some((g) => toca(f, g))) r.push(f);
    // Palavrinha de 3 ou 4 letras pode ser estampa: só vale na mesma linha e altura de uma frase maior (se houver alguma).
    const fortes = r.filter((f) => f.letras >= 5);
    if (fortes.length) for (let i = r.length - 1; i >= 0; i--) if (r[i].letras < 5 && !fortes.some((g) => Math.abs(g.alt - r[i].alt) <= g.alt * 0.35 && Math.abs((g.y0 + g.y1) - (r[i].y0 + r[i].y1)) <= g.alt * 0.8)) r.splice(i, 1);
    const base = [...r]; // sem nenhuma certa, só uma frase bem comprida convence
    for (const f of [...reforcos].sort((a, b) => b.letras - a.letras)) if (!r.some((g) => toca(f, g)) && (base.length ? base.some((g) => Math.abs(g.alt - f.alt) <= g.alt * 0.2 && Math.abs((g.y0 + g.y1) - (f.y0 + f.y1)) <= g.alt * 0.5) : f.letras >= 8)) r.push(f);
    return r;
  }

  // Molde da frase em tamanho cheio. amostras: recortes RGBA (w x h) de momentos em que ela está na tela.
  // alt: altura da letra. Devolve { a (0..1), cor, peca } onde `a` é o desenho das letras.
  function molde(amostras, w, h, alt, folga, dentro) {
    const n = amostras.length, a = new Float32Array(w * h), L = new Float32Array(w * h), vs = new Float32Array(n), claro = (p, j) => Math.min(p[j], p[j + 1]);
    const medio = new Float32Array(w * h);
    for (let i = 0; i < a.length; i++) {
      for (let k = 0; k < n; k++) vs[k] = claro(amostras[k], i * 4);
      const s = Array.from(vs).sort((x, y) => x - y); L[i] = s[Math.floor(n * 0.3)]; for (let k = 0; k < n; k++) vs[k] = 0.3 * amostras[k][i * 4] + 0.59 * amostras[k][i * 4 + 1] + 0.11 * amostras[k][i * 4 + 2]; medio[i] = Array.from(vs).sort((x, y) => x - y)[n >> 1];
    }
    // Pontos que ficam claros o tempo todo = letra (e o que da estampa não se mexeu).
    const nucleo = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) nucleo[i] = L[i] >= 160 ? 1 : 0;
    const { lista, id } = pedacos(nucleo, w, h), ok = new Uint8Array(lista.length + 1);
    const bons = [], miudos = [], K = alt * 0.1, meio = (v) => v.sort((p, q) => p - q)[v.length >> 1];
    lista.forEach((c, k) => {
      c.k = k + 1; const ac = c.y1 - c.y0 + 1; if (c.n < Math.max(4, alt * alt * 0.004) || c.x0 <= 1 || c.x1 >= w - 2 || c.y1 >= h - 1 || c.y0 <= 0) return;
      // Letra não muda de tamanho: compara o molde com o pedaço em cada amostra.
      let soma = 0; const X0 = Math.max(0, c.x0 - 2), X1 = Math.min(w - 1, c.x1 + 2), Y0 = Math.max(0, c.y0 - 2), Y1 = Math.min(h - 1, c.y1 + 2);
      for (const p of amostras) for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) if (claro(p, (y * w + x) * 4) >= 160) soma++;
      c.firme = c.n / (soma / n);
      if (ac >= alt * 0.35 && ac <= alt * 1.45) bons.push(c); else if (ac < alt * 0.35) miudos.push(c);
    });
    // Letra se apoia na linha de base e chega à altura das minúsculas ou das maiúsculas (ou desce, como g e p).
    const centro = bons.filter((c) => c.x0 >= dentro[0] - 2 && c.x1 <= dentro[1] + 2 && c.firme >= 0.6);
    if (centro.length) {
      const base = meio(centro.map((c) => c.y1)), naBase = centro.filter((c) => Math.abs(c.y1 - base) <= K), tops = naBase.map((c) => c.y0);
      const temTopo = (y) => tops.filter((v) => Math.abs(v - y) <= K).length >= 1;
      const alinhada = (c) => (Math.abs(c.y1 - base) <= K && c.y0 < base - alt * 0.3 && c.y0 >= Math.min(...tops) - alt * 0.35) || (c.y1 > base && c.y1 <= base + alt * 0.42 && temTopo(c.y0));
      // Dentro da frase achada: pedaço alto e firme que cabe na linha também é letra. "?" e "!" têm o ponto separado embaixo.
      const cabe = (c) => c.y0 >= Math.min(...tops) - alt * 0.35 && c.y1 <= base + K, comPonto = (c) => cabe(c) && miudos.some((p) => p.y0 > c.y1 && p.y0 - c.y1 < alt * 0.35 && Math.abs(p.y1 - base) <= K && p.x0 >= c.x0 - 2 && p.x1 <= c.x1 + 2 && ((ok[p.k] = 1), true));
      const aceitas = naBase.length ? centro.filter((c) => alinhada(c) || comPonto(c) || (c.firme >= 0.8 && cabe(c) && c.y1 - c.y0 >= alt * 0.6)) : centro; aceitas.forEach((c) => { ok[c.k] = 1; });
      let mais = true;
      while (mais) { // as que o rastreio perdeu: alinhadas e coladas em alguma já aceita
        mais = false;
        for (const c of bons) if (!ok[c.k] && (alinhada(c) || comPonto(c)) && (c.firme >= 0.5 || temTopo(c.y0)) && aceitas.some((l) => c.x0 - l.x1 <= alt * 0.75 && l.x0 - c.x1 <= alt * 0.75)) { ok[c.k] = 1; aceitas.push(c); mais = true; }
      }
      // Pingos, acentos (em cima de uma letra) e pontuação (na linha de base, logo depois de uma letra).
      const xis = meio(naBase.length ? naBase.map((c) => c.y0) : [base - alt]);
      for (let volta = 0; volta < 2; volta++) for (const c of miudos) {
        if (ok[c.k] || c.firme < 0.5) continue; const cx = (c.x0 + c.x1) / 2, larg = c.x1 - c.x0 + 1;
        const emCima = c.y1 <= xis + K && c.y0 >= xis - alt * 0.65 && aceitas.some((l) => cx >= l.x0 - 2 && cx <= l.x1 + 2 && l.y0 > c.y1 && l.y0 - c.y1 < alt * 0.35);
        const ponto = larg <= alt * 0.3 && c.y1 >= base - K && c.y1 <= base + alt * 0.25 && aceitas.some((l) => c.x0 > l.x1 && c.x0 - l.x1 <= alt * 0.3);
        const doisPontos = larg <= alt * 0.3 && lista.some((q) => q !== c && ok[q.k] && q.y1 - q.y0 < alt * 0.35 && Math.abs(q.x0 - c.x0) <= 2 && Math.abs(q.x1 - c.x1) <= 2);
        const traco = larg > alt * 0.2 && larg < alt * 0.7 && c.y0 > xis && c.y1 < base - alt * 0.15 && aceitas.some((l) => c.x0 > l.x1 && c.x0 - l.x1 <= alt * 0.3) && aceitas.some((l) => l.x0 > c.x1 && l.x0 - c.x1 <= alt * 0.3);
        if (emCima || ponto || doisPontos || traco) ok[c.k] = 1;
      }
    }
    const letra = new Uint8Array(a.length); let nl = 0; const cs = [[], [], []];
    for (let i = 0; i < a.length; i++) if (ok[id[i]]) { letra[i] = 1; nl++; if (nl % 3 === 0 && L[i] > 200) for (let c = 0; c < 3; c++) cs[c].push(amostras[n >> 1][i * 4 + c]); }
    const cor = cs.map((v) => (v.length ? v.sort((x, y) => x - y)[Math.floor(v.length * 0.7)] : 255));
    // Beirada suave: 1 ou 2 pontos em volta, pela claridade.
    const perto = dilatar(letra, w, h, 2), max = Math.min(cor[0], cor[1]);
    for (let i = 0; i < a.length; i++) if (perto[i]) a[i] = Math.max(0, Math.min(1, (L[i] - 70) / (max - 14 - 70)));
    let esq = w, dir = 0; for (let i = 0; i < letra.length; i++) if (letra[i]) { const x = i % w; if (x < esq) esq = x; if (x > dir) dir = x; }
    return { a, letra, cor, nl, medio, L, esq, dir };
  }

  // Distância (aproximada) até a letra, para medir e desenhar contorno e sombra.
  function distancia(m, w, h) {
    const d = new Float32Array(m.length).fill(1e6), D = Math.SQRT2; for (let i = 0; i < m.length; i++) if (m[i]) d[i] = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x) d[i] = Math.min(d[i], d[i - 1] + 1); if (y) { d[i] = Math.min(d[i], d[i - w] + 1); if (x) d[i] = Math.min(d[i], d[i - w - 1] + D); if (x < w - 1) d[i] = Math.min(d[i], d[i - w + 1] + D); } }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (y < h - 1) { d[i] = Math.min(d[i], d[i + w] + 1); if (x < w - 1) d[i] = Math.min(d[i], d[i + w + 1] + D); if (x) d[i] = Math.min(d[i], d[i + w - 1] + D); } }
    return d;
  }
  // Quanto o contorno escurece o fundo a cada distância da letra. Só dá para medir onde o fundo é claro.
  function medeSombra(m, w, h, alt) {
    const d = distancia(m.letra, w, h), R = Math.max(6, Math.round(alt * 0.45)), v = Array.from({ length: R + 1 }, () => []), longe = [];
    for (let i = 0; i < d.length; i++) if (d[i] > R * 0.8 && d[i] < R * 1.5) longe.push(i);
    for (let i = 0; i < d.length; i++) {
      const k = Math.round(d[i]); if (k < 1 || k > R) continue;
      const x = i % w, y = (i / w) | 0; let ref = 0, c = 0; // claridade logo adiante, na mesma direção vertical
      for (const s of [-1, 1]) { const Y = y + s * Math.round(R * 1.1); if (Y >= 0 && Y < h && d[Y * w + x] > R * 0.75) { ref += m.medio[Y * w + x]; c++; } }
      if (!c || ref / c < 60) continue; v[k].push(m.medio[i] / (ref / c));
    }
    return { R, s: v.map((l) => (l.length < 12 ? null : 1 - Math.max(0, Math.min(1, l.sort((p, q) => p - q)[l.length >> 1])))) };
  }
  function juntaSombras(lista, alt) { // média entre frases do mesmo estilo; null = não deu para medir
    const R = Math.max(...lista.map((x) => x.R)), s = [0]; let algum = 0;
    for (let k = 1; k <= R; k++) { const q = lista.map((x) => x.s[k]).filter((x) => x != null).sort((a, b) => a - b); if (q.length) algum++; s[k] = q.length ? q[q.length >> 1] : null; }
    if (algum < 4) { const e = Math.max(2, alt * 0.09); for (let k = 0; k <= R; k++) s[k] = k <= e ? 0.9 : Math.max(0, 0.9 - (k - e) / (alt * 0.12)); return s; }
    for (let k = 1; k <= R; k++) if (s[k] == null) s[k] = s[k - 1] || 0;
    s[0] = s[1]; for (let k = 1; k <= R; k++) s[k] = Math.min(s[k], s[k - 1]); // só diminui
    const fim = s[R]; return s.map((x) => Math.max(0, (x - fim) / (1 - fim + 1e-6))).map((x) => (x < 0.12 ? 0 : x));
  }
  // Desenho final (RGBA) da frase: contorno/sombra preto atrás e letra na frente. Nada do fundo original.
  function desenha(m, w, h, sombra, alt) {
    // Sombra comprida demais vira mancha: some aos poucos entre 12% e 32% da altura da letra.
    sombra = sombra.map((s, k) => s * Math.max(0, Math.min(1, (0.32 * alt - k) / (0.2 * alt))));
    const d = distancia(m.letra, w, h), o = new Uint8ClampedArray(w * h * 4), R = sombra.length - 1;
    for (let i = 0; i < d.length; i++) {
      const k = Math.min(R, d[i]), k0 = k | 0, k1 = Math.min(R, k0 + 1), s = d[i] > R ? 0 : sombra[k0] + (sombra[k1] - sombra[k0]) * (k - k0), a = m.a[i], al = a + s * (1 - a);
      if (al <= 0) continue; for (let c = 0; c < 3; c++) o[i * 4 + c] = m.cor[c] * a / al; o[i * 4 + 3] = al * 255;
    }
    return o;
  }
  const alcance = (s) => { let k = s.length - 1; while (k > 0 && s[k] < 0.05) k--; return k; };
  // Quão presente está a frase num quadro (0 a 1): letra clara e, em volta, mais escuro.
  function presenca(m, w, h, px) {
    if (!m.anel) { const p = dilatar(m.letra, w, h, 4), q = dilatar(m.letra, w, h, 1); m.anel = []; m.dentro = []; for (let i = 0; i < p.length; i++) { if (m.letra[i] && i % 2) m.dentro.push(i); else if (p[i] && !q[i] && i % 2) m.anel.push(i); } }
    const med = (l, f) => l.reduce((s, i) => s + f(i), 0) / Math.max(1, l.length), A = (i) => Math.min(px[i * 4], px[i * 4 + 1]), B = (i) => m.L[i];
    return Math.max(0, Math.min(1.2, (med(m.dentro, A) - med(m.anel, A)) / (med(m.dentro, B) - med(m.anel, B) + 1e-6)));
  }
  raiz.Legenda = { Rastreio, escolhe, molde, medeSombra, juntaSombras, desenha, alcance, presenca, PASSO: 0.1 };
})(globalThis);
