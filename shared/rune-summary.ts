import baseline from "./generated/rune-paths.json";
import { liveCatalog, liveRune } from "./live-assets";
type RunePaths = Record<string, { treeId: number; keystone: boolean }>;
let data: { version: string; paths: RunePaths } = baseline;
let paths: RunePaths = data.paths;
/** Swaps in the rune paths downloaded with the runtime catalog; malformed input is ignored. */
export function applyRunePaths(next: unknown): boolean {
  const n = next as { version?: unknown; paths?: unknown } | null;
  if (
    !n ||
    typeof n.version !== "string" ||
    !n.paths ||
    typeof n.paths !== "object" ||
    Array.isArray(n.paths)
  )
    return false;
  data = { version: n.version, paths: n.paths as RunePaths };
  paths = data.paths;
  return true;
}
/** LB order verified in capture: 4 primary, 2 secondary, 3 stat shards.
 * Resolve only known metadata IDs; ambiguous/missing paths remain unavailable. */
export function runeSummary(
  perks: number[] | null | undefined,
  keystoneId: number | null | undefined,
) {
  if (data.version !== liveCatalog.version) return { keystone: undefined, secondary: undefined };
  const key =
    keystoneId != null && paths[keystoneId]?.keystone
      ? keystoneId
      : perks?.slice(0, 4).find((id) => paths[id]?.keystone);
  const primary = key == null ? undefined : paths[key]?.treeId;
  const secondaryIds = perks?.slice(4, 6) ?? [];
  const treeIds = secondaryIds.map((id) => paths[id]?.treeId);
  const secondary =
    primary != null &&
    treeIds.length === 2 &&
    treeIds[0] != null &&
    treeIds[0] === treeIds[1] &&
    treeIds[0] !== primary
      ? liveRune(treeIds[0])
      : undefined;
  return { keystone: liveRune(key), secondary };
}
