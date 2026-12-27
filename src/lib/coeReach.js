function normalizeLocationValue(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

function addLocationIndex(index, key, entry) {
  if (!key) return;
  const entries = index.get(key) || [];
  if (!entries.some((item) => item.key === entry.key)) entries.push(entry);
  index.set(key, entries);
}

function matchesReachLocation(location, log, prefix) {
  return (!normalizeLocationValue(log[`${prefix}_block`]) ||
      normalizeLocationValue(location.block) === normalizeLocationValue(log[`${prefix}_block`])) &&
    (!normalizeLocationValue(log[`${prefix}_cluster`]) ||
      normalizeLocationValue(location.cluster) === normalizeLocationValue(log[`${prefix}_cluster`])) &&
    (!normalizeLocationValue(log[`${prefix}_gp`]) ||
      normalizeLocationValue(location.gram_panchayat) === normalizeLocationValue(log[`${prefix}_gp`]));
}

function collectReachedLocations(gpsByName, schoolsByName, schoolsByUdise, logs, prefix) {
  const reachedGps = new Set();
  const reachedSchools = new Set();

  logs.forEach((log) => {
    if (!log[`${prefix}_process_id`]) return;

    const gpName = normalizeLocationValue(log[`${prefix}_gp`]);
    if (gpName) {
      const matches = (gpsByName.get(gpName) || [])
        .filter((gp) => matchesReachLocation(gp, log, prefix));
      if (matches.length === 1) reachedGps.add(matches[0].key);
    }

    let schoolName = normalizeLocationValue(log[`${prefix}_school_name`]);
    const udise = normalizeLocationValue(log[`${prefix}_udise`]);
    if (prefix === 'plan') {
      const unitMatch = String(log.plan_details || '').match(
        /^Unit:\s*(School|Gram Panchayat)\s+—\s*([^\r\n]*)/i
      );
      if (unitMatch?.[1].toLowerCase() === 'school' && !schoolName) {
        schoolName = normalizeLocationValue(unitMatch[2]);
      }
      if (unitMatch?.[1].toLowerCase() === 'gram panchayat' && !gpName) {
        const planGpName = normalizeLocationValue(unitMatch[2]);
        const matches = (gpsByName.get(planGpName) || [])
          .filter((gp) => matchesReachLocation(gp, log, prefix));
        if (matches.length === 1) reachedGps.add(matches[0].key);
      }
    }
    if (!schoolName && !udise) return;

    const schoolCandidates = udise
      ? schoolsByUdise.get(udise) || []
      : schoolsByName.get(schoolName) || [];
    const matches = schoolCandidates
      .filter((school) =>
        (!schoolName || normalizeLocationValue(school.name) === schoolName) &&
        matchesReachLocation(school, log, prefix)
      );
    if (matches.length !== 1) return;

    const reachedSchool = matches[0];
    reachedSchools.add(reachedSchool.key);
    if (reachedSchool.gpKey) reachedGps.add(reachedSchool.gpKey);
  });

  return { reachedGps, reachedSchools };
}

export function buildCoeReachSummary(locations, reachLogs, district) {
  const normalizedDistrict = normalizeLocationValue(district);
  const emptySummary = {
    hasDistrict: Boolean(normalizedDistrict),
    clusterCount: 0,
    gpTotal: 0,
    gpPlanned: 0,
    gpPlannedPercent: 0,
    gpReached: 0,
    gpPercent: 0,
    gpNotReached: [],
    schoolTotal: 0,
    schoolPlanned: 0,
    schoolPlannedPercent: 0,
    schoolReached: 0,
    schoolPercent: 0,
    schoolNotReached: []
  };
  if (!normalizedDistrict) return emptySummary;

  const coeLocations = locations.filter((location) =>
    normalizeLocationValue(location.district) === normalizedDistrict &&
    normalizeLocationValue(location.cluster_type) === 'coe'
  );
  const gps = new Map();
  const schools = new Map();
  const gpsByName = new Map();
  const schoolsByName = new Map();
  const schoolsByUdise = new Map();

  coeLocations.forEach((location) => {
    const districtName = String(location.district || '').trim();
    const blockName = String(location.block || '').trim();
    const clusterName = String(location.cluster || '').trim();
    const gpName = String(location.gram_panchayat || '').trim();
    const gpKey = [districtName, blockName, clusterName, gpName]
      .map(normalizeLocationValue)
      .join('|');

    if (gpName) {
      const gp = {
        key: gpKey,
        name: gpName,
        gram_panchayat: gpName,
        block: blockName,
        cluster: clusterName
      };
      gps.set(gpKey, gp);
      addLocationIndex(gpsByName, normalizeLocationValue(gpName), gp);
    }

    const schoolName = String(location.school_name || '').trim();
    if (!schoolName) return;

    const udise = normalizeLocationValue(location.udise_code);
    const schoolKey = udise
      ? `udise|${udise}|${normalizeLocationValue(schoolName)}`
      : `name|${gpKey}|${normalizeLocationValue(schoolName)}`;
    const school = {
      key: schoolKey,
      name: schoolName,
      udise,
      gpKey: gpName ? gpKey : '',
      gpName,
      gram_panchayat: gpName,
      block: blockName,
      cluster: clusterName
    };
    schools.set(schoolKey, school);
    addLocationIndex(schoolsByName, normalizeLocationValue(schoolName), school);
    addLocationIndex(schoolsByUdise, udise, school);
  });

  const planned = collectReachedLocations(
    gpsByName,
    schoolsByName,
    schoolsByUdise,
    reachLogs,
    'plan'
  );
  const actual = collectReachedLocations(
    gpsByName,
    schoolsByName,
    schoolsByUdise,
    reachLogs,
    'actual'
  );

  const gpList = [...gps.values()];
  const schoolList = [...schools.values()];
  const gpNotReached = gpList
    .filter((gp) => !actual.reachedGps.has(gp.key))
    .map((gp) => ({
      key: gp.key,
      label: [gp.name, gp.cluster].filter(Boolean).join(' — ')
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const schoolNotReached = schoolList
    .filter((school) => !actual.reachedSchools.has(school.key))
    .map((school) => ({
      key: school.key,
      label: [
        school.name,
        [school.gpName, school.cluster].filter(Boolean).join(' · ')
      ].filter(Boolean).join(' — ')
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return {
    hasDistrict: true,
    clusterCount: new Set(coeLocations.map((location) =>
      normalizeLocationValue(location.cluster)
    ).filter(Boolean)).size,
    gpTotal: gpList.length,
    gpPlanned: planned.reachedGps.size,
    gpPlannedPercent: gpList.length
      ? Math.round((planned.reachedGps.size / gpList.length) * 100)
      : 0,
    gpReached: actual.reachedGps.size,
    gpPercent: gpList.length
      ? Math.round((actual.reachedGps.size / gpList.length) * 100)
      : 0,
    gpNotReached,
    schoolTotal: schoolList.length,
    schoolPlanned: planned.reachedSchools.size,
    schoolPlannedPercent: schoolList.length
      ? Math.round((planned.reachedSchools.size / schoolList.length) * 100)
      : 0,
    schoolReached: actual.reachedSchools.size,
    schoolPercent: schoolList.length
      ? Math.round((actual.reachedSchools.size / schoolList.length) * 100)
      : 0,
    schoolNotReached
  };
}
