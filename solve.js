// Fast drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff on every case, computed with a V-array Myers
// search instead of jsdiff's linked path objects: lines are interned to
// integer ids (one fresh table per case, nothing carried between cases), the
// search keeps the furthest x reached on each diagonal in Int32Arrays (one
// array per edit depth, kept for the backtrack), and the edit script is
// recovered by walking those arrays backwards with the same tie-break the
// rule states (a deletion wins when deletion and insertion reach the same
// point; no diagonal is pruned; a move past either text's end is no
// candidate). The patch is then formatted by the same rule.
//
// Lines: a text is cut after every "\n" (the only separator; "\r" is part of
// its line) and a last line with no "\n" is a line too; two lines are equal
// only when they are the same code units, newline or its absence included.
// A line's id is twice its part's id, plus one when the line is the bare
// last line (no "\n"), so id equality is line equality: the part and the
// newline-or-its-absence both match.

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A diagonal no path reached at some depth. x is always >= -1, so -2 is free. */
const UNSET = -2;

/**
 * The runs of the edit script of the middle slices (old ids aOff..aOff+aLen-1
 * into new ids bOff..bOff+bLen-1): [{ kind, count }], in order.
 * V[d][j] is the furthest old index reached with d edits on diagonal
 * k = 2j - d, after following every run of equal lines; Vs keeps every
 * depth so the script can be walked back.
 */
function editRuns(A, aOff, aLen, B, bOff, bLen) {
  const kEnd = aLen - bLen;
  const Vs = [];
  // d = 0: the snake from (-1, -1) on diagonal 0.
  let x = -1;
  let y = -1;
  while (x + 1 < aLen && y + 1 < bLen && A[aOff + x + 1] === B[bOff + y + 1]) {
    x++;
    y++;
  }
  const v0 = new Int32Array(1);
  v0[0] = x;
  Vs.push(v0);
  if (x + 1 >= aLen && y + 1 >= bLen) return [];

  const maxEdit = aLen + bLen;
  let D = -1;
  let jEnd = -1;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const Vp = Vs[d - 1];
    const Vc = new Int32Array(d + 1);
    Vs[d] = Vc;
    for (let j = 0, k = -d; j <= d; j++, k += 2) {
      // Deletion's path is Vp[j-1] (diagonal k-1), insertion's is Vp[j] (k+1).
      const pv = j > 0 ? Vp[j - 1] : UNSET;
      const qv = j < d ? Vp[j] : UNSET;
      const canDel = pv !== UNSET && pv + 1 < aLen;
      const canIns = qv !== UNSET && qv - k < bLen;
      let nx;
      if (canDel && (!canIns || pv + 1 >= qv)) nx = pv + 1;
      else if (canIns) nx = qv;
      else {
        Vc[j] = UNSET;
        continue;
      }
      // Follow every run of lines equal in both as far as it goes.
      let ny = nx - k;
      while (nx + 1 < aLen && ny + 1 < bLen && A[aOff + nx + 1] === B[bOff + ny + 1]) {
        nx++;
        ny++;
      }
      Vc[j] = nx;
      // Only the end diagonal can reach both ends (nx = aLen-1 forces ny = bLen-1 there).
      if (k === kEnd && nx + 1 >= aLen) {
        D = d;
        jEnd = j;
        break outer;
      }
    }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk the script back from (D, 2*jEnd - D), merging runs of one kind.
  const rev = [];
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let j = jEnd;
  x = Vs[D][jEnd];
  let k = (j << 1) - D;
  for (let d = D; d >= 1; d--) {
    const Vp = Vs[d - 1];
    const pv = j > 0 ? Vp[j - 1] : UNSET;
    const qv = j < d ? Vp[j] : UNSET;
    const canDel = pv !== UNSET && pv + 1 < aLen;
    const canIns = qv !== UNSET && qv - k < bLen;
    // The same choice the forward search made at this (d, k).
    const del = canDel && (!canIns || pv + 1 >= qv);
    const x0 = del ? pv + 1 : qv;
    pushRev(KEEP, x - x0);
    pushRev(del ? DELETE : INSERT, 1);
    if (del) j -= 1;
    x = del ? pv : qv;
    k = (j << 1) - (d - 1);
  }
  pushRev(KEEP, x + 1);
  rev.reverse();
  return rev;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, part, bare) {
  return bare ? `${op}${part}\n%\n` : `${op}${part}\n`;
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }

  // Tokenize both texts and intern every line's part to an integer id (one
  // fresh table per case). A line's id is twice its part's id, plus one when
  // it is the bare last line (no "\n"), so two lines share an id exactly
  // when they are equal: same part, same newline-or-its-absence.
  const ids = new Map();
  const strs = [];
  const A = [];
  const B = [];
  const intern = (s) => {
    let id = ids.get(s);
    if (id === undefined) {
      id = strs.length;
      ids.set(s, id);
      strs.push(s);
    }
    return id;
  };
  const tokenize = (text, out) => {
    const parts = text.split('\n');
    const last = parts.length - 1;
    for (let i = 0; i < last; i++) out.push(intern(parts[i]) * 2);
    if (parts[last] !== '') out.push(intern(parts[last]) * 2 + 1);
  };
  tokenize(input.old, A);
  tokenize(input.new, B);
  const n = A.length;
  const m = B.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A, prefix, n - prefix - suffix, B, prefix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * 3) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, strs[A[at] >> 1], (A[at] & 1) === 1));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, strs[A[c.o + i] >> 1], (A[c.o + i] & 1) === 1));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, strs[B[c.p + i] >> 1], (B[c.p + i] & 1) === 1));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, strs[A[at] >> 1], (A[at] & 1) === 1));
  }
  return out.join('');
}
