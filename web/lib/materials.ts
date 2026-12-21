// Fixed order = fixed color slot (dataviz: never cycle categorical hues).
export const MATERIALS = [
  { key: "cardboard", name: "Cardboard", lo: "ກ່ອງເຈ້ຍ", en: "Cardboard", color: "var(--s-cardboard)" },
  { key: "plastic", name: "Plastic film", lo: "ພລາສຕິກຫໍ່", en: "Plastic wrap", color: "var(--s-plastic)" },
  { key: "tape", name: "Tape", lo: "ເທບກາວ", en: "Tape", color: "var(--s-tape)" },
] as const;
export type MaterialKey = (typeof MATERIALS)[number]["key"];

/** Same thresholds as the firmware, which refuses deposits at 95%. */
export const level = (fill: number | null) =>
  fill == null ? "grid" : fill >= 95 ? "critical" : fill >= 80 ? "warning" : "good";

export type Machine = {
  id?: number; code: string; location: string; online: boolean; last_seen: string | null;
  compartments: Record<MaterialKey, { fill: number | null; kg: number | null; closed: boolean }>;
};
