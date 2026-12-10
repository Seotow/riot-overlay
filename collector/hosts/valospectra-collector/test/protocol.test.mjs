// Kiểm tra phần dịch GEP → ingest trên bản build thật (app/*.js), không cần Electron hay Overwolf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const protocol = require(resolve(hostRoot, 'app/protocol.js'));
const { DataTypes, formatScoreboardData, formatKillfeedData, formatRosterData, parseVersionInfo } =
  protocol;

test('scoreboard: dấu cách trong tên, spike boolean, armor mới', () => {
  const out = formatScoreboardData({
    name: 'Seotoww #2013',
    player_id: 'abc',
    team: 0,
    character: 'Clay',
    alive: true,
    armor: 2,
    weapon: 'TX_Hud_Rifles_Volcano',
    ult_points: 4,
    ult_max: 8,
    spike: true,
    money: 3900,
    kills: 12,
    deaths: 5,
    assists: 3,
  });
  assert.equal(out.type, DataTypes.SCOREBOARD);
  assert.equal(out.data.name, 'Seotoww');
  assert.equal(out.data.tagline, '2013');
  assert.equal(out.data.hasSpike, true);
  assert.equal(out.data.initialArmor, 2);
});

test('scoreboard: bản GEP cũ dùng shield + spike chuỗi', () => {
  const out = formatScoreboardData({ name: 'A #1', shield: 1, spike: 'TX_Hud_Bomb_S' });
  assert.equal(out.data.initialArmor, 1);
  assert.equal(out.data.hasSpike, true);
});

test('killfeed: bỏ assist rỗng', () => {
  const out = formatKillfeedData({
    attacker: 'a',
    victim: 'v',
    weapon: 'TX_Hud_Volcano',
    headshot: false,
    assist1: 'x',
    assist2: '',
    assist3: undefined,
    assist4: '',
    is_victim_teammate: false,
  });
  assert.deepEqual(out.data.assists, ['x']);
  assert.equal(out.type, DataTypes.KILLFEED);
});

test('roster: vị trí lấy từ hậu tố key', () => {
  const out = formatRosterData({ name: 'B #22', team: 1, character: 'Wraith', player_id: 'p', locked: true, rank: 21 }, 'roster_7');
  assert.equal(out.data.position, 7);
  assert.equal(out.data.tagline, '22');
});

test('version_info: gói 0.0.0 nhận ra là gói rỗng', () => {
  const parsed = parseVersionInfo('{"local_version":"0.0.0","public_version":"0.0.0","is_updated":false}');
  assert.equal(parsed.public, '0.0.0');
  assert.equal(parsed.updated, false);
  assert.equal(parseVersionInfo('không phải json').public, null);
});
