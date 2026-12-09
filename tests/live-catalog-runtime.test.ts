import test from "node:test";
import assert from "node:assert/strict";
import {
  applyLiveCatalog,
  liveCatalog,
  liveChampion,
  resolveChampion,
} from "../shared/live-assets";
import { applyRunePaths, runeSummary } from "../shared/rune-summary";

const downloaded = {
  version: "99.1.1",
  locale: "en_US",
  source: "https://ddragon.leagueoflegends.com",
  champions: {
    "9001": {
      id: "Newchamp",
      key: 9001,
      name: "New Champ",
      icon: "/ddragon/99.1.1/champion/Newchamp.png",
    },
  },
  items: {},
  spells: {},
  runes: {
    "8000": { id: 8000, name: "Precision", icon: "/ddragon/99.1.1/rune/8000.png" },
    "8005": { id: 8005, name: "Press the Attack", icon: "/ddragon/99.1.1/rune/8005.png" },
  },
};

test("a malformed downloaded catalog keeps the committed baseline", () => {
  const before = liveCatalog.version;
  assert.equal(applyLiveCatalog(null), false);
  assert.equal(applyLiveCatalog({ ...downloaded, version: "latest" }), false);
  assert.equal(applyLiveCatalog({ ...downloaded, champions: {} }), false);
  assert.equal(applyLiveCatalog({ ...downloaded, items: [] }), false);
  assert.equal(liveCatalog.version, before);
});

test("the downloaded catalog replaces the baseline in place, lookups included", () => {
  const reference = liveCatalog;
  assert.equal(applyLiveCatalog(downloaded), true);
  assert.equal(liveCatalog, reference);
  assert.equal(liveCatalog.version, "99.1.1");
  assert.equal(liveChampion(9001)?.name, "New Champ");
  assert.deepEqual(resolveChampion({ championName: "new champ" }), {
    id: 9001,
    via: "display-name",
  });
  // Runes resolve only once the rune paths of the same patch are loaded.
  assert.equal(runeSummary([8005], 8005).keystone, undefined);
  assert.equal(
    applyRunePaths({ version: "99.1.1", paths: { "8005": { treeId: 8000, keystone: true } } }),
    true,
  );
  assert.equal(runeSummary([8005], 8005).keystone?.name, "Press the Attack");
});
