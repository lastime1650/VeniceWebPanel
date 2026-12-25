// Photo interpretation, in Seoul metres. No interpolation along unobserved roads.
// Record a compact support group only after checking all the feet against HD
// sidewalks and both wall contacts against the current building tile.
type XZ = readonly [number, number];
export interface DistrictUtilitySite {
  readonly id: string;
  // Near and far concrete posts, followed by the shorter communications post.
  readonly posts: readonly [XZ, XZ, XZ];
  readonly eastContact: XZ;
  readonly westContact: XZ;
}

export const districtUtilitySites: readonly DistrictUtilitySite[] = [
  {
    // User image 1000022521, July 2025. Cross-check against the MOLIT
    // Eungam-ro 25 photo (7a53c2e5d7c25b72db) and HD C623AD060123.
    // The pole bases, wire heights and obscured terminations are estimates.
    id: 'eungam-331',
    posts: [[-17022.59, -10867.28], [-17025.06, -10847.45], [-17024.04, -10869.04]],
    eastContact: [-17001.1775, -10860.1985],
    westContact: [-17029.0819, -10870.3009],
  },
];

export interface DistrictUtilityRun {
  readonly id: string;
  // Three consecutive power posts and the separately observed drop opposite.
  readonly posts: readonly [XZ, XZ, XZ, XZ];
  readonly levels: readonly [number, number, number, number];
}

export const districtUtilityRuns: readonly DistrictUtilityRun[] = [
  {
    // Existing 2026-08-18 capture #66 on Seoreung-ro. Multiple bearings of
    // each foot were intersected with the HD sidewalk, not triangulated.
    id: 'seoreung-066',
    posts: [[-16868.67, -11364.10], [-16858.10, -11349.68], [-16853.45, -11343.01], [-16877.36, -11337.72]],
    levels: [13.13, 12.81, 12.58, 12.37],
  },
];
