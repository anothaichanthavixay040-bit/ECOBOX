// Fixed order = fixed color slot (dataviz: never cycle categorical hues).
export const MATERIALS = [
  { key: "aluminium_can", name: "Aluminium can", lo: "ກະປ໋ອງອາລູມີນຽມ", en: "Aluminium can", color: "var(--s-aluminium-can)" },
  { key: "plastic_bottle", name: "Plastic bottle", lo: "ຂວດພລາສຕິກ", en: "Plastic bottle", color: "var(--s-plastic-bottle)" },
] as const;
export type MaterialKey = (typeof MATERIALS)[number]["key"];

/** Same thresholds as the firmware, which refuses deposits at 95%. */
export const level = (fill: number | null) =>
  fill == null ? "grid" : fill >= 95 ? "critical" : fill >= 80 ? "warning" : "good";

export type Machine = {
  id?: number; code: string; location: string; latitude: number | null; longitude: number | null;
  online: boolean; last_seen: string | null;
  compartments: Record<MaterialKey, { fill: number | null; kg: number | null; closed: boolean }>;
};
