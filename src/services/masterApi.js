const MASTER_API_URL = import.meta.env.VITE_MASTER_API_URL;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function readCache(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeColumnName(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeLocationRows(rows) {
  if (!Array.isArray(rows)) {
    throw new Error('Locations data must be an array');
  }

  const fields = {
    state: ['state', 'state name'],
    district: ['district', 'district name'],
    block: ['block', 'block name'],
    cluster: ['cluster', 'cluster name'],
    gram_panchayat: ['gram panchayat', 'gram panchayat name', 'gp/np'],
    school_name: ['school name', 'school'],
    udise_code: ['udise code', 'udise'],
    teacher_name: ["teachers' name", "teacher's name", 'teacher name', 'teachers name'],
    cluster_type: ['cluster type'],
    zone: ['zone']
  };

  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('Locations data contains an invalid row');
    }

    const normalized = { ...row };
    for (const [field, aliases] of Object.entries(fields)) {
      let value;
      for (const alias of aliases) {
        const aliasName = normalizeColumnName(alias);
        value = Object.entries(row).find(([key, cell]) =>
          normalizeColumnName(key) === aliasName &&
          cell !== null &&
          cell !== undefined &&
          String(cell).trim() !== ''
        )?.[1];
        if (value !== undefined) break;
      }
      if (value !== undefined) normalized[field] = String(value).trim();
    }
    return normalized;
  });
}

export async function fetchMetaData({ forceRefresh = false } = {}) {
  const cacheKey = 'iec_wc_meta_v1';
  if (!forceRefresh) {
    const cached = readCache(cacheKey);
    if (cached) return cached;
  }

  if (!MASTER_API_URL) {
    throw new Error('VITE_MASTER_API_URL missing in .env');
  }

  const res = await fetch(`${MASTER_API_URL}?type=meta`);
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || 'Failed to load master metadata');
  }

  writeCache(cacheKey, json.data);
  return json.data; // { team_members, work_master, holidays }
}

export async function fetchLocations(state = '', { forceRefresh = false } = {}) {
  const safeState = (state || '').trim();
  const cacheKey = `iec_wc_loc_v1_${safeState.toLowerCase() || 'all'}`;
  if (!forceRefresh) {
    const cached = readCache(cacheKey);
    if (cached) return normalizeLocationRows(cached);
  }

  const query = safeState
    ? `?type=locations&state=${encodeURIComponent(safeState)}`
    : '?type=locations';

  const res = await fetch(`${MASTER_API_URL}${query}`);
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || 'Failed to load locations');
  }

  const locations = normalizeLocationRows(json.data.locations || []);
  writeCache(cacheKey, locations);
  return locations;
}

export function clearMasterCache() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith('iec_wc_'))
    .forEach((k) => localStorage.removeItem(k));
}