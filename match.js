// Used by the page and the server, so both agree on what counts as the same item.
// "Lemons", "lemon" and "LEMON " match; so do "Milk 2 L" and "2L milk".
export function words(text) {
  const s = String(text ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "").replace(/[^\p{L}\p{N}.%]+/gu, " ").replace(/\.(?!\d)/g, " ")
    .replace(/(\d)\s+(kg|g|ml|l|lt|litre|litres)\b/g, "$1$2").replace(/(\d)(lt|litres?)\b/g, "$1l");
  return s.split(" ").filter(Boolean).map(w =>
    /^[a-z]{3,}oes$/.test(w) ? w.slice(0, -2) : /^[a-z]{2,}[a-rt-z]s$/.test(w) ? w.slice(0, -1) : w);
}
export const itemKey = (text) => words(text).sort().join(" ");
// "same" = the same item; "similar" = every word of the shorter name is in the longer one ("milk" and "oat milk")
export function compare(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return "";
  if ([...x].sort().join(" ") === [...y].sort().join(" ")) return "same";
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.every(w => l.includes(w)) ? "similar" : "";
}
