import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const statsDir = path.resolve('stats');
const outputPath = path.resolve('data/players.json');
const UUID_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/i;
const FOOD_ITEMS = new Set([
  'minecraft:apple', 'minecraft:baked_potato', 'minecraft:beef', 'minecraft:beetroot',
  'minecraft:beetroot_soup', 'minecraft:bread', 'minecraft:carrot', 'minecraft:cake',
  'minecraft:chicken', 'minecraft:chorus_fruit', 'minecraft:cod', 'minecraft:cooked_beef',
  'minecraft:cooked_chicken', 'minecraft:cooked_cod', 'minecraft:cooked_mutton',
  'minecraft:cooked_porkchop', 'minecraft:cooked_rabbit', 'minecraft:cooked_salmon',
  'minecraft:cookie', 'minecraft:dried_kelp', 'minecraft:enchanted_golden_apple',
  'minecraft:glow_berries', 'minecraft:golden_apple', 'minecraft:golden_carrot',
  'minecraft:honey_bottle', 'minecraft:melon_slice', 'minecraft:mushroom_stew',
  'minecraft:mutton', 'minecraft:porkchop', 'minecraft:potato', 'minecraft:pumpkin_pie',
  'minecraft:rabbit', 'minecraft:rabbit_stew', 'minecraft:rotten_flesh',
  'minecraft:spider_eye', 'minecraft:suspicious_stew', 'minecraft:sweet_berries',
  'minecraft:tropical_fish', 'minecraft:pufferfish', 'minecraft:salmon',
]);

function normalizedUuid(value) {
  return String(value ?? '').replaceAll('-', '').toLowerCase();
}

function numericEntries(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).filter(([, count]) => Number.isFinite(Number(count)));
}

function sumStats(stats, category, includeKey = () => true) {
  return numericEntries(stats?.[category])
    .filter(([key]) => includeKey(key))
    .reduce((total, [, count]) => total + Number(count), 0);
}

function firstStat(stats, keys) {
  for (const key of keys) {
    const value = Number(stats?.['minecraft:custom']?.[key]);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`Ungültige JSON-Datei ${path.basename(filePath)}: ${error.message}`);
  }
}

const namesByUuid = new Map();
const userCache = await readJson(path.join(statsDir, 'usercache.json'), []);
if (Array.isArray(userCache)) {
  for (const user of userCache) {
    if (user?.uuid && user?.name) namesByUuid.set(normalizedUuid(user.uuid), user.name);
  }
}

let directoryEntries = [];
try {
  directoryEntries = await readdir(statsDir, { withFileTypes: true });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const files = directoryEntries
  .filter((entry) => entry.isFile() && UUID_FILE.test(entry.name))
  .map((entry) => entry.name)
  .sort();

const players = [];
for (const fileName of files) {
  const [, uuid] = fileName.match(UUID_FILE);
  const document = await readJson(path.join(statsDir, fileName), {});
  const stats = document?.stats ?? {};
  const custom = stats['minecraft:custom'] ?? {};
  const uuidKey = normalizedUuid(uuid);
  const movedCm = [
    'minecraft:walk_one_cm', 'minecraft:sprint_one_cm', 'minecraft:crouch_one_cm',
    'minecraft:swim_one_cm', 'minecraft:climb_one_cm', 'minecraft:fly_one_cm',
    'minecraft:fall_one_cm', 'minecraft:walk_under_water_one_cm',
    'minecraft:walk_on_water_one_cm', 'minecraft:boat_one_cm', 'minecraft:minecart_one_cm',
    'minecraft:horse_one_cm', 'minecraft:pig_one_cm', 'minecraft:strider_one_cm',
    'minecraft:aviate_one_cm', 'minecraft:happy_ghast_one_cm',
  ].reduce((total, key) => total + (Number(custom[key]) || 0), 0);

  players.push({
    uuid,
    name: namesByUuid.get(uuidKey) ?? uuid,
    // Vanilla stats files do not contain a reliable current online/offline value.
    status: 'unknown',
    mobsKilled: sumStats(stats, 'minecraft:killed'),
    deaths: firstStat(stats, ['minecraft:deaths']),
    playTimeSeconds: Math.floor((Number(custom['minecraft:play_time']) || 0) / 20),
    animalsBred: firstStat(stats, ['minecraft:animals_bred']),
    diamondsMined: sumStats(stats, 'minecraft:mined', (key) =>
      key === 'minecraft:diamond_ore' || key === 'minecraft:deepslate_diamond_ore'),
    mealsEaten: sumStats(stats, 'minecraft:used', (key) => FOOD_ITEMS.has(key)),
    // Vanilla exposes item-use counts, not a dedicated placed-block total.
    // This is a useful estimate, but can include non-block item uses.
    blocksPlaced: sumStats(stats, 'minecraft:used'),
    blocksMined: sumStats(stats, 'minecraft:mined'),
    distanceBlocks: Math.round(movedCm / 100),
  });
}

players.sort((a, b) => a.name.localeCompare(b.name, 'de'));
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({ players }, null, 2)}\n`, 'utf8');
console.log(`data/players.json erstellt: ${players.length} Spieler.`);
