// Motor da Borracha: descobre o que apagar (máscara) e reconstrói o fundo.
// Só conta matemática, sem tela: recebe e devolve pixels RGBA.
(function (raiz) {
  // Alarga a máscara em r pixels para todos os lados.
  function dilatar(m, w, h, r) {
    if (r < 1) return m;
    const passo = (src, n, linhas, dn, dl) => {
      const out = new Uint8Array(src.length);
      for (let l = 0; l < linhas; l++) {
        let ultimo = -1e9;
        for (let i = 0; i < n; i++) { const p = l * dl + i * dn; if (src[p]) ultimo = i; if (i - ultimo <= r) out[p] = 1; }
        ultimo = 1e9;
        for (let i = n - 1; i >= 0; i--) { const p = l * dl + i * dn; if (src[p]) ultimo = i; if (ultimo - i <= r) out[p] = 1; }
      }
      return out;
    };
    return passo(passo(m, w, h, 1, w), h, w, w, 1);
  }

  // Dentro da área marcada, fica só com o que tem a cor da letra (mais o contorno).
  function mascaraLetras(px, area, w, h, { cor, tolerancia, contorno }) {
    const m = new Uint8Array(w * h), t2 = tolerancia * tolerancia * 3;
    for (let i = 0, j = 0; i < m.length; i++, j += 4) {
      if (!area[i]) continue;
      const a = px[j] - cor[0], b = px[j + 1] - cor[1], c = px[j + 2] - cor[2];
      if (a * a + b * b + c * c <= t2) m[i] = 1;
    }
    return dilatar(m, w, h, contorno);
  }

  // Espalha valores conhecidos (peso p) para dentro dos buracos, do borrão para o detalhe.
  function espalhar(c, p, w, h) {
    let W = w, H = h;
    const niveis = [{ c, p, W, H }];
    while (W > 1 || H > 1) {
      const w2 = (W + 1) >> 1, h2 = (H + 1) >> 1, c2 = new Float32Array(w2 * h2 * 3), p2 = new Float32Array(w2 * h2);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, k = p[i]; if (!k) continue;
        const j = (y >> 1) * w2 + (x >> 1);
        p2[j] += k; c2[j * 3] += c[i * 3] * k; c2[j * 3 + 1] += c[i * 3 + 1] * k; c2[j * 3 + 2] += c[i * 3 + 2] * k;
      }
      for (let j = 0; j < p2.length; j++) if (p2[j]) {
        c2[j * 3] /= p2[j]; c2[j * 3 + 1] /= p2[j]; c2[j * 3 + 2] /= p2[j]; if (p2[j] > 1) p2[j] = 1;
      }
      niveis.push({ c: c2, p: p2, W: w2, H: h2 }); c = c2; p = p2; W = w2; H = h2;
    }
    for (let n = niveis.length - 2; n >= 0; n--) {
      const a = niveis[n], b = niveis[n + 1];
      for (let y = 0; y < a.H; y++) {
        const fy = Math.max(0, y / 2 - 0.25), y0 = fy | 0, y1 = Math.min(b.H - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < a.W; x++) {
          const i = y * a.W + x, k = a.p[i]; if (k >= 1) continue;
          const fx = Math.max(0, x / 2 - 0.25), x0 = fx | 0, x1 = Math.min(b.W - 1, x0 + 1), tx = fx - x0;
          const A = (y0 * b.W + x0) * 3, B = (y0 * b.W + x1) * 3, C = (y1 * b.W + x0) * 3, D = (y1 * b.W + x1) * 3;
          for (let q = 0; q < 3; q++) {
            const v = (b.c[A + q] * (1 - tx) + b.c[B + q] * tx) * (1 - ty) + (b.c[C + q] * (1 - tx) + b.c[D + q] * tx) * ty;
            a.c[i * 3 + q] = a.c[i * 3 + q] * k + v * (1 - k);
          }
        }
      }
    }
  }

  // Preenchimento rápido: puxa as cores da borda para dentro.
  function preencherRapido(px, m, w, h) {
    const c = new Float32Array(w * h * 3), p = new Float32Array(w * h), buraco = [];
    for (let i = 0; i < p.length; i++) {
      if (m[i]) { buraco.push(i); continue; }
      p[i] = 1; c[i * 3] = px[i * 4]; c[i * 3 + 1] = px[i * 4 + 1]; c[i * 3 + 2] = px[i * 4 + 2];
    }
    if (buraco.length === p.length || !buraco.length) return;
    espalhar(c, p, w, h);
    // Algumas passadas de suavização tiram os degraus.
    for (let v = 0; v < 6; v++) for (const i of buraco) {
      const x = i % w, y = (i / w) | 0, e = x ? i - 1 : i, d = x < w - 1 ? i + 1 : i, s = y ? i - w : i, b = y < h - 1 ? i + w : i;
      for (let q = 0; q < 3; q++) c[i * 3 + q] = (c[e * 3 + q] + c[d * 3 + q] + c[s * 3 + q] + c[b * 3 + q]) / 4;
    }
    for (const i of buraco) { px[i * 4] = c[i * 3]; px[i * 4 + 1] = c[i * 3 + 1]; px[i * 4 + 2] = c[i * 3 + 2]; }
  }

  // Preenchimento caprichado (foto): PatchMatch. Procura no resto da imagem pedacinhos
  // parecidos com a borda e copia a textura deles, da escala pequena para a grande.
  const R = 3;
  async function preencherTextura(px, m, w, h, cancelado = () => false) {
    const base = new Uint8ClampedArray(px);
    preencherRapido(base, m, w, h);
    const f = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) for (let q = 0; q < 3; q++) f[i * 3 + q] = base[i * 4 + q];
    const niveis = [{ f, m, w, h }];
    for (;;) {
      const a = niveis[niveis.length - 1];
      if (Math.min(a.w, a.h) < 48) break;
      const W = a.w >> 1, H = a.h >> 1, g = new Float32Array(W * H * 3), n = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, s = 2 * y * a.w + 2 * x, viz = [s, s + 1, s + a.w, s + a.w + 1];
        for (const v of viz) { if (a.m[v]) n[i] = 1; for (let q = 0; q < 3; q++) g[i * 3 + q] += a.f[v * 3 + q] / 4; }
      }
      niveis.push({ f: g, m: n, w: W, h: H });
    }
    let sem = 12345; const sorte = () => { sem = (Math.imul(sem, 1664525) + 1013904223) | 0; return (sem >>> 0) / 4294967296; };
    let ant = null;
    for (let nv = niveis.length - 1; nv >= 0; nv--) {
      const { f: g, m: mm, w: W, h: H } = niveis[nv];
      const sujo = dilatar(mm, W, H, R), fontes = [], alvos = [], buraco = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (sujo[i]) alvos.push(i); else if (x >= R && y >= R && x < W - R && y < H - R) fontes.push(i);
        if (mm[i]) buraco.push(i);
      }
      if (!fontes.length || !buraco.length) continue; // sem de onde copiar neste tamanho
      const serve = new Uint8Array(W * H); for (const i of fontes) serve[i] = 1;
      const nn = new Int32Array(W * H).fill(-1), custo = new Float32Array(W * H);
      const dist = (a, b, max) => {
        const ax = a % W, ay = (a / W) | 0; let s = 0, n = 0;
        for (let dy = -R; dy <= R; dy++) {
          if (ay + dy < 0 || ay + dy >= H) continue;
          for (let dx = -R; dx <= R; dx++) {
            if (ax + dx < 0 || ax + dx >= W) continue;
            const o = dy * W + dx, p = (a + o) * 3, q = (b + o) * 3;
            const r = g[p] - g[q], v = g[p + 1] - g[q + 1], z = g[p + 2] - g[q + 2];
            s += r * r + v * v + z * z; n++;
          }
          if (s > max * 49) return Infinity;
        }
        return s / n;
      };
      for (const i of alvos) {
        let c = -1;
        if (ant) {
          const x = i % W, y = (i / W) | 0, k = Math.min(ant.h - 1, y >> 1) * ant.w + Math.min(ant.w - 1, x >> 1), v = ant.nn[k];
          if (v >= 0) { c = (((v / ant.w) | 0) * 2 + (y & 1)) * W + (v % ant.w) * 2 + (x & 1); if (!serve[c]) c = -1; }
        }
        nn[i] = c >= 0 ? c : fontes[(sorte() * fontes.length) | 0];
      }
      const grande = Math.max(W, H) > 700, voltas = grande ? 1 : nv === 0 ? 3 : 5, buscas = grande ? 1 : 2;
      for (let volta = 0; volta < voltas; volta++) {
        for (const i of alvos) custo[i] = dist(i, nn[i], Infinity);
        for (let b = 0; b < buscas; b++) {
          const s = b % 2 ? -1 : 1;
          for (let k = 0; k < alvos.length; k++) {
            const i = alvos[s > 0 ? k : alvos.length - 1 - k], x = i % W;
            const tenta = (c) => { if (c >= 0 && c < serve.length && serve[c] && c !== nn[i]) { const d = dist(i, c, custo[i]); if (d < custo[i]) { custo[i] = d; nn[i] = c; } } };
            if (x - s >= 0 && x - s < W && nn[i - s] >= 0) tenta(nn[i - s] + s);
            const cima = i - s * W; if (cima >= 0 && cima < nn.length && nn[cima] >= 0) tenta(nn[cima] + s * W);
            if (!grande) for (let raio = Math.max(W, H); raio >= 1; raio >>= 1) {
              const cx = nn[i] % W + Math.round((sorte() * 2 - 1) * raio), cy = ((nn[i] / W) | 0) + Math.round((sorte() * 2 - 1) * raio);
              if (cx >= R && cy >= R && cx < W - R && cy < H - R) tenta(cy * W + cx);
            }
          }
        }
        let soma = 0; for (const i of alvos) soma += custo[i];
        const nitidez = (volta === voltas - 1 ? 4 : 1) / (soma / alvos.length + 1);
        const novo = new Float32Array(buraco.length * 3);
        buraco.forEach((i, k) => {
          const x = i % W, y = (i / W) | 0; let r = 0, v = 0, z = 0, t = 0;
          for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
            const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
            const j = Y * W + X, o = (nn[j] - dy * W - dx) * 3, p = Math.exp(-custo[j] * nitidez) + 1e-9;
            r += g[o] * p; v += g[o + 1] * p; z += g[o + 2] * p; t += p;
          }
          novo[k * 3] = r / t; novo[k * 3 + 1] = v / t; novo[k * 3 + 2] = z / t;
        });
        buraco.forEach((i, k) => { g[i * 3] = novo[k * 3]; g[i * 3 + 1] = novo[k * 3 + 1]; g[i * 3 + 2] = novo[k * 3 + 2]; });
        await new Promise((ok) => setTimeout(ok)); // deixa a tela respirar
        if (cancelado()) return false;
      }
      ant = { nn, w: W, h: H };
      if (nv > 0) { // leva o resultado para a escala de cima
        const a = niveis[nv - 1];
        for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
          const i = y * a.w + x; if (!a.m[i]) continue;
          const j = Math.min(H - 1, y >> 1) * W + Math.min(W - 1, x >> 1);
          for (let q = 0; q < 3; q++) a.f[i * 3 + q] = g[j * 3 + q];
        }
      }
    }
    for (let i = 0; i < w * h; i++) if (m[i]) for (let q = 0; q < 3; q++) px[i * 4 + q] = f[i * 3 + q];
    return true;
  }

  raiz.Limpar = { dilatar, espalhar, mascaraLetras, preencherRapido, preencherTextura };
})(globalThis);
