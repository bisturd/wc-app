// Motor de vídeo da Borracha. Em vez de borrar, usa o tempo a favor:
// 1) legenda é o que tem a cor da letra E fica parado na tela enquanto o resto se mexe;
// 2) o fundo escondido atrás da letra costuma aparecer em outro quadro: acha o movimento e copia de lá.
// Trabalha num recorte (w x h) em volta da marca. Os quadros-chave são amostras a cada PASSO segundos.
(function (raiz) {
  const { dilatar, espalhar, preencherTextura, preencherRapido } = raiz.Limpar;
  const PASSO = 0.12, ALCANCE = 2.4, Q = 4; // Q: escala reduzida usada para achar o movimento
  const MEIO = 9, GRADE = 8; // janela e espaçamento dos blocos, na escala reduzida

  class Tempo {
    // area: onde pode haver legenda (1/0). cfg: { modo, cor, tolerancia, contorno }
    constructor(w, h, area, cfg) {
      Object.assign(this, { w, h, area, cfg, chaves: [], antes: null, conta: 0 });
      this.qw = Math.floor(w / Q); this.qh = Math.floor(h / Q);
      this.gx = Math.max(2, Math.ceil(this.qw / GRADE) + 1); this.gy = Math.max(2, Math.ceil(this.qh / GRADE) + 1);
      this.traco = Math.max(6, Math.round(0.02 * cfg.largura));
    }

    // ---------- Reconhecer a legenda ----------
    parecidos(px) {
      const { cfg } = this, m = new Uint8Array(this.w * this.h), t2 = cfg.tolerancia ** 2 * 3, [r, g, b] = cfg.cor;
      for (let i = 0, j = 0; i < m.length; i++, j += 4) {
        const x = px[j] - r, y = px[j + 1] - g, z = px[j + 2] - b; if (x * x + y * y + z * z <= t2) m[i] = 1;
      }
      return m;
    }
    // Movimento entre dois instantes vizinhos, ignorando o que tem a cor da letra e não saiu do lugar.
    passoEntre(a, b, raio) {
      if (this.cfg.mascaraEm) return this.movimento(a.q, a.qm, b.q, b.qm, null, raio);
      const m = new Uint8Array(a.cand.length); for (let i = 0; i < m.length; i++) m[i] = a.cand[i] & b.cand[i];
      const qm = this.reduzMascara(dilatar(m, this.w, this.h, this.cfg.contorno));
      return this.movimento(a.q, qm, b.q, qm, null, raio);
    }
    passo(de, para, dir) { // guardado na chave mais nova, para reaproveitar
      const quem = dir === 'tras' ? de : para; quem.passos ||= {}; return quem.passos[dir] ||= this.passoEntre(de, para, 4);
    }
    le(D, x, y, o) { // movimento num ponto qualquer, a partir da grade
      const { gx, gy } = this, P = GRADE * Q, fx = Math.max(0, Math.min(gx - 1.001, x / P)), fy = Math.max(0, Math.min(gy - 1.001, y / P));
      const u = fx | 0, v = fy | 0, tx = fx - u, ty = fy - v, g = (v * gx + u) * 3, d = gx * 3;
      for (let c = 0; c < 2; c++) o[c] = (D[g + c] * (1 - tx) + D[g + 3 + c] * tx) * (1 - ty) + (D[g + d + c] * (1 - tx) + D[g + d + 3 + c] * tx) * ty;
      return o;
    }
    encadeia(A, B) { // A: daqui até o vizinho; B: do vizinho até o próximo
      const { gx, gy } = this, P = GRADE * Q, R = new Float32Array(A.length), o = [0, 0];
      for (let v = 0; v < gy; v++) for (let u = 0; u < gx; u++) {
        const g = (v * gx + u) * 3; this.le(B, u * P + A[g], v * P + A[g + 1], o); R[g + 2] = 5; R[g] = A[g] + o[0]; R[g + 1] = A[g + 1] + o[1];
      }
      return R;
    }
    // Decisão final: a legenda não sai do lugar, então cada ponto é votado pelos quadros-chave
    // em que ficou parado ali. Estampa passa; letra em cima de estampa é reconhecida quando a estampa sai.
    letras(e) {
      if (this.cfg.modo === 'area') return this.area;
      const { w, h, area } = this, n = w * h, sim = new Uint8Array(n), total = new Uint8Array(n), cand = new Uint8Array(n);
      for (let i = 0; i < n; i++) cand[i] = e.cand[i] & area[i];
      for (const k of this.chaves) k.palpite ||= this.reconhece(k);
      for (const lado of [this.chaves.filter((k) => k.t <= e.t + 1e-4).reverse(), this.chaves.filter((k) => k.t > e.t + 1e-4)]) {
        const vivo = cand.slice();
        for (const k of lado.slice(0, 14)) for (let i = 0; i < n; i++) if (vivo[i]) { if (k.cand[i]) { total[i]++; sim[i] += k.palpite[i]; } else vivo[i] = 0; }
      }
      // `certeza` é mais exigente: serve para recolocar a legenda sem levar pedaços da estampa junto.
      const certeza = new Uint8Array(n); for (let i = 0; i < n; i++) if (total[i] && sim[i] / total[i] >= 0.5) certeza[i] = 1;
      this.semPontinhos(certeza, 30); const vc = dilatar(certeza, w, h, 2); for (let i = 0; i < n; i++) if (vc[i] && cand[i] && total[i] >= 3) certeza[i] = 1;
      this.certeza = certeza;
      const sai = new Uint8Array(n); for (let i = 0; i < n; i++) if (total[i] && sim[i] / total[i] >= 0.35) sai[i] = 1;
      this.semPontinhos(sai, 14);
      const viz = dilatar(sai, w, h, 2); for (let i = 0; i < n; i++) if (viz[i] && cand[i] && total[i] >= 3) sai[i] = 1;
      return sai;
    }
    // Primeiro palpite de um quadro-chave. Fica com o que tem a cor da letra, está parado na tela e NÃO acompanha o fundo.
    reconhece(e) {
      const { w, h, area } = this, n = w * h, dura = new Uint8Array(n), vistos = new Uint8Array(n), segue = new Uint8Array(n);
      const chaves = this.chaves.filter((k) => k !== e), antes = chaves.filter((k) => k.t < e.t - 1e-4).reverse().slice(0, 12), depois = chaves.filter((k) => k.t >= e.t - 1e-4).slice(0, 12);
      const cand = new Uint8Array(n), pts = []; for (let i = 0; i < n; i++) if (e.cand[i] && area[i]) { cand[i] = 1; pts.push(i); }
      const o = [0, 0], visFora = new Uint8Array(n), segFora = new Uint8Array(n);
      // Onde outra letra pode estar tapando o fundo, a comparação não vale (conta à parte).
      const tapa = this.tapado(cand, antes, depois);
      for (const [lado, dir] of [[antes, 'tras'], [depois, 'frente']]) {
        let vivo = cand, D = null, ant = e;
        lado.forEach((k, ordem) => {
          const v = new Uint8Array(n); for (const i of pts) if (vivo[i] && k.cand[i]) { v[i] = 1; dura[i]++; } vivo = v;
          const p = this.passo(ant, k, dir);
          D = D ? this.encadeia(D, p) : p; ant = k;
          if (ordem % 2 === 0) return;
          for (const i of pts) {
            const x = i % w, y = (i / w) | 0; this.le(D, x, y, o); if (Math.abs(o[0]) + Math.abs(o[1]) < 5) continue;
            const X = Math.round(x + o[0]), Y = Math.round(y + o[1]); if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue;
            const j = Y * w + X, c = k.cand[j] || k.cand[j - 1] || k.cand[j + 1] || k.cand[j - w] || k.cand[j + w] ? 1 : 0;
            vistos[i]++; segue[i] += c; if (!tapa[j]) { visFora[i]++; segFora[i] += c; }
          }
        });
      }
      const max = antes.length + depois.length, curto = Math.min(3, max), longo = Math.min(8, max);
      const sai = new Uint8Array(n), forte = new Uint8Array(n); let parados = 0;
      for (const i of pts) {
        if (dura[i] < curto) continue;
        if (vistos[i] < 3) { sai[i] = 1; parados++; } // cena parada: não dá para comparar, vale a cor
        else if (visFora[i] >= 3 ? segFora[i] / visFora[i] < 0.6 : segue[i] / vistos[i] < 0.6) sai[i] = 1;
      }
      // Tira pontinhos soltos e completa o traço onde a letra passa por cima de estampa da mesma cor.
      this.semPontinhos(sai, 14);
      const viz = dilatar(sai, w, h, Math.round(this.traco * 0.45)); for (const i of pts) if (viz[i] && dura[i] >= longo) forte[i] = 1;
      const viz2 = dilatar(sai, w, h, 2); for (const i of pts) if (forte[i] || (viz2[i] && dura[i] >= curto)) sai[i] = 1;
      // Traço de letra é fino: numa cena parada, tira manchas grossas (um pedaço grande de tecido claro).
      if (parados > pts.length / 2) {
        const inv = new Uint8Array(n); for (let i = 0; i < n; i++) inv[i] = sai[i] ? 0 : 1;
        const perto = dilatar(inv, w, h, this.traco), nucleo = new Uint8Array(n); let tem = false;
        for (let i = 0; i < n; i++) if (!perto[i]) { nucleo[i] = 1; tem = true; }
        if (tem) { const g = dilatar(nucleo, w, h, this.traco + 2); for (let i = 0; i < n; i++) if (g[i]) sai[i] = 0; }
      }
      return sai;
    }
    tapado(cand, antes, depois) { // pontos parados por bastante tempo: provável letra (com o contorno)
      const n = cand.length, c = new Uint8Array(n);
      for (const lado of [antes, depois]) { const v = cand.slice(); for (const k of lado) for (let i = 0; i < n; i++) if (v[i]) { if (k.cand[i]) c[i]++; else v[i] = 0; } }
      const lim = Math.min(8, antes.length + depois.length), m = new Uint8Array(n); for (let i = 0; i < n; i++) if (c[i] >= lim) m[i] = 1;
      return dilatar(m, this.w, this.h, this.cfg.contorno);
    }
    semPontinhos(m, min) {
      const { w } = this, n = m.length, visto = new Uint8Array(n), fila = [];
      for (let s = 0; s < n; s++) {
        if (!m[s] || visto[s]) continue;
        fila.length = 0; fila.push(s); visto[s] = 1;
        for (let a = 0; a < fila.length; a++) {
          const i = fila[a], x = i % w;
          for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && m[j] && !visto[j]) { visto[j] = 1; fila.push(j); }
        }
        if (fila.length < min) for (const i of fila) m[i] = 0;
      }
    }
    // Mede até onde vão o contorno e a sombra: anda para fora da letra até a cor virar fundo.
    medeContorno(letras, px) {
      const { w, h } = this, L = Math.round(this.traco * 1.6), medias = []; let dentro = letras;
      for (let d = 1; d <= L; d++) {
        const fora = dilatar(dentro, w, h, 1), hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0;
        for (let i = 0; i < fora.length; i++) if (fora[i] && !dentro[i]) { for (let c = 0; c < 3; c++) hist[c][px[i * 4 + c]]++; n++; }
        medias.push(hist.map((q) => { let s = 0, v = 0; while (v < 255 && (s += q[v]) < n / 2) v++; return v; })); dentro = fora; // mediana
      }
      const longe = [0, 1, 2].map((c) => medias.slice(-4).reduce((s, m) => s + m[c], 0) / 4);
      const desvio = medias.map((m) => Math.abs(m[0] - longe[0]) + Math.abs(m[1] - longe[1]) + Math.abs(m[2] - longe[2])), corte = Math.max(14, Math.max(...desvio) * 0.15);
      for (let d = 1; d < L; d++) if (desvio[d - 1] < corte && desvio[d] < corte) return d + 1;
      return Math.round(L / 2);
    }
    buraco(letras, px, mede) {
      if (this.cfg.modo === 'area') return this.area;
      this.medidas ||= [];
      if (mede && this.conta++ % 3 === 0 && letras.some(Boolean)) { this.medidas.push(this.medeContorno(letras, px)); if (this.medidas.length > 9) this.medidas.shift(); }
      const o = [...this.medidas].sort((a, b) => a - b), auto = o.length ? o[o.length >> 1] : 3;
      this.contorno = Math.max(2, auto + (this.cfg.extra || 0));
      return dilatar(letras, this.w, this.h, this.contorno);
    }

    // ---------- Quadros-chave ----------
    // cfg.mascaraEm(t): o que apagar em cada instante já vem pronto (frases achadas em legenda.js).
    novaChave(t, px) {
      if (this.cfg.mascaraEm) {
        const m = this.cfg.mascaraEm(t), k = { t, px, cand: m, m, q: this.reduz(px), qm: this.reduzMascara(m), mov: null, cena: 0 }, u = this.chaves[this.chaves.length - 1];
        if (u) k.cena = u.cena + (this.diferenca(u, k) > 24 ? 1 : 0); // corte de cena: não mistura quadros dos dois lados
        this.chaves.push(k); return;
      }
      this.chaves.push({ t, px, cand: this.cfg.modo === 'area' ? this.area : this.parecidos(px), m: null, q: this.reduz(px), qm: null, mov: null, refeito: null }); }
    diferenca(a, b) {
      const { qw, qh } = this, B = 6; let s = 0, n = 0;
      for (let y = 0; y + B <= qh; y += B) for (let x = 0; x + B <= qw; x += B) {
        const e = [0, 0, 0]; let c = 0; for (let v = 0; v < B; v++) for (let u = 0; u < B; u++) { const i = (y + v) * qw + x + u; if (a.qm[i] || b.qm[i]) continue; c++; for (let z = 0; z < 3; z++) e[z] += a.q[i * 3 + z] - b.q[i * 3 + z]; }
        if (c > 8) { s += (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2])) / 3 / c; n++; }
      }
      return n ? s / n : 0;
    }
    esquece(t) { while (this.chaves.length && this.chaves[0].t < t - ALCANCE) this.chaves.shift(); }
    reduz(px) {
      const { w, qw, qh } = this, o = new Float32Array(qw * qh * 3);
      for (let y = 0; y < qh; y++) for (let x = 0; x < qw; x++) {
        let r = 0, g = 0, b = 0;
        for (let v = 0; v < Q; v++) for (let u = 0; u < Q; u++) { const j = ((y * Q + v) * w + x * Q + u) * 4; r += px[j]; g += px[j + 1]; b += px[j + 2]; }
        const i = (y * qw + x) * 3, k = 1 / (Q * Q); o[i] = r * k; o[i + 1] = g * k; o[i + 2] = b * k;
      }
      return o;
    }
    reduzMascara(m) {
      const { w, qw, qh } = this, o = new Uint8Array(qw * qh);
      for (let y = 0; y < qh * Q; y++) for (let x = 0; x < qw * Q; x++) if (m[y * w + x]) o[((y / Q) | 0) * qw + ((x / Q) | 0)] = 1;
      return o;
    }
    prepara(k) { if (!k.m) { k.m = this.buraco(this.letras(k), k.px, true); k.qm = this.reduzMascara(k.m); } return k; }

    // ---------- Movimento ----------
    // Para cada bloco: de onde (dx, dy) em `b` vem o que está em `a`. Começa do palpite e procura em volta.
    movimento(a, am, b, bm, palpite, raio, usa) {
      const { qw, qh, gx, gy } = this, D = new Float32Array(gx * gy * 3);
      for (let v = 0; v < gy; v++) for (let u = 0; u < gx; u++) {
        const g = (v * gx + u) * 3, cx = Math.min(qw - 1, u * GRADE), cy = Math.min(qh - 1, v * GRADE);
        if (usa && !usa[v * gx + u]) { D[g + 2] = Infinity; if (palpite) { D[g] = palpite[g]; D[g + 1] = palpite[g + 1]; D[g + 2] = 12; } continue; }
        const px = palpite ? Math.round(palpite[g] / Q) : 0, py = palpite ? Math.round(palpite[g + 1] / Q) : 0;
        const x0 = Math.max(0, cx - MEIO), x1 = Math.min(qw - 1, cx + MEIO), y0 = Math.max(0, cy - MEIO), y1 = Math.min(qh - 1, cy + MEIO);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1) / 2; let melhor = Infinity, bx = px, by = py;
        const E = new Map();
        for (let ry = -raio; ry <= raio; ry++) for (let rx = -raio; rx <= raio; rx++) {
          const dx = px + rx, dy = py + ry; let s = 0, n = 0;
          for (let y = y0; y <= y1; y++) {
            const Y = y + dy; if (Y < 0 || Y >= qh) continue;
            for (let x = x0 + ((y - y0) & 1); x <= x1; x += 2) { // xadrez: metade dos pontos basta
              const X = x + dx; if (X < 0 || X >= qw) continue;
              const i = y * qw + x, j = Y * qw + X; if (am[i] || bm[j]) continue;
              s += Math.abs(a[i * 3] - b[j * 3]) + Math.abs(a[i * 3 + 1] - b[j * 3 + 1]) + Math.abs(a[i * 3 + 2] - b[j * 3 + 2]); n++;
            }
          }
          if (n < area * 0.15) continue;
          const e = s / n / 3 + 0.05 * Math.hypot(rx, ry); E.set(dy * 1000 + dx, e);
          if (e < melhor) { melhor = e; bx = dx; by = dy; }
        }
        // Ajuste mais fino que um ponto da escala reduzida.
        const sub = (m1, p1) => (m1 === undefined || p1 === undefined || m1 + p1 - 2 * melhor < 1e-6 ? 0 : Math.max(-0.5, Math.min(0.5, (m1 - p1) / (2 * (m1 + p1 - 2 * melhor)))));
        D[g] = (bx + sub(E.get(by * 1000 + bx - 1), E.get(by * 1000 + bx + 1))) * Q;
        D[g + 1] = (by + sub(E.get((by - 1) * 1000 + bx), E.get((by + 1) * 1000 + bx))) * Q;
        D[g + 2] = melhor;
      }
      return this.alisa(D);
    }
    // Blocos sem informação (cobertos pela letra) ou discrepantes seguem os vizinhos.
    alisa(D) {
      const { gx, gy } = this, o = new Float32Array(D.length);
      for (let v = 0; v < gy; v++) for (let u = 0; u < gx; u++) {
        const g = (v * gx + u) * 3; let sx = 0, sy = 0, se = 0, sp = 0;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
          const U = u + a, V = v + b; if (U < 0 || V < 0 || U >= gx || V >= gy) continue;
          const k = (V * gx + U) * 3; if (D[k + 2] === Infinity) continue;
          const p = Math.exp(-(a * a + b * b) * 0.9) / (1 + D[k + 2] ** 2 * 0.05); sx += D[k] * p; sy += D[k + 1] * p; se += D[k + 2] * p; sp += p;
        }
        if (sp > 1e-6) { o[g] = sx / sp; o[g + 1] = sy / sp; o[g + 2] = se / sp; } else o[g + 2] = 99;
      }
      return o;
    }
    // Acerta o movimento na imagem cheia (só nos blocos que tocam o buraco).
    refina(D, px, m, src, sm, usa) {
      const { w, h, gx, gy } = this, P = GRADE * Q, R = 22, o = D.slice();
      for (let v = 0; v < gy; v++) for (let u = 0; u < gx; u++) {
        const g = (v * gx + u) * 3; if (!usa[v * gx + u]) { continue; }
        const cx = Math.min(w - 1, u * P), cy = Math.min(h - 1, v * P);
        const custo = (dx, dy) => {
          let s = 0, n = 0; const X0 = Math.max(0, cx - R, Math.ceil(-dx)), X1 = Math.min(w - 2, cx + R, Math.floor(w - 2 - dx)), Y0 = Math.max(0, cy - R, Math.ceil(-dy)), Y1 = Math.min(h - 2, cy + R, Math.floor(h - 2 - dy));
          const ix = Math.floor(dx), iy = Math.floor(dy), fx = dx - ix, fy = dy - iy, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
          for (let y = Y0; y <= Y1; y += 4) for (let x = X0; x <= X1; x += 4) {
            const i = y * w + x; if (m[i]) continue; const j = i + iy * w + ix; if (sm[j]) continue;
            const p = i * 4, q = j * 4, r = w * 4;
            for (let k = 0; k < 3; k++) s += Math.abs(px[p + k] - (src[q + k] * a + src[q + 4 + k] * b + src[q + r + k] * c + src[q + r + 4 + k] * d));
            n++;
          }
          return n < 16 ? Infinity : s / n / 3;
        };
        let bx = D[g], by = D[g + 1], e = custo(bx, by);
        for (const passo of [2, 1, 0.5]) for (let volta = 0; volta < 2; volta++) {
          const ox = bx, oy = by;
          for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const k = custo(ox + a * passo, oy + b * passo); if (k < e - 0.02) { e = k; bx = ox + a * passo; by = oy + b * passo; } }
          if (bx === ox && by === oy) break;
        }
        o[g] = bx; o[g + 1] = by; o[g + 2] = e;
      }
      return this.alisa(o);
    }

    // ---------- Limpar um quadro ----------
    // Quanto de cada ponto é legenda (0 a 255), para colar de volta por cima do vídeo espelhado.
    // Letra e miolo do contorno: inteiros. Beirada: pela diferença entre o original e o limpo.
    transparencia(orig, limpo) {
      const { w, h } = this, a = new Uint8Array(w * h); if (this.cfg.modo === 'area') { for (let i = 0; i < a.length; i++) a[i] = this.area[i] * 255; return a; }
      const c = this.contorno || 2, miolo = dilatar(this.certeza, w, h, Math.max(0, c - 2)), beira = dilatar(this.certeza, w, h, c);
      for (let i = 0; i < a.length; i++) {
        if (miolo[i]) { a[i] = 255; continue; } if (!beira[i]) continue;
        const d = Math.abs(orig[i * 4] - limpo[i * 4]) + Math.abs(orig[i * 4 + 1] - limpo[i * 4 + 1]) + Math.abs(orig[i * 4 + 2] - limpo[i * 4 + 2]);
        a[i] = Math.max(0, Math.min(255, (d - 40) * 1.6));
      }
      return a;
    }

    // px: recorte RGBA do instante t (é alterado). As chaves de t-ALCANCE até t+ALCANCE já devem estar aqui.
    async limpa(t, px) {
      const { w, h, gx, gy } = this, n = w * h, orig = px.slice(), q = this.reduz(px); let { chaves } = this, m;
      if (this.cfg.mascaraEm) {
        m = this.cfg.mascaraEm(t); const eu = { q, qm: this.reduzMascara(m) };
        const perto = [...chaves].sort((x, y) => Math.abs(x.t - t) - Math.abs(y.t - t)).slice(0, 2).sort((x, y) => this.diferenca(eu, x) - this.diferenca(eu, y))[0];
        if (perto) { chaves = chaves.filter((k) => k.cena === perto.cena); if (this.antes && this.diferenca(eu, this.antes) > 24) this.antes = null; }
      } else {
        const cand = this.cfg.modo === 'area' ? this.area : this.parecidos(px);
        for (const k of chaves) this.prepara(k);
        const letras = this.letras({ t, cand }); m = this.buraco(letras).slice(); this.letra = letras;
        // Entrada e saída de legenda: soma o que os quadros-chave vizinhos já reconheceram.
        const a = chaves.filter((k) => k.t <= t).pop(), b = chaves.find((k) => k.t > t);
        for (const k of [a, b]) if (k) { for (let i = 0; i < n; i++) if (k.m[i]) m[i] = 1; }
      }
      const furos = []; for (let i = 0; i < n; i++) if (m[i]) furos.push(i);
      this.mascara = m;
      if (!furos.length || !chaves.length) { this.antes = null; return; }

      const qm = this.reduzMascara(m), P = GRADE * Q;
      const anel = dilatar(m, w, h, 10), usa = new Uint8Array(gx * gy);
      for (const i of furos) { const u = (i % w) / P | 0, v = ((i / w) | 0) / P | 0; for (const k of [0, 1, gx, gx + 1]) if (v * gx + u + k < usa.length) usa[v * gx + u + k] = 1; }
      const alvo = []; for (let i = 0; i < n; i++) if (anel[i]) alvo.push(i);
      const soma = new Float32Array(n * 3), peso = new Float32Array(n), quantos = new Uint8Array(n);
      const junta = (src, sm, D, fator, so) => {
        let novos = 0;
        for (const i of alvo) {
          if (so && !so[i]) continue;
          const x = i % w, y = (i / w) | 0, fx = x / P, fy = y / P, u = Math.min(gx - 2, fx | 0), v = Math.min(gy - 2, fy | 0), tx = Math.min(1, fx - u), ty = Math.min(1, fy - v);
          const g = (v * gx + u) * 3, d = gx * 3, A = (1 - tx) * (1 - ty), B = tx * (1 - ty), C = (1 - tx) * ty, E = tx * ty;
          const e = D[g + 2] * A + D[g + 5] * B + D[g + d + 2] * C + D[g + d + 5] * E; if (e > 26) continue;
          const X = x + D[g] * A + D[g + 3] * B + D[g + d] * C + D[g + d + 3] * E, Y = y + D[g + 1] * A + D[g + 4] * B + D[g + d + 1] * C + D[g + d + 4] * E;
          if (X < 0 || Y < 0 || X >= w - 1 || Y >= h - 1) continue;
          const xi = X | 0, yi = Y | 0, j = yi * w + xi; if (sm && (sm[j] || sm[j + 1] || sm[j + w] || sm[j + w + 1])) continue;
          const ax = X - xi, ay = Y - yi, k0 = (1 - ax) * (1 - ay), k1 = ax * (1 - ay), k2 = (1 - ax) * ay, k3 = ax * ay, p = fator * Math.exp(-((e / 5) ** 2)) + 1e-6, s = j * 4, r = w * 4;
          for (let c = 0; c < 3; c++) soma[i * 3 + c] += p * (src[s + c] * k0 + src[s + 4 + c] * k1 + src[s + r + c] * k2 + src[s + r + 4 + c] * k3);
          peso[i] += p; if (m[i]) { if (!quantos[i]) novos++; quantos[i]++; }
        }
        return novos;
      };

      // Movimento até o quadro-chave mais perto; daí em diante, soma os passos já conhecidos entre as chaves.
      const base = chaves.reduce((x, k, i) => (Math.abs(k.t - t) < Math.abs(chaves[x].t - t) ? i : x), 0), kb = chaves[base];
      kb.mov = this.movimento(q, qm, kb.q, kb.qm, null, 3);
      for (let i = base + 1; i < chaves.length; i++) chaves[i].mov = this.encadeia(chaves[i - 1].mov, this.passo(chaves[i - 1], chaves[i], 'frente'));
      for (let i = base - 1; i >= 0; i--) chaves[i].mov = this.encadeia(chaves[i + 1].mov, this.passo(chaves[i + 1], chaves[i], 'tras'));
      const ordem = [...chaves].sort((x, y) => Math.abs(x.t - t) - Math.abs(y.t - t));
      let usados = 0;
      for (const k of ordem) {
        if (usados >= 10) break;
        // Vale a pena? Só se mostrar pontos que ainda faltam (amostra rápida pelo movimento grosso).
        let falta = 0, ganha = 0;
        for (let f = 0; f < furos.length; f += 7) {
          const i = furos[f]; if (quantos[i] >= 2) continue; falta++;
          const x = i % w, y = (i / w) | 0, g = (Math.min(gy - 1, Math.round(y / P)) * gx + Math.min(gx - 1, Math.round(x / P))) * 3;
          const X = Math.round(x + k.mov[g]), Y = Math.round(y + k.mov[g + 1]); if (X >= 0 && Y >= 0 && X < w && Y < h && !k.m[Y * w + X]) ganha++;
        }
        if (!falta) break;
        if (ganha < Math.max(2, falta * 0.04)) continue;
        const fino = this.movimento(q, qm, k.q, k.qm, k.mov, 1, usa);
        junta(k.px, k.m, this.refina(fino, orig, m, k.px, k.m, usa), 1 / (1 + Math.abs(k.t - t)), null); usados++;
      }
      // Onde nenhum quadro mostra o fundo: segue o que já foi inventado no quadro anterior, para não tremer.
      const resta = new Uint8Array(n); let faltam = 0; for (const i of furos) if (!quantos[i]) { resta[i] = 1; faltam++; }
      this.achados = 1 - faltam / furos.length;
      if (faltam && this.antes) {
        const ant = this.antes, D = this.refina(this.movimento(q, qm, ant.q, ant.qm, null, 3), orig, m, ant.px, ant.m, usa);
        const rr = dilatar(resta, w, h, 3); junta(ant.px, null, D, 0.05, rr);
      }
      // Junta com a imagem: corrige a diferença de luz entre os quadros a partir da borda.
      const dif = new Float32Array(n * 3), pd = new Float32Array(n), sobra = new Uint8Array(n); let ns = 0;
      for (const i of alvo) {
        if (peso[i] > 0) { for (let c = 0; c < 3; c++) soma[i * 3 + c] /= peso[i]; if (!m[i]) { let g = 0; for (let c = 0; c < 3; c++) { const v = orig[i * 4 + c] - soma[i * 3 + c]; dif[i * 3 + c] = Math.max(-16, Math.min(16, v)); g += Math.abs(v); } pd[i] = 1 / (1 + (g / 24) ** 2); } }
        else if (m[i]) { sobra[i] = 1; ns++; }
      }
      espalhar(dif, pd, w, h);
      for (const i of furos) if (!sobra[i]) { const f = quantos[i] && !resta[i] ? 1 : 0; for (let c = 0; c < 3; c++) px[i * 4 + c] = soma[i * 3 + c] + f * dif[i * 3 + c]; }
      if (ns) { if (this.cfg.modo === 'area' && ns > 60) await preencherTextura(px, sobra, w, h); else preencherRapido(px, sobra, w, h); }
      this.antes = { px: px.slice(), m, q, qm };
    }
  }
  raiz.LimparVideo = { Tempo, PASSO, ALCANCE };
})(globalThis);
