// What changed between two texts, line by line, to read on a phone: only the changed lines and a little around them.
export type DiffRow = { kind: "same" | "add" | "del" | "gap"; text: string; n?: number };

const split = (t: string) => (t ? t.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n") : []);

export const diffRows = (before: string, after: string, around = 2): DiffRow[] => {
  const a = split(before), b = split(after);
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let end = 0;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(top, a.length - end), y = b.slice(top, b.length - end);
  const mid: DiffRow[] = [];
  let i = 0, j = 0;
  if (x.length * y.length <= 1_000_000) {
    // Longest common subsequence of the middle.
    const w = y.length + 1;
    const lcs = new Uint32Array((x.length + 1) * w);
    for (let p = x.length - 1; p >= 0; p--)
      for (let q = y.length - 1; q >= 0; q--)
        lcs[p * w + q] = x[p] === y[q] ? lcs[(p + 1) * w + q + 1] + 1 : Math.max(lcs[(p + 1) * w + q], lcs[p * w + q + 1]);
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) { mid.push({ kind: "same", text: y[j], n: top + j + 1 }); i++; j++; }
      else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) mid.push({ kind: "del", text: x[i++] });
      else { mid.push({ kind: "add", text: y[j], n: top + j + 1 }); j++; }
    }
  }
  for (; i < x.length; i++) mid.push({ kind: "del", text: x[i] });
  for (; j < y.length; j++) mid.push({ kind: "add", text: y[j], n: top + j + 1 });
  const all: DiffRow[] = [
    ...b.slice(0, top).map((text, k): DiffRow => ({ kind: "same", text, n: k + 1 })), ...mid,
    ...b.slice(b.length - end).map((text, k): DiffRow => ({ kind: "same", text, n: b.length - end + k + 1 })),
  ];
  const keep = new Uint8Array(all.length);
  all.forEach((r, k) => { if (r.kind !== "same") keep.fill(1, Math.max(0, k - around), k + around + 1); });
  const out: DiffRow[] = [];
  all.forEach((r, k) => {
    if (keep[k]) out.push(r);
    else if (out.length && out[out.length - 1].kind !== "gap") out.push({ kind: "gap", text: "" });
  });
  if (out.length && out[out.length - 1].kind === "gap") out.pop();
  return out;
};
