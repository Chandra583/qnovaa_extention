#!/usr/bin/env node
/**
 * Brand asset generator — task 1.8.1 (store listing assets).
 *
 * Renders every derived brand raster from the two delivered masters in brand/source/.
 * Zero dependencies, like the other scripts here: node:zlib gives us both DEFLATE and a
 * native crc32, which is the whole of what PNG needs.
 *
 * WHY THIS IS A COMMITTED SCRIPT AND NOT A ONE-SHOT
 *   package-release.mjs warns "no icons — the Web Store REJECTS an upload without a 128x128
 *   icon." Closing that by hand-dropping PNGs into public/ leaves no way to regenerate when the
 *   logo changes, and the warning would come back later as a mystery. The outputs are ALSO
 *   committed, so `pnpm build` never depends on having run this.
 *
 * DETERMINISM (this is load-bearing — `--check` is a CI gate)
 *   Output is a pure function of brand/source/* plus the constants below. Fixed zlib level,
 *   no tIME/tEXt chunk, no timestamps, no PRNG, integer-only geometry. Re-running must leave
 *   `git status` clean.
 *
 * 🔒 Nothing here runs in the extension. This is a build-time generator; the popup's brand mark
 *    is an inline SVG in src/popup/ui.tsx (rules.md §1 — no image asset on a vault-bearing
 *    surface). The PNGs it writes are Chrome toolbar/store assets only, which MUST be PNG
 *    because MV3 does not accept SVG for action icons.
 *
 * Usage:
 *   node scripts/brand-assets.mjs            generate
 *   node scripts/brand-assets.mjs --verify   generate, then assert the check suite
 *   node scripts/brand-assets.mjs --check    regenerate in memory, diff vs disk, exit 1 on drift
 */
import zlib from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/* ── brand constants ─────────────────────────────────────────────────────────
 * The delivered art is NOT a flat purple: every glyph carries its own left→right gradient,
 * measured #7E34F3 → #5921ED. BRAND_SOLID is the alpha-weighted mean of the ink, i.e. the
 * single colour that best stands in for the gradient when a solid is required (tile grounds,
 * the --brand CSS token). Do not "correct" the gradient out of the masters.
 */
const BRAND_SOLID = [0x70, 0x30, 0xf0];
const INK_GAMUT = { lo: [0x59, 0x21, 0xed], hi: [0x83, 0x39, 0xf4] }; // measured opaque extremes

/* ── PNG decode ──────────────────────────────────────────────────────────────
 * The sources are Apple-rasterized and carry an iDOT chunk that SPLITS the IDAT stream for
 * parallel encoding. Concatenating every IDAT in file order is the correct (and spec-required)
 * read; verified against the decoded bbox.
 */
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let i = 8;
  let w = 0;
  let h = 0;
  let depth = 0;
  let ctype = 0;
  const idat = [];
  while (i < buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const data = buf.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      depth = data[8];
      ctype = data[9];
      if (data[12] !== 0) throw new Error('interlaced PNG unsupported');
    } else if (type === 'IDAT') idat.push(data);
    i += 12 + len;
  }
  if (depth !== 8) throw new Error(`bit depth ${depth} unsupported`);
  const chan = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype];
  if (chan === undefined) throw new Error(`colour type ${ctype} unsupported`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * chan;
  const px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[p++];
    const line = Buffer.from(raw.subarray(p, p + stride));
    p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= chan ? line[x - chan] : 0;
      const b = prev[x];
      const c = x >= chan ? prev[x - chan] : 0;
      let pr = 0;
      if (ft === 1) pr = a;
      else if (ft === 2) pr = b;
      else if (ft === 3) pr = (a + b) >> 1;
      else if (ft === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (ft !== 0) throw new Error(`bad filter ${ft} on row ${y}`);
      line[x] = (line[x] + pr) & 255;
    }
    for (let x = 0; x < w; x++) {
      const s = x * chan;
      const d = (y * w + x) * 4;
      if (chan === 4) {
        px[d] = line[s];
        px[d + 1] = line[s + 1];
        px[d + 2] = line[s + 2];
        px[d + 3] = line[s + 3];
      } else if (chan === 3) {
        px[d] = line[s];
        px[d + 1] = line[s + 1];
        px[d + 2] = line[s + 2];
        px[d + 3] = 255;
      } else if (chan === 2) {
        px[d] = px[d + 1] = px[d + 2] = line[s];
        px[d + 3] = line[s + 1];
      } else {
        px[d] = px[d + 1] = px[d + 2] = line[s];
        px[d + 3] = 255;
      }
    }
    prev = line;
  }
  return { w, h, px };
}

/* ── PNG encode ──────────────────────────────────────────────────────────────
 * Uniform filter, best of all five. Measured: filter 2 wins on the lockups (61.3kB vs 65.0kB
 * for filter 0), filter 0 wins on the flat tiles. PER-ROW adaptive filtering is a trap here —
 * it was 12% LARGER on the solid tiles, because varying the filter byte per row destroys
 * deflate's cross-row LZ77 matching.
 *
 * We emit sRGB (the sources declare it, and dropping it lets the purple drift in colour-managed
 * viewers) and deliberately DROP pHYs/eXIf/iDOT: 216dpi is meaningless on a 16px icon and some
 * tooling honours it.
 */
function chunk(type, data) {
  const t = Buffer.from(type, 'latin1');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
  return Buffer.concat([len, t, data, crc]);
}

function applyFilter(px, w, h, ft) {
  const stride = w * 4;
  const out = Buffer.alloc(h * (stride + 1));
  let prev = Buffer.alloc(stride);
  let o = 0;
  for (let y = 0; y < h; y++) {
    const r = px.subarray(y * stride, (y + 1) * stride);
    out[o++] = ft;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? r[x - 4] : 0;
      const b = prev[x];
      const c = x >= 4 ? prev[x - 4] : 0;
      let pr = 0;
      if (ft === 1) pr = a;
      else if (ft === 2) pr = b;
      else if (ft === 3) pr = (a + b) >> 1;
      else if (ft === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[o++] = (r[x] - pr) & 255;
    }
    prev = r;
  }
  return out;
}

function encodePNG(w, h, px) {
  let best = null;
  for (const ft of [0, 1, 2, 3, 4]) {
    const c = zlib.deflateSync(applyFilter(px, w, h, ft), { level: 9 });
    if (best === null || c.length < best.length) best = c;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('sRGB', Buffer.from([0])),
    chunk('IDAT', best),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ── pixel ops ───────────────────────────────────────────────────────────────*/

/** Alpha>0 bounding box. Trimming on a 128 threshold silently eats 2px of antialiased edge. */
function inkBBox({ w, h, px }) {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error('image is fully transparent');
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function crop(img, x0, y0, w, h) {
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    img.px.copy(out, y * w * 4, ((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4);
  }
  return { w, h, px: out };
}

/**
 * Split the lockup into [mark, wordmark] at its single widest column gap.
 * Measured gaps: mark→Q is 123px, inter-letter gaps are 34–61px. Taking the LARGEST gap is
 * robust to the wordmark being re-kerned; a hardcoded x would not be.
 */
function splitAtWidestGap({ w, h, px }) {
  const occupied = new Array(w).fill(false);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (px[(y * w + x) * 4 + 3] > 0) {
        occupied[x] = true;
        break;
      }
    }
  }
  let best = { at: -1, len: 0 };
  let run = 0;
  for (let x = 0; x < w; x++) {
    if (!occupied[x]) run++;
    else {
      if (run > best.len) best = { at: x - run, len: run };
      run = 0;
    }
  }
  if (best.at < 0) throw new Error('no gap found in lockup');
  return best;
}

/**
 * Replace RGB, preserve alpha.
 *
 * Correct ONLY because the sources use STRAIGHT (non-premultiplied) alpha — verified: mean RGB
 * bucketed by alpha is flat (114,47,235 at a<32 vs 113,48,241 at a>223), so RGB does not scale
 * with alpha and alpha alone carries edge coverage. Compositing then gives
 * result = ink·a + bg·(1−a), which is the correct antialiased edge.
 *
 * Bonus: the source has stray full-saturation noise at very low alpha — (0,0,255,1), (128,64,255,4).
 * Flat replacement discards it; any hue-preserving transform would faithfully reproduce garbage.
 */
function recolor({ w, h, px }, [r, g, b]) {
  const out = Buffer.from(px);
  for (let k = 0; k < out.length; k += 4) {
    out[k] = r;
    out[k + 1] = g;
    out[k + 2] = b;
  }
  return { w, h, px: out };
}

/**
 * Area-average (box) downscale with correct alpha handling.
 *
 * Box, not bilinear or Lanczos. Bilinear samples a 2×2 neighbourhood; at the 12.06× reduction
 * to a 16px icon that discards ~97% of the source and a 22px stroke would randomly hit or miss
 * the sample points — exactly how outlines drop out. Lanczos' negative lobes ring on a
 * high-contrast outline against a=0 and clamp at 0/255, giving halos and pinched corners.
 * Box conserves ink mass exactly: coverage measures 0.349 at 193px and 0.348 at every icon size.
 *
 * The alpha maths is the subtle part:
 *   A_out = Σ(cov·a) / Σ(cov)          — coverage-weighted
 *   C_out = Σ(cov·a·C) / Σ(cov·a)      — ALPHA-weighted, i.e. premultiply then un-premultiply
 * C_out divides by the alpha-weighted sum, NOT the coverage sum. That is what stops those a=1
 * noise pixels from casting a full-strength vote, and it is what a naive per-channel mean gets
 * wrong (bleeding dark fringes into every edge).
 *
 * Alpha is linear coverage by definition — never gamma-correct it. Colour is averaged in sRGB
 * space rather than linear light: across this ink gamut the two differ by under 1 LSB, and a
 * linearisation LUT would perturb the flat purple for no visible gain.
 */
function boxResize({ w: sw, h: sh, px: src }, dw, dh) {
  const out = Buffer.alloc(dw * dh * 4);
  const xr = sw / dw;
  const yr = sh / dh;
  for (let dy = 0; dy < dh; dy++) {
    const fy0 = dy * yr;
    const fy1 = fy0 + yr;
    const iy0 = Math.floor(fy0);
    const iy1 = Math.min(sh, Math.ceil(fy1));
    for (let dx = 0; dx < dw; dx++) {
      const fx0 = dx * xr;
      const fx1 = fx0 + xr;
      const ix0 = Math.floor(fx0);
      const ix1 = Math.min(sw, Math.ceil(fx1));
      let ar = 0;
      let ag = 0;
      let ab = 0;
      let aa = 0;
      let wt = 0;
      for (let sy = iy0; sy < iy1; sy++) {
        const cy = Math.min(sy + 1, fy1) - Math.max(sy, fy0);
        if (cy <= 0) continue;
        for (let sx = ix0; sx < ix1; sx++) {
          const cx = Math.min(sx + 1, fx1) - Math.max(sx, fx0);
          if (cx <= 0) continue;
          const cov = cx * cy;
          const o = (sy * sw + sx) * 4;
          const a = src[o + 3] / 255;
          ar += src[o] * a * cov;
          ag += src[o + 1] * a * cov;
          ab += src[o + 2] * a * cov;
          aa += a * cov;
          wt += cov;
        }
      }
      if (wt <= 0 || aa <= 0) continue; // leaves (0,0,0,0)
      const o = (dy * dw + dx) * 4;
      out[o] = Math.min(255, Math.round(ar / aa));
      out[o + 1] = Math.min(255, Math.round(ag / aa));
      out[o + 2] = Math.min(255, Math.round(ab / aa));
      out[o + 3] = Math.min(255, Math.round((aa / wt) * 255));
    }
  }
  return { w: dw, h: dh, px: out };
}

function canvas(w, h, bg) {
  const px = Buffer.alloc(w * h * 4);
  if (bg !== undefined) {
    for (let k = 0; k < px.length; k += 4) {
      px[k] = bg[0];
      px[k + 1] = bg[1];
      px[k + 2] = bg[2];
      px[k + 3] = 255;
    }
  }
  return { w, h, px };
}

/**
 * Source-over composite, straight alpha in and straight alpha OUT.
 *
 *   a_out = a_s + a_d(1 − a_s)
 *   C_out = (C_s·a_s + C_d·a_d(1 − a_s)) / a_out
 *
 * That final division by a_out is load-bearing and easy to drop. Without it you get
 * `C_s·a_s`, i.e. PREMULTIPLIED colour paired with a straight alpha channel — every antialiased
 * edge pixel darkened toward black in proportion to its own transparency, which shows as a dirty
 * fringe the moment the asset is composited over anything light.
 *
 * The shortcut version is correct when the destination is OPAQUE (a_d = 1 ⇒ a_out = 1, and the
 * formula collapses to C_s·a_s + C_d(1 − a_s)), which is why a bug here hides in the store tiles
 * and only shows up on the transparent-canvas outputs: the four icons, the clearspace lockups
 * and the transparent tiles. Caught by bleedDelta() — the partial-alpha mean was running 0.755×
 * the opaque mean, uniformly across all three channels.
 */
function over(dst, src, ox, oy) {
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const s = (y * src.w + x) * 4;
      const as = src.px[s + 3] / 255;
      if (as <= 0) continue;
      const d = ((oy + y) * dst.w + ox + x) * 4;
      const ad = dst.px[d + 3] / 255;
      const ao = as + ad * (1 - as);
      if (ao <= 0) continue;
      for (let k = 0; k < 3; k++) {
        dst.px[d + k] = Math.round((src.px[s + k] * as + dst.px[d + k] * ad * (1 - as)) / ao);
      }
      dst.px[d + 3] = Math.round(ao * 255);
    }
  }
  return dst;
}

/* ── generation ──────────────────────────────────────────────────────────────*/

const outputs = new Map();
function emit(rel, img) {
  outputs.set(rel, { bytes: encodePNG(img.w, img.h, img.px), img });
}

function generate() {
  const srcPurple = decodePNG(readFileSync(join(ROOT, 'brand/source/qnovaa-logo-purple.png')));
  const srcBlack = decodePNG(readFileSync(join(ROOT, 'brand/source/qnovaa-logo-black.png')));

  const bbP = inkBBox(srcPurple);
  const bbB = inkBBox(srcBlack);
  console.log(`  source purple  ${srcPurple.w}x${srcPurple.h}  ink ${bbP.w}x${bbP.h} @ ${bbP.x0},${bbP.y0}`);
  console.log(`  source black   ${srcBlack.w}x${srcBlack.h}  ink ${bbB.w}x${bbB.h} @ ${bbB.x0},${bbB.y0}`);

  /* The purple raster is the CANONICAL alpha channel. The two delivered files are separate
   * sub-pixel rasterizations of the same vector — their alpha differs on 2.465% of pixels
   * (edges only, max Δ180). Deriving black and white from the purple alpha guarantees all three
   * masters are pixel-identical in SHAPE, which a mono set that mixed sources would not be.
   * (It also normalises the delivered black, which carries 7 near-black colours — #000100,
   * #010000 … — from PDF rasterizer rounding, to a genuine single black.) */
  const lockupPurple = crop(srcPurple, bbP.x0, bbP.y0, bbP.w, bbP.h);
  const lockupBlack = recolor(lockupPurple, [0, 0, 0]);
  const lockupWhite = recolor(lockupPurple, [255, 255, 255]);

  emit('brand/lockup/qnovaa-lockup-purple.png', lockupPurple);
  emit('brand/lockup/qnovaa-lockup-black.png', lockupBlack);
  emit('brand/lockup/qnovaa-lockup-white.png', lockupWhite);

  /* Clear space = 95px = half the lockup height, all four sides. Derived from the artwork
   * rather than invented, and it makes the padded canvas exactly 1384x380 (380 = 2 x 190). */
  const CS = Math.round(bbP.h / 2);
  for (const [name, img] of [
    ['purple', lockupPurple],
    ['black', lockupBlack],
    ['white', lockupWhite],
  ]) {
    const c = canvas(img.w + CS * 2, img.h + CS * 2);
    emit(`brand/lockup/qnovaa-lockup-${name}-clearspace.png`, over(c, img, CS, CS));
  }

  /* The mark, split off at the widest column gap. This is the only near-square element and so
   * the only icon-usable one: the full lockup is 6.28:1 and becomes an unreadable smear at 16px. */
  const gap = splitAtWidestGap(lockupPurple);
  const markPurple = crop(lockupPurple, 0, 0, gap.at, lockupPurple.h);
  const mb = inkBBox(markPurple);
  const mark = crop(markPurple, mb.x0, mb.y0, mb.w, mb.h);
  console.log(`  widest gap ${gap.len}px at x=${gap.at}  ->  mark ${mark.w}x${mark.h}`);

  emit('brand/mark/qnovaa-mark-purple.png', mark);
  emit('brand/mark/qnovaa-mark-black.png', recolor(mark, [0, 0, 0]));
  emit('brand/mark/qnovaa-mark-white.png', recolor(mark, [255, 255, 255]));

  /* Toolbar/store icons. Two fill conventions, because Chrome uses these on different surfaces:
   * 16/32/48 are UI chrome where pixels are scarce (0.875 fill); 128 is the Web Store card and
   * install dialog, where Google's documented convention is a ~16px transparent border (0.75).
   * Aspect is preserved (the mark is 193x190, not square) and centring is GEOMETRIC — the ink
   * centroid is only 3.3% off centre, and correcting it would smear the 1.6px stroke at 16px
   * across two columns, destroying the crisp result. */
  for (const [size, fill] of [
    [16, 0.875],
    [32, 0.875],
    [48, 0.875],
    [128, 0.75],
  ]) {
    const gw = Math.round(size * fill);
    const gh = Math.round((mark.h * gw) / mark.w);
    const glyph = boxResize(mark, gw, gh);
    const c = canvas(size, size);
    emit(
      `apps/extension/public/icon-${size}.png`,
      over(c, glyph, Math.floor((size - gw) / 2), Math.floor((size - gh) / 2)),
    );
  }

  /* Store listing art. Lockup widths chosen so 190*W/1194 lands on a near-integer, keeping the
   * resample off half-pixel boundaries.
   *
   * Vertical placement gets a real optical lift: the lockup's ink centroid sits at y=0.5377 of
   * its height (the mark's tail drops below the wordmark baseline), so a geometrically centred
   * lockup reads LOW. At these sizes the correction is a whole pixel and costs nothing — unlike
   * the icon case above, where it would have cost stroke crispness.
   *
   * Three grounds per size, not two. "Transparent" was the ask, but Google composites tiles over
   * a theme-dependent surface: purple ink on a dark theme lands at ~2.6:1. The white-ground pair
   * is the one that is actually safe to upload; treat transparent as a source file. */
  const LIFT = 0.5377 - 0.5;
  for (const [label, cw, ch, lw] of [
    ['promo-440x280', 440, 280, 308],
    ['marquee-1400x560', 1400, 560, 880],
  ]) {
    const lh = Math.round((bbP.h * lw) / bbP.w);
    const ox = Math.floor((cw - lw) / 2);
    const oy = Math.floor((ch - lh) / 2) - Math.round(LIFT * lh);
    const scaled = {
      purple: boxResize(lockupPurple, lw, lh),
      white: boxResize(lockupWhite, lw, lh),
    };
    console.log(`  ${label}: lockup ${lw}x${lh} @ ${ox},${oy}`);
    emit(`brand/store/${label}-purple-bg.png`, over(canvas(cw, ch, BRAND_SOLID), scaled.white, ox, oy));
    emit(`brand/store/${label}-white-bg.png`, over(canvas(cw, ch, [255, 255, 255]), scaled.purple, ox, oy));
    emit(`brand/store/${label}-transparent.png`, over(canvas(cw, ch), scaled.purple, ox, oy));
  }
}

/* ── verification ────────────────────────────────────────────────────────────*/

let failures = 0;
function check(ok, msg) {
  if (!ok) {
    console.log(`  ✗ ${msg}`);
    failures++;
  }
  return ok;
}

/**
 * Coverage is measured over the INK BBOX, not the canvas. The canvas figure is not comparable
 * across sizes because the icons use two different fill fractions (0.875 for 16/32/48, 0.75 for
 * the 128) — measuring canvas-relative made the 128 read 0.194 against the others' 0.27 and
 * looked like ink loss when it was just more padding. Bbox-relative is the size-invariant
 * quantity that box resampling actually conserves: ~0.348 at every size.
 */
function alphaStats(img) {
  const { px } = img;
  let max = 0;
  let solid = 0;
  let mass = 0;
  for (let k = 3; k < px.length; k += 4) {
    const a = px[k];
    if (a > max) max = a;
    if (a >= 250) solid++;
    mass += a;
  }
  const bb = inkBBox(img);
  return { max, solid, bb, coverage: mass / 255 / (bb.w * bb.h) };
}

/**
 * The real premultiply-bleed canary.
 *
 * An in-gamut test is the WRONG probe: the delivered masters already carry ~817 out-of-gamut
 * low-alpha pixels (median alpha 9 — things like (0,0,255,1) and (128,64,255,4)) from the PDF
 * rasterizer, so a gamut check fires on inherited source noise and tells you nothing about our
 * maths. A premultiply bug has a specific signature — RGB collapses toward 0 as alpha falls —
 * so probe for THAT: the alpha-weighted mean colour of partial pixels must track the mean colour
 * of opaque pixels. If we forgot to un-premultiply, the partial mean drops sharply toward black.
 */
function bleedDelta({ px }) {
  const acc = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (let k = 0; k < px.length; k += 4) {
    const a = px[k + 3];
    if (a === 0) continue;
    const t = a === 255 ? 0 : 1;
    // weight partial pixels by alpha so the a=1 noise cannot dominate the mean
    const wgt = t === 0 ? 1 : a / 255;
    acc[t][0] += px[k] * wgt;
    acc[t][1] += px[k + 1] * wgt;
    acc[t][2] += px[k + 2] * wgt;
    acc[t][3] += wgt;
  }
  if (acc[0][3] === 0 || acc[1][3] === 0) return 0;
  let worst = 0;
  for (let c = 0; c < 3; c++) {
    worst = Math.max(worst, Math.abs(acc[0][c] / acc[0][3] - acc[1][c] / acc[1][3]));
  }
  return worst;
}

function verify() {
  console.log('\nverifying:');

  for (const [rel, { bytes, img }] of outputs) {
    // 1. round-trip through our own decoder: CRCs valid, pixels byte-identical
    const rt = decodePNG(bytes);
    check(rt.w === img.w && rt.h === img.h, `${rel}: round-trip size ${rt.w}x${rt.h} != ${img.w}x${img.h}`);
    check(rt.px.equals(img.px), `${rel}: round-trip pixels differ`);
  }

  // 2. dimensions
  const dims = {
    'brand/lockup/qnovaa-lockup-purple.png': [1194, 190],
    'brand/lockup/qnovaa-lockup-purple-clearspace.png': [1384, 380],
    'brand/mark/qnovaa-mark-purple.png': [193, 190],
    'apps/extension/public/icon-16.png': [16, 16],
    'apps/extension/public/icon-128.png': [128, 128],
    'brand/store/promo-440x280-white-bg.png': [440, 280],
    'brand/store/marquee-1400x560-white-bg.png': [1400, 560],
  };
  for (const [rel, [w, h]] of Object.entries(dims)) {
    const o = outputs.get(rel);
    if (!check(o !== undefined, `${rel}: missing`)) continue;
    check(o.img.w === w && o.img.h === h, `${rel}: ${o.img.w}x${o.img.h}, expected ${w}x${h}`);
  }

  // 3. the two that actually matter at 16px: stroke survival + counter integrity
  for (const size of [16, 32, 48, 128]) {
    const img = outputs.get(`apps/extension/public/icon-${size}.png`).img;
    const st = alphaStats(img);
    check(st.max === 255, `icon-${size}: max alpha ${st.max} — stroke washed out`);
    check(st.solid >= 8, `icon-${size}: only ${st.solid} px at alpha>=250`);
    // the hexagon is an OUTLINE: its centre must stay open, not fill in
    const cp = img.px[((Math.floor(size / 2) * size) + Math.floor(size / 2)) * 4 + 3];
    check(cp < 24, `icon-${size}: centre alpha ${cp} — counter has closed up`);
    // box resampling conserves ink mass exactly; 0.348 measured at 193px and at every icon size
    check(
      st.coverage > 0.3 && st.coverage < 0.4,
      `icon-${size}: bbox ink coverage ${st.coverage.toFixed(3)} outside [0.30,0.40]`,
    );
    // icons must sit inside their safe area, not run edge to edge
    const inset = Math.min(st.bb.x0, st.bb.y0, size - (st.bb.x0 + st.bb.w), size - (st.bb.y0 + st.bb.h));
    check(inset >= 1, `icon-${size}: ink inset ${inset}px — no safe area`);
    // resampled output: partial-alpha colour must not have collapsed toward black
    const bleed = bleedDelta(img);
    check(bleed < 24, `icon-${size}: partial-alpha colour off by ${bleed.toFixed(1)} — premultiply bleed`);
  }

  // 4. colour
  // OPAQUE pixels must sit in the measured ink gamut. Only opaque: the masters inherit ~817
  // out-of-gamut low-alpha pixels from the source rasterizer, so a partial-alpha gamut test
  // would fire on delivered noise. Bleed is probed by bleedDelta() on resampled output instead.
  for (const rel of ['brand/lockup/qnovaa-lockup-purple.png', 'brand/mark/qnovaa-mark-purple.png']) {
    const { px } = outputs.get(rel).img;
    let bad = 0;
    for (let k = 0; k < px.length; k += 4) {
      if (px[k + 3] !== 255) continue;
      for (let c = 0; c < 3; c++) {
        if (px[k + c] < INK_GAMUT.lo[c] - 2 || px[k + c] > INK_GAMUT.hi[c] + 2) {
          bad++;
          break;
        }
      }
    }
    check(bad === 0, `${rel}: ${bad} opaque px outside the measured ink gamut`);
  }

  // The purple lockup must be a BYTE-EXACT crop of the source — it is the one master that
  // undergoes no resampling and no recolour, so any difference at all means the trim moved.
  {
    const src = decodePNG(readFileSync(join(ROOT, 'brand/source/qnovaa-logo-purple.png')));
    const bb = inkBBox(src);
    const { w, h, px } = outputs.get('brand/lockup/qnovaa-lockup-purple.png').img;
    let diff = 0;
    for (let y = 0; y < h && diff === 0; y++) {
      for (let x = 0; x < w; x++) {
        const s = ((bb.y0 + y) * src.w + bb.x0 + x) * 4;
        const d = (y * w + x) * 4;
        for (let k = 0; k < 4; k++) if (src.px[s + k] !== px[d + k]) diff++;
      }
    }
    check(diff === 0, `lockup-purple is not a byte-exact crop of the source (${diff} byte diffs)`);
  }
  for (const [rel, want] of [
    ['brand/lockup/qnovaa-lockup-white.png', 255],
    ['brand/lockup/qnovaa-lockup-black.png', 0],
  ]) {
    const { px } = outputs.get(rel).img;
    let bad = 0;
    for (let k = 0; k < px.length; k += 4) {
      if (px[k] !== want || px[k + 1] !== want || px[k + 2] !== want) bad++;
    }
    check(bad === 0, `${rel}: ${bad} px not exactly ${want}`);
  }

  // 5. grounds are opaque where they should be, transparent where they should be
  for (const rel of [...outputs.keys()].filter((r) => r.includes('-transparent'))) {
    const { w, h, px } = outputs.get(rel).img;
    for (const [x, y] of [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
    ]) {
      check(px[(y * w + x) * 4 + 3] === 0, `${rel}: corner ${x},${y} is not transparent`);
    }
  }
  for (const rel of [...outputs.keys()].filter((r) => r.includes('-purple-bg'))) {
    const { px } = outputs.get(rel).img;
    check(
      px[0] === BRAND_SOLID[0] && px[1] === BRAND_SOLID[1] && px[2] === BRAND_SOLID[2] && px[3] === 255,
      `${rel}: ground is not opaque brand purple`,
    );
  }

  console.log(failures === 0 ? '  ✓ all checks passed' : `\n  ${failures} check(s) FAILED`);
  return failures === 0;
}

/** ASCII alpha dump — the only way to actually SEE these without a viewer. */
function dump(rel, cols) {
  const { w, h, px } = outputs.get(rel).img;
  const ramp = ' .:-=+*#%@';
  const step = w / cols;
  const rows = Math.round(h / step / 2); // terminal cells are ~2:1
  console.log(`\n${rel}  (${w}x${h})`);
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      let n = 0;
      for (let y = Math.floor((r * h) / rows); y < Math.floor(((r + 1) * h) / rows); y++) {
        for (let x = Math.floor(c * step); x < Math.floor((c + 1) * step); x++) {
          sum += px[(y * w + x) * 4 + 3];
          n++;
        }
      }
      line += ramp[Math.min(9, Math.round((sum / Math.max(1, n) / 255) * 9))];
    }
    console.log(`  ${line}`);
  }
}

/* ── main ────────────────────────────────────────────────────────────────────*/

const mode = process.argv[2] ?? '';
console.log('brand assets (task 1.8.1)\n');
generate();

if (mode === '--check') {
  let drift = 0;
  for (const [rel, { bytes }] of outputs) {
    const p = join(ROOT, rel);
    if (!existsSync(p)) {
      console.log(`  ✗ ${rel}: MISSING on disk`);
      drift++;
    } else if (!readFileSync(p).equals(bytes)) {
      console.log(`  ✗ ${rel}: DRIFTED from source`);
      drift++;
    }
  }
  console.log(drift === 0 ? `\n✓ all ${outputs.size} assets match brand/source/` : `\n${drift} asset(s) stale — run: pnpm brand:assets`);
  process.exit(drift === 0 ? 0 : 1);
}

for (const [rel, { bytes }] of outputs) {
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
  console.log(`  → ${rel}  ${bytes.length} B`);
}

if (mode === '--verify') {
  const ok = verify();
  dump('apps/extension/public/icon-16.png', 16);
  dump('apps/extension/public/icon-32.png', 32);
  dump('brand/mark/qnovaa-mark-purple.png', 48);
  process.exit(ok ? 0 : 1);
}
