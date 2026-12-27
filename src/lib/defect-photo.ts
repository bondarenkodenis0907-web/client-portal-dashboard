export const photoInputLimit = 2 * 1024 * 1024;
export const photoStoredLimit = 256 * 1024;
export const photoMaxSide = 1600;
export const photoPhases = ["before", "after"] as const;
export type PhotoPhase = (typeof photoPhases)[number];
export type DefectPhoto = {
  phase: string;
  slot: number;
  uploaded_at: string;
  uploader_id: string;
  sha256: string;
};
export function photoPath(requestId: string, phase: string, slot: number) {
  return `/api/defects/${requestId}/photos/${phase}/${slot}`;
}
