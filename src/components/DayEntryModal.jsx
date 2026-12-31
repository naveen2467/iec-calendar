import { useMemo, useState } from 'react';
import { X, Plus, Trash2, Save, Info, Calendar as CalIcon } from 'lucide-react';
import { saveDailyLog, saveDailyLogs, deleteDailyLog } from '../services/logsApi';
import { fetchMonthlyPlanStatus } from '../services/monthlyPlanApi';
import { isPrimaryProcessType } from '../lib/processRules';

const REACH_UNITS_BY_PROCESS = {
  SV: 'School, Teacher',
  CS: 'School, Teacher',
  TC: 'Cluster',
  GESC: 'Gram Panchayat',
  BPM: 'Block',
  DPM: 'District',
  BEC: 'Block',
  DEC: 'District',
  SGS: 'School',
  ATC: 'Cluster',
  ICM: 'Block',
  SMCA: 'School',
  ZPRM: 'Zone',
  VLW: 'Block',
  DPRM: 'District',
  SMC: 'School',
  SMCOS: 'School',
  SMCOL: 'District, Block, Cluster, Gram Panchayat',
  SLC: 'State',
  OTH: 'District, Block, Cluster, Gram Panchayat'
};

const REACH_UNIT_OVERRIDES = {
  SV: 'School, Teacher',
  CS: 'School, Teacher'
};

function uniqueSorted(arr) {
  return [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function normalizeReachUnitLevel(level) {
  const normalized = String(level || '').trim().toLowerCase();
  if (['', 'na', 'n/a', 'none', '-'].includes(normalized)) return '';
  if (normalized === 'gp') return 'Gram Panchayat';
  return normalized.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function getReachUnitLevels(reachUnit, processId, processName) {
  const processKey = String(processId || '').trim().toUpperCase();
  const normalizedProcessName = String(processName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
  const masterUnitLevels = Array.isArray(reachUnit)
    ? reachUnit
    : String(reachUnit || '').split(',');
  const normalizedMasterUnits = masterUnitLevels.map(normalizeReachUnitLevel).filter(Boolean);
  const nameOverride = normalizedProcessName === 'district education standing committee meeting'
    ? ['District']
    : normalizedProcessName === 'block level gp sec vlws meeting'
      ? ['Block']
    : null;
  const configuredUnits = nameOverride || (REACH_UNIT_OVERRIDES[processKey]
    ? String(REACH_UNIT_OVERRIDES[processKey]).split(',')
    : normalizedMasterUnits.length
      ? normalizedMasterUnits
      : String(REACH_UNITS_BY_PROCESS[processKey] || '').split(','));
  return [...new Set(configuredUnits.map(normalizeReachUnitLevel).filter(Boolean))];
}

function parsePlanUnit(details) {
  const match = String(details || '').match(/^Unit: (.+?) — ([^\r\n]*)(?:\r?\n|$)/);
  return match ? { level: match[1], value: match[2] } : { level: '', value: '' };
}

function parseWorkPlanDetails(details) {
  const text = String(details || '');
  const marker = '\nWork Plan Details: ';
  const markerIndex = text.indexOf(marker);
  if (markerIndex >= 0) return text.slice(markerIndex + marker.length);
  return text.startsWith('Unit: ') ? '' : text;
}

function getPlanSummaryDetails(log) {
  const unit = parsePlanUnit(log?.plan_details);
  const level = unit.level ||
    (log?.plan_school_name ? 'School'
      : log?.plan_gp ? 'Gram Panchayat'
        : log?.plan_cluster ? 'Cluster'
          : log?.plan_block ? 'Block' : '');
  const value = unit.value ||
    log?.plan_school_name ||
    log?.plan_gp ||
    log?.plan_cluster ||
    log?.plan_block ||
    '';
  return {
    unitLabel: level && value ? `${level}: ${value}` : '',
    details: parseWorkPlanDetails(log?.plan_details)
  };
}

function getActualDetailsFromPlan(details) {
  const plannedUnit = parsePlanUnit(details);
  const workDetails = parseWorkPlanDetails(details);
  const unitIsInHierarchy = ['Block', 'Cluster', 'Gram Panchayat', 'School'].includes(
    plannedUnit.level
  );
  const unitDescription = plannedUnit.level && !unitIsInHierarchy
    ? `Unit: ${plannedUnit.level} — ${plannedUnit.value}`
    : '';
  return [unitDescription, workDetails].filter(Boolean).join('\n');
}

function findLocationForPlan(locations, plan) {
  const plannedUnit = parsePlanUnit(plan.plan_details);
  const unitFieldByLevel = {
    district: 'district',
    block: 'block',
    cluster: 'cluster',
    'gram panchayat': 'gram_panchayat',
    school: 'school_name'
  };
  const filters = [
    ['district', plan.district],
    ['udise_code', plan.plan_udise],
    ['school_name', plan.plan_school_name],
    ['gram_panchayat', plan.plan_gp],
    ['cluster', plan.plan_cluster],
    ['block', plan.plan_block]
  ];
  const unitField = unitFieldByLevel[plannedUnit.level.toLowerCase()];
  if (unitField && plannedUnit.value &&
    !filters.some(([field, value]) => field === unitField && value)) {
    filters.unshift([unitField, plannedUnit.value]);
  }
  const activeFilters = filters.filter(([, value]) => value);
  if (!activeFilters.length) return null;
  const normalized = (value) => String(value || '').trim().toLowerCase();
  return locations.find((location) => activeFilters.every(([field, value]) =>
    normalized(location[field]) === normalized(value)
  )) || null;
}

function getPlanLocationHierarchy(locations, plan) {
  const plannedUnit = parsePlanUnit(plan.plan_details);
  const level = plannedUnit.level.toLowerCase() ||
    (plan.plan_school_name ? 'school'
      : plan.plan_gp ? 'gram panchayat'
        : plan.plan_cluster ? 'cluster'
          : plan.plan_block ? 'block' : '');
  const unitValue = plannedUnit.value ||
    (level === 'school' ? plan.plan_school_name
      : level === 'gram panchayat' ? plan.plan_gp
        : level === 'cluster' ? plan.plan_cluster
          : level === 'block' ? plan.plan_block : '');
  const linkedLocation = findLocationForPlan(locations, plan);
  const isBelowBlock = ['cluster', 'gram panchayat', 'school'].includes(level);
  const isBelowCluster = ['gram panchayat', 'school'].includes(level);
  return {
    district: linkedLocation?.district || '',
    block: plan.plan_block || (isBelowBlock ? linkedLocation?.block : '') || '',
    cluster: plan.plan_cluster ||
      (level === 'cluster' ? unitValue : isBelowCluster ? linkedLocation?.cluster : '') ||
      '',
    gramPanchayat: plan.plan_gp ||
      (level === 'gram panchayat' ? unitValue : level === 'school' ? linkedLocation?.gram_panchayat : '') ||
      '',
    school: plan.plan_school_name || (level === 'school' ? unitValue : '') || '',
    udise: plan.plan_udise || (level === 'school' ? linkedLocation?.udise_code : '') || ''
  };
}

function formatPlanUnit(level, value, workPlanDetails = '') {
  const unitDetails = `Unit: ${level} — ${value}`;
  return workPlanDetails
    ? `${unitDetails}\nWork Plan Details: ${workPlanDetails}`
    : unitDetails;
}

function emptySlotState(existing, defaultDistrict = '') {
  return {
    plan_process_id: existing?.plan_process_id || '',
    plan_block: existing?.plan_block || '',
    plan_cluster: existing?.plan_cluster || '',
    plan_gp: existing?.plan_gp || '',
    plan_school_name: existing?.plan_school_name || '',
    plan_udise: existing?.plan_udise || '',
    plan_details: existing?.plan_details || '',

    actual_process_id: existing?.actual_process_id || '',
    actual_block: existing?.actual_block || '',
    actual_cluster: existing?.actual_cluster || '',
    actual_gp: existing?.actual_gp || '',
    actual_school_name: existing?.actual_school_name || '',
    actual_udise: existing?.actual_udise || '',
    actual_details: existing?.actual_details || '',

    remarks: existing?.remarks || '',
    district_filter: existing?.district || defaultDistrict || ''
  };
}

function prefillActualLocationFromPlan(form, existing, locations) {
  if (!existing?.plan_process_id) return form;
  const hierarchy = getPlanLocationHierarchy(locations, existing);
  return {
    ...form,
    district_filter: hierarchy.district || form.district_filter,
    actual_block: form.actual_block || hierarchy.block,
    actual_cluster: form.actual_cluster || hierarchy.cluster,
    actual_gp: form.actual_gp || hierarchy.gramPanchayat,
    actual_school_name: form.actual_school_name || hierarchy.school,
    actual_udise: form.actual_udise || hierarchy.udise,
    actual_details: form.actual_details || getActualDetailsFromPlan(existing.plan_details)
  };
}

function LocationSelectors({ prefix, form, setForm, locations, user }) {
  const isLockedDistrict = user.role === 'DC' && Boolean(user.district);

  const districts = useMemo(
    () => uniqueSorted(locations.map((l) => l.district)),
    [locations]
  );

  const activeDistrict = isLockedDistrict ? user.district : form.district_filter;

  const byDistrict = useMemo(
    () =>
      activeDistrict
        ? locations.filter((l) => l.district.toLowerCase() === activeDistrict.toLowerCase())
        : locations,
    [locations, activeDistrict]
  );

  const blockVal = form[`${prefix}_block`];
  const clusterVal = form[`${prefix}_cluster`];
  const gpVal = form[`${prefix}_gp`];
  const schoolVal = form[`${prefix}_school_name`];

  const blocks = useMemo(() => uniqueSorted(byDistrict.map((l) => l.block)), [byDistrict]);

  const clusters = useMemo(() => {
    const filtered = blockVal ? byDistrict.filter((l) => l.block === blockVal) : byDistrict;
    return uniqueSorted(filtered.map((l) => l.cluster));
  }, [byDistrict, blockVal]);

  const gps = useMemo(() => {
    const filtered = byDistrict.filter(
      (l) => (!blockVal || l.block === blockVal) && (!clusterVal || l.cluster === clusterVal)
    );
    return uniqueSorted(filtered.map((l) => l.gram_panchayat));
  }, [byDistrict, blockVal, clusterVal]);

  const schools = useMemo(() => {
    return byDistrict.filter(
      (l) =>
        (!blockVal || l.block === blockVal) &&
        (!clusterVal || l.cluster === clusterVal) &&
        (!gpVal || l.gram_panchayat === gpVal)
    );
  }, [byDistrict, blockVal, clusterVal, gpVal]);

  const handleField = (field, val) => {
    setForm((prev) => {
      const next = { ...prev, [field]: val };
      if (field === `${prefix}_block`) {
        next[`${prefix}_cluster`] = '';
        next[`${prefix}_gp`] = '';
        next[`${prefix}_school_name`] = '';
        next[`${prefix}_udise`] = '';
      } else if (field === `${prefix}_cluster`) {
        next[`${prefix}_gp`] = '';
        next[`${prefix}_school_name`] = '';
        next[`${prefix}_udise`] = '';
      } else if (field === `${prefix}_gp`) {
        next[`${prefix}_school_name`] = '';
        next[`${prefix}_udise`] = '';
      }
      return next;
    });
  };

  const handleSchoolChange = (schoolName) => {
    const found = schools.find((s) => s.school_name === schoolName);
    setForm((prev) => ({
      ...prev,
      [`${prefix}_school_name`]: schoolName,
      [`${prefix}_udise`]: found?.udise_code || ''
    }));
  };

  if (locations.length === 0) {
    return (
      <p className="text-[11px] text-slate-400">
        School hierarchy is not available for this state in the Locations sheet.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
      {!isLockedDistrict && districts.length > 0 && (
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-medium text-slate-600 mb-1">District</label>
          <select
            value={form.district_filter}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                district_filter: e.target.value,
                [`${prefix}_block`]: '',
                [`${prefix}_cluster`]: '',
                [`${prefix}_gp`]: '',
                [`${prefix}_school_name`]: '',
                [`${prefix}_udise`]: ''
              }))
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="">-- All Districts --</option>
            {districts.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label className="block text-[11px] font-medium text-slate-600 mb-1">Block</label>
        <select
          value={blockVal}
          onChange={(e) => handleField(`${prefix}_block`, e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
        >
          <option value="">-- Select Block --</option>
          {blocks.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-600 mb-1">Cluster</label>
        <select
          value={clusterVal}
          onChange={(e) => handleField(`${prefix}_cluster`, e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
        >
          <option value="">-- Select Cluster --</option>
          {clusters.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-600 mb-1">Gram Panchayat</label>
        <select
          value={gpVal}
          onChange={(e) => handleField(`${prefix}_gp`, e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
        >
          <option value="">-- Select GP --</option>
          {gps.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-600 mb-1">School</label>
        <select
          value={schoolVal}
          onChange={(e) => handleSchoolChange(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
        >
          <option value="">-- Select School --</option>
          {schools.map((s, idx) => (
            <option key={`${s.udise_code}-${idx}`} value={s.school_name}>
              {s.school_name} {s.udise_code ? `(${s.udise_code})` : ''}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export default function DayEntryModal({
  dateStr,
  holidayName,
  existingLogs = [],
  workMaster = [],
  locations = [],
  user,
  quarterPlanProcess = null,
  allowEditingPlannedRecord = false,
  isMonthlyPlanMode = false,
  monthlyPlanLocked = false,
  readOnly = false,
  isImplementationEditable = false,
  onClose,
  onSaved
}) {
  const slot1Existing = existingLogs.find((l) => Number(l.slot) === 1);
  const slot2Existing = existingLogs.find((l) => Number(l.slot) === 2);
  const scheduledSlot = existingLogs.find((log) => log.plan_process_id);
  const isPlanningLocked = !quarterPlanProcess && (
    monthlyPlanLocked ||
    (Boolean(scheduledSlot) && !allowEditingPlannedRecord)
  );

  const matchingPlanSlot = quarterPlanProcess
    ? Number(existingLogs.find((log) =>
      log.plan_process_id === quarterPlanProcess.process_id
    )?.slot) || null
    : null;
  const availablePlanSlot = quarterPlanProcess
    ? [1, 2].find((slot) => !existingLogs.some((log) =>
      Number(log.slot) === slot && log.plan_process_id
    ))
    : null;
  const quarterPlanSlot = matchingPlanSlot || availablePlanSlot || 1;
  const [activeSlot, setActiveSlot] = useState(
    matchingPlanSlot || availablePlanSlot || Number(scheduledSlot?.slot) ||
      (slot1Existing?.actual_process_id ? 1 : slot2Existing?.actual_process_id ? 2 : 1)
  );
  const [hasSlot2, setHasSlot2] = useState(
    Boolean(slot2Existing || (quarterPlanProcess &&
      (matchingPlanSlot === 2 || availablePlanSlot === 2)))
  );
  const initialSlotLog = activeSlot === 1 ? slot1Existing : slot2Existing;
  const [mode, setMode] = useState(
    readOnly
      ? 'plan'
      : isPlanningLocked || (isImplementationEditable && initialSlotLog?.actual_process_id)
      ? 'actual'
      : 'plan'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [slot1Form, setSlot1Form] = useState(() => {
    const form = emptySlotState(slot1Existing, user.district);
    if (quarterPlanProcess && quarterPlanSlot === 1 &&
      (!slot1Existing?.plan_process_id ||
        slot1Existing.plan_process_id === quarterPlanProcess.process_id)) {
      form.plan_process_id = quarterPlanProcess.process_id;
    }
    return isPlanningLocked
      ? prefillActualLocationFromPlan(form, slot1Existing, locations)
      : form;
  });
  const [slot2Form, setSlot2Form] = useState(() => {
    const form = emptySlotState(slot2Existing, user.district);
    if (quarterPlanProcess && quarterPlanSlot === 2 &&
      (!slot2Existing?.plan_process_id ||
        slot2Existing.plan_process_id === quarterPlanProcess.process_id)) {
      form.plan_process_id = quarterPlanProcess.process_id;
    }
    return isPlanningLocked
      ? prefillActualLocationFromPlan(form, slot2Existing, locations)
      : form;
  });

  const currentForm = activeSlot === 1 ? slot1Form : slot2Form;
  const setCurrentForm = activeSlot === 1 ? setSlot1Form : setSlot2Form;
  const activeSlotExisting = activeSlot === 1 ? slot1Existing : slot2Existing;
  const isQuarterPlanSlot = Boolean(
    quarterPlanProcess && mode === 'plan' && activeSlot === quarterPlanSlot
  );

  const findWork = (id) => workMaster.find((w) => w.process_id === id);
  const readOnlyUnit = parsePlanUnit(activeSlotExisting?.plan_details);
  const readOnlyUnitLevel = readOnlyUnit.level ||
    (activeSlotExisting?.plan_school_name ? 'School'
      : activeSlotExisting?.plan_gp ? 'Gram Panchayat'
        : activeSlotExisting?.plan_cluster ? 'Cluster'
          : activeSlotExisting?.plan_block ? 'Block' : '');
  const readOnlyUnitValue = readOnlyUnit.value ||
    activeSlotExisting?.plan_school_name ||
    activeSlotExisting?.plan_gp ||
    activeSlotExisting?.plan_cluster ||
    activeSlotExisting?.plan_block ||
    '';
  const readOnlyPlanDetails = parseWorkPlanDetails(activeSlotExisting?.plan_details);
  const readOnlyActualUnit = parsePlanUnit(activeSlotExisting?.actual_details);
  const readOnlyActualUnitLevel = readOnlyActualUnit.level ||
    (activeSlotExisting?.actual_school_name ? 'School'
      : activeSlotExisting?.actual_gp ? 'Gram Panchayat'
        : activeSlotExisting?.actual_cluster ? 'Cluster'
          : activeSlotExisting?.actual_block ? 'Block' : '');
  const readOnlyActualUnitValue = readOnlyActualUnit.value ||
    activeSlotExisting?.actual_school_name ||
    activeSlotExisting?.actual_gp ||
    activeSlotExisting?.actual_cluster ||
    activeSlotExisting?.actual_block ||
    '';
  const readOnlyActualDetails = parseWorkPlanDetails(activeSlotExisting?.actual_details);
  const planProcessId = isQuarterPlanSlot
    ? quarterPlanProcess.process_id
    : currentForm.plan_process_id;
  const planWorkForMapping = mode === 'plan'
    ? findWork(planProcessId) || (isQuarterPlanSlot ? quarterPlanProcess : null)
    : null;
  const actualWorkForMapping = mode === 'actual'
    ? findWork(currentForm.actual_process_id)
    : null;
  const unitWorkForMapping = mode === 'plan' ? planWorkForMapping : actualWorkForMapping;
  const isPrimaryUnitProcess = isPrimaryProcessType(unitWorkForMapping?.process_type);
  const reachUnitLevels = useMemo(
    () => isPrimaryUnitProcess
      ? getReachUnitLevels(
        unitWorkForMapping?.reach_unit,
        unitWorkForMapping?.process_id,
        unitWorkForMapping?.process_name
      )
      : [],
    [isPrimaryUnitProcess, unitWorkForMapping]
  );
  const isMappedPlanSlot = Boolean(
    mode === 'plan' &&
    isPrimaryUnitProcess &&
    planWorkForMapping &&
    (isQuarterPlanSlot || isMonthlyPlanMode || reachUnitLevels.length > 0)
  );
  const isMappedActualSlot = Boolean(
    mode === 'actual' && isPrimaryUnitProcess && actualWorkForMapping
  );
  const isMappedUnitSlot = isMappedPlanSlot || isMappedActualSlot;
  const isSecondaryPlanProcess = Boolean(mode === 'plan' && planWorkForMapping && !isPrimaryUnitProcess);
  const isRequiredPlanUnit = isMappedPlanSlot &&
    (Boolean(quarterPlanProcess) || isMonthlyPlanMode || activeSlot === 1);
  const unitPrefix = mode === 'actual' ? 'actual' : 'plan';
  const unitDetails = currentForm[`${unitPrefix}_details`];
  const unitClusterValue = currentForm[`${unitPrefix}_cluster`];
  const savedUnit = parsePlanUnit(unitDetails);
  const legacyUnitValues = {
    School: currentForm[`${unitPrefix}_school_name`],
    'Gram Panchayat': currentForm[`${unitPrefix}_gp`],
    Cluster: currentForm[`${unitPrefix}_cluster`],
    Block: currentForm[`${unitPrefix}_block`],
    District: mode === 'actual' ? currentForm.district_filter : '',
    State: mode === 'actual' ? user.state : ''
  };
  const legacyUnitLevel = (mode === 'actual'
    ? ['School', 'Gram Panchayat', 'Cluster', 'Block', 'District', 'State']
    : ['School', 'Gram Panchayat', 'Cluster', 'Block']).find(
    (level) => reachUnitLevels.includes(level) && legacyUnitValues[level]
  );
  const selectedUnitLevel = reachUnitLevels.includes(savedUnit.level)
    ? savedUnit.level
    : legacyUnitLevel || reachUnitLevels[0] || '';
  const selectedUnitValue = savedUnit.value ||
    legacyUnitValues[selectedUnitLevel] ||
    (['Teacher', 'Zone'].includes(selectedUnitLevel) ? savedUnit.value : '');
  const hasUnitSelection = Boolean(
    selectedUnitValue.trim() || unitClusterValue.trim()
  );
  const needsUnitCluster = ['school', 'gram panchayat'].includes(selectedUnitLevel.toLowerCase());
  const isDistrictRestricted = user.role === 'DC' && Boolean(user.district);
  const unitLocations = useMemo(
    () => isDistrictRestricted
      ? locations.filter((location) =>
        location.district?.toLowerCase() === user.district.toLowerCase())
      : locations,
    [isDistrictRestricted, locations, user.district]
  );
  const unitClusters = useMemo(
    () => uniqueSorted(unitLocations.map((location) => location.cluster)),
    [unitLocations]
  );
  const selectedUnitLocations = useMemo(
    () => {
      if (!needsUnitCluster) return unitLocations;
      if (!unitClusterValue) return [];
      return unitLocations.filter((location) => location.cluster === unitClusterValue);
    },
    [needsUnitCluster, unitClusterValue, unitLocations]
  );
  const unitOptions = (() => {
    switch (selectedUnitLevel.toLowerCase()) {
      case 'district':
        return uniqueSorted(unitLocations.map((location) => location.district));
      case 'block':
        return uniqueSorted(unitLocations.map((location) => location.block));
      case 'cluster':
        return uniqueSorted(unitLocations.map((location) => location.cluster));
      case 'gram panchayat':
        return uniqueSorted(selectedUnitLocations.map((location) => location.gram_panchayat));
      case 'school':
        return uniqueSorted(selectedUnitLocations.map((location) => location.school_name));
      case 'state':
        return user.state ? [user.state] : [];
      default:
        return [];
    }
  })();
  const selectedUnitLocation = isMappedUnitSlot
    ? findLocationForPlan(unitLocations, {
      district: selectedUnitLevel === 'District'
        ? selectedUnitValue.trim()
        : currentForm.district_filter,
      plan_details: formatPlanUnit(
        selectedUnitLevel,
        selectedUnitValue.trim(),
        parseWorkPlanDetails(unitDetails)
      ),
      plan_block: currentForm[`${unitPrefix}_block`],
      plan_cluster: unitClusterValue,
      plan_gp: currentForm[`${unitPrefix}_gp`],
      plan_school_name: currentForm[`${unitPrefix}_school_name`],
      plan_udise: currentForm[`${unitPrefix}_udise`]
    })
    : null;

  const copyPlanToActualForm = (form) => {
    const hierarchy = getPlanLocationHierarchy(locations, form);
    return {
      ...form,
      district_filter: hierarchy.district || form.district_filter,
      actual_process_id: form.plan_process_id,
      actual_block: hierarchy.block,
      actual_cluster: hierarchy.cluster,
      actual_gp: hierarchy.gramPanchayat,
      actual_school_name: hierarchy.school,
      actual_udise: hierarchy.udise,
      actual_details: getActualDetailsFromPlan(form.plan_details)
    };
  };

  const copyPlanToActual = () => {
    setCurrentForm((form) => copyPlanToActualForm(form));
  };

  const copyBothPlansToActual = () => {
    setSlot1Form((form) => copyPlanToActualForm(form));
    setSlot2Form((form) => copyPlanToActualForm(form));
    setHasSlot2(true);
    setActiveSlot(1);
  };

  const handleSaveBothImplementations = async () => {
    setError('');
    setSaving(true);
    try {
      if (!isImplementationEditable) {
        setError('Implementation can only be saved or changed within the 7-day edit window.');
        return;
      }

      const slots = [
        { slot: 1, form: slot1Form },
        { slot: 2, form: slot2Form }
      ];
      const payloads = [];
      for (const { slot, form } of slots) {
        const actualWork = findWork(form.actual_process_id);
        if (!actualWork) {
          setError(`Select an implementation process for slot ${slot}.`);
          return;
        }

        const isPrimary = isPrimaryProcessType(actualWork.process_type);
        const unitLevels = isPrimary
          ? getReachUnitLevels(actualWork.reach_unit, actualWork.process_id, actualWork.process_name)
          : [];
        const savedUnit = parsePlanUnit(form.actual_details);
        const legacyUnitValues = {
          School: form.actual_school_name,
          'Gram Panchayat': form.actual_gp,
          Cluster: form.actual_cluster,
          Block: form.actual_block,
          District: form.district_filter,
          State: user.state
        };
        const selectedLevel = unitLevels.includes(savedUnit.level)
          ? savedUnit.level
          : ['School', 'Gram Panchayat', 'Cluster', 'Block', 'District', 'State']
            .find((level) => unitLevels.includes(level) && legacyUnitValues[level]) ||
            unitLevels[0];
        const selectedValue = savedUnit.value || legacyUnitValues[selectedLevel] || '';
        const needsCluster = ['School', 'Gram Panchayat'].includes(selectedLevel);
        if (isPrimary && !unitLevels.length) {
          setError(`No reach unit is configured for ${actualWork.process_name}.`);
          return;
        }
        if (isPrimary && (!selectedLevel || !selectedValue.trim())) {
          setError(`Select an implementation reach unit for ${actualWork.process_name}.`);
          return;
        }
        if (needsCluster && !form.actual_cluster.trim()) {
          setError(`Select a cluster for ${actualWork.process_name} before choosing its unit.`);
          return;
        }

        const planWork = findWork(form.plan_process_id);
        payloads.push({
          user_email: user.email.toLowerCase(),
          user_name: user.name,
          state: user.state,
          district: form.district_filter || user.district || null,
          log_date: dateStr,
          slot,
          plan_process_id: planWork?.process_id || null,
          plan_process_name: planWork?.process_name || null,
          plan_process_type: planWork?.process_type || null,
          plan_block: form.plan_block || null,
          plan_cluster: form.plan_cluster || null,
          plan_gp: form.plan_gp || null,
          plan_school_name: form.plan_school_name || null,
          plan_udise: form.plan_udise || null,
          plan_details: form.plan_details || null,
          actual_process_id: actualWork.process_id,
          actual_process_name: actualWork.process_name,
          actual_process_type: actualWork.process_type || null,
          actual_points: Number(actualWork.points || 0),
          actual_block: form.actual_block || null,
          actual_cluster: form.actual_cluster || null,
          actual_gp: form.actual_gp || null,
          actual_school_name: form.actual_school_name || null,
          actual_udise: form.actual_udise || null,
          actual_details: form.actual_details || null,
          remarks: form.remarks || null
        });
      }

      const savedLogs = await saveDailyLogs(payloads);
      for (const savedLog of savedLogs) await onSaved(savedLog);
      onClose();
    } catch (err) {
      setError(err.message || 'Unable to save both implementations.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      if (mode === 'actual' && !isImplementationEditable) {
        setError('Implementation can only be saved or changed within the 7-day edit window.');
        return;
      }

      if (mode === 'plan') {
        const [planYear, planMonth] = dateStr.split('-').map(Number);
        const monthlyStatus = await fetchMonthlyPlanStatus(user.email, planYear, planMonth - 1);
        if (monthlyStatus?.status === 'confirmed') {
          setError('This month’s plan is confirmed and locked. Ask an admin to reopen it for corrections.');
          return;
        }
      }

      const selectedPlanProcessId = isQuarterPlanSlot
        ? quarterPlanProcess.process_id
        : currentForm.plan_process_id;
      const planWork = findWork(selectedPlanProcessId) ||
        (isQuarterPlanSlot ? quarterPlanProcess : null);
      const actualWork = findWork(currentForm.actual_process_id);

      if (isPlanningLocked && !actualWork) {
        setError('Select an actual process to update this planned date.');
        return;
      }

      const plannedUnit = parsePlanUnit(activeSlotExisting?.plan_details);
      const plannedForGpOrSchool = Boolean(
        activeSlotExisting?.plan_gp ||
        activeSlotExisting?.plan_school_name ||
        ['School', 'Gram Panchayat'].includes(plannedUnit.level)
      );
      if (isPlanningLocked && !isMappedActualSlot && plannedForGpOrSchool &&
        !currentForm.actual_gp.trim() && !currentForm.actual_school_name.trim()) {
        setError('Select the actual GP or school to record implementation reach.');
        return;
      }

      if (isQuarterPlanSlot) {
        const existingSlot = existingLogs.find((log) => Number(log.slot) === activeSlot);
        if (existingSlot?.plan_process_id &&
          existingSlot.plan_process_id !== quarterPlanProcess.process_id) {
          setError('This date already has a different planned process in this slot. Choose another date or slot.');
          return;
        }
      }

      if (isMappedPlanSlot && (isRequiredPlanUnit || hasUnitSelection)) {
        if (!reachUnitLevels.length) {
          setError('No reach unit is configured for this process.');
          return;
        }

        if (!selectedUnitLevel || !selectedUnitValue.trim()) {
          setError('Select a unit level and unit before saving.');
          return;
        }

        if (needsUnitCluster && !unitClusterValue.trim()) {
          setError('Select a cluster before choosing a school or Gram Panchayat.');
          return;
        }
      }
      if (isMappedActualSlot) {
        if (!reachUnitLevels.length) {
          setError('No reach unit is configured for this implementation process.');
          return;
        }
        if (!selectedUnitLevel || !selectedUnitValue.trim()) {
          setError('Select an implementation reach unit before saving.');
          return;
        }
        if (needsUnitCluster && !unitClusterValue.trim()) {
          setError('Select a cluster before choosing a school or Gram Panchayat.');
          return;
        }
      }

      if (!planWork && !actualWork) {
        setError('Select at least one plan or actual process.');
        setSaving(false);
        return;
      }

      const payload = {
        user_email: user.email.toLowerCase(),
        user_name: user.name,
        state: user.state,
        district: selectedUnitLocation?.district ||
          (selectedUnitLevel === 'District' ? selectedUnitValue.trim() : '') ||
          currentForm.district_filter || user.district || null,
        log_date: dateStr,
        slot: activeSlot,

        plan_process_id: planWork?.process_id || null,
        plan_process_name: planWork?.process_name || null,
        plan_process_type: planWork?.process_type || null,
        plan_block: isSecondaryPlanProcess
          ? null
          : isMappedPlanSlot
            ? selectedUnitLevel === 'Block'
              ? selectedUnitValue.trim()
              : ['Cluster', 'Gram Panchayat', 'School'].includes(selectedUnitLevel)
                ? selectedUnitLocation?.block || null
                : null
            : currentForm.plan_block || null,
        plan_cluster: isSecondaryPlanProcess
          ? null
          : isMappedPlanSlot
            ? selectedUnitLevel === 'Cluster'
              ? selectedUnitValue.trim()
              : needsUnitCluster ? unitClusterValue.trim() : null
            : currentForm.plan_cluster || null,
        plan_gp: isSecondaryPlanProcess
          ? null
          : isMappedPlanSlot
            ? selectedUnitLevel === 'Gram Panchayat'
              ? selectedUnitValue.trim()
              : selectedUnitLevel === 'School'
                ? selectedUnitLocation?.gram_panchayat || null
                : null
            : currentForm.plan_gp || null,
        plan_school_name: isSecondaryPlanProcess
          ? null
          : isMappedPlanSlot
            ? selectedUnitLevel === 'School' ? selectedUnitValue.trim() : null
            : currentForm.plan_school_name || null,
        plan_udise: isSecondaryPlanProcess
          ? null
          : isMappedPlanSlot && selectedUnitLevel === 'School'
            ? selectedUnitLocation?.udise_code || null
            : currentForm.plan_udise || null,
        plan_details: isSecondaryPlanProcess
          ? parseWorkPlanDetails(currentForm.plan_details) || null
          : isMappedPlanSlot
          ? hasUnitSelection
            ? formatPlanUnit(
              selectedUnitLevel,
              selectedUnitValue.trim(),
              parseWorkPlanDetails(currentForm.plan_details)
            )
            : parseWorkPlanDetails(currentForm.plan_details) || null
          : currentForm.plan_details || null,

        actual_process_id: actualWork?.process_id || null,
        actual_process_name: actualWork?.process_name || null,
        actual_process_type: actualWork?.process_type || null,
        actual_points: actualWork ? Number(actualWork.points || 0) : 0,
        actual_block: isMappedActualSlot
          ? selectedUnitLevel === 'Block'
            ? selectedUnitValue.trim()
            : ['Cluster', 'Gram Panchayat', 'School'].includes(selectedUnitLevel)
              ? selectedUnitLocation?.block || null
              : null
          : currentForm.actual_block || null,
        actual_cluster: isMappedActualSlot
          ? selectedUnitLevel === 'Cluster'
            ? selectedUnitValue.trim()
            : needsUnitCluster ? unitClusterValue.trim() : null
          : currentForm.actual_cluster || null,
        actual_gp: isMappedActualSlot
          ? selectedUnitLevel === 'Gram Panchayat'
            ? selectedUnitValue.trim()
            : selectedUnitLevel === 'School'
              ? selectedUnitLocation?.gram_panchayat || null
              : null
          : currentForm.actual_gp || null,
        actual_school_name: isMappedActualSlot
          ? selectedUnitLevel === 'School' ? selectedUnitValue.trim() : null
          : currentForm.actual_school_name || null,
        actual_udise: isMappedActualSlot && selectedUnitLevel === 'School'
          ? selectedUnitLocation?.udise_code || null
          : currentForm.actual_udise || null,
        actual_details: isMappedActualSlot
          ? ['District', 'State', 'Teacher', 'Zone'].includes(selectedUnitLevel)
            ? formatPlanUnit(
              selectedUnitLevel,
              selectedUnitValue.trim(),
              parseWorkPlanDetails(currentForm.actual_details)
            )
            : parseWorkPlanDetails(currentForm.actual_details) || null
          : currentForm.actual_details || null,

        remarks: currentForm.remarks || null
      };

      const savedLog = await saveDailyLog(payload);
      await onSaved(savedLog);
      onClose();
    } catch (err) {
      setError(err.message || 'An error occurred while saving.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBothPlans = async () => {
    setError('');
    setSaving(true);
    try {
      const [planYear, planMonth] = dateStr.split('-').map(Number);
      const monthlyStatus = await fetchMonthlyPlanStatus(user.email, planYear, planMonth - 1);
      if (monthlyStatus?.status === 'confirmed') {
        setError('This month’s plan is confirmed and locked. Ask an admin to reopen it for corrections.');
        return;
      }

      const slots = [
        { slot: 1, form: slot1Form },
        { slot: 2, form: slot2Form }
      ];
      const payloads = [];

      for (const { slot, form } of slots) {
        const planWork = findWork(form.plan_process_id);
        if (!planWork) {
          setError(`Select a process for Plan-${slot} before saving both plans.`);
          return;
        }

        const isPrimary = isPrimaryProcessType(planWork.process_type);
        const unitLevels = isPrimary
          ? getReachUnitLevels(planWork.reach_unit, planWork.process_id, planWork.process_name)
          : [];
        const savedUnit = parsePlanUnit(form.plan_details);
        const legacyUnitValues = {
          School: form.plan_school_name,
          'Gram Panchayat': form.plan_gp,
          Cluster: form.plan_cluster,
          Block: form.plan_block
        };
        const legacyUnitLevel = ['School', 'Gram Panchayat', 'Cluster', 'Block'].find(
          (level) => unitLevels.includes(level) && legacyUnitValues[level]
        );
        const unitLevel = unitLevels.includes(savedUnit.level)
          ? savedUnit.level
          : legacyUnitLevel || unitLevels[0] || '';
        const unitValue = savedUnit.value || legacyUnitValues[unitLevel] || '';
        const needsCluster = ['school', 'gram panchayat'].includes(unitLevel.toLowerCase());
        const hasUnit = Boolean(unitValue.trim() || form.plan_cluster.trim());

        if (isPrimary && (isMonthlyPlanMode || hasUnit)) {
          if (!unitLevels.length) {
            setError(`No reach unit is configured for ${planWork.process_name}.`);
            return;
          }
          if (!unitLevel || !unitValue.trim()) {
            setError(`Select a unit for Plan-${slot} (${planWork.process_name}).`);
            return;
          }
          if (needsCluster && !form.plan_cluster.trim()) {
            setError(`Select a cluster for Plan-${slot} before choosing a school or Gram Panchayat.`);
            return;
          }
        }

        const isSecondary = !isPrimary;
        const isMapped = isPrimary && unitLevels.length > 0;
        const planDetails = isSecondary
          ? parseWorkPlanDetails(form.plan_details) || null
          : isMapped && hasUnit
            ? formatPlanUnit(unitLevel, unitValue.trim(), parseWorkPlanDetails(form.plan_details))
            : parseWorkPlanDetails(form.plan_details) || null;
        const selectedLocation = isMapped
          ? findLocationForPlan(unitLocations, {
            district: form.district_filter,
            plan_details: planDetails,
            plan_block: form.plan_block,
            plan_cluster: form.plan_cluster,
            plan_gp: form.plan_gp,
            plan_school_name: form.plan_school_name,
            plan_udise: form.plan_udise
          })
          : null;

        payloads.push({
          user_email: user.email.toLowerCase(),
          user_name: user.name,
          state: user.state,
          district: selectedLocation?.district || form.district_filter || user.district || null,
          log_date: dateStr,
          slot,
          plan_process_id: planWork.process_id,
          plan_process_name: planWork.process_name,
          plan_process_type: planWork.process_type || null,
          plan_block: isSecondary
            ? null
            : isMapped
              ? unitLevel === 'Block' ? unitValue.trim()
                : ['Cluster', 'Gram Panchayat', 'School'].includes(unitLevel)
                  ? selectedLocation?.block || null
                  : null
              : form.plan_block || null,
          plan_cluster: isSecondary
            ? null
            : isMapped
              ? unitLevel === 'Cluster' ? unitValue.trim()
                : needsCluster ? form.plan_cluster.trim() : null
              : form.plan_cluster || null,
          plan_gp: isSecondary
            ? null
            : isMapped
              ? unitLevel === 'Gram Panchayat' ? unitValue.trim()
                : unitLevel === 'School' ? selectedLocation?.gram_panchayat || null
                  : null
              : form.plan_gp || null,
          plan_school_name: isSecondary
            ? null
            : isMapped
              ? unitLevel === 'School' ? unitValue.trim() : null
              : form.plan_school_name || null,
          plan_udise: isSecondary
            ? null
            : isMapped && unitLevel === 'School'
              ? selectedLocation?.udise_code || null
              : form.plan_udise || null,
          plan_details: planDetails,
          actual_process_id: form.actual_process_id || null,
          actual_process_name: findWork(form.actual_process_id)?.process_name || null,
          actual_process_type: findWork(form.actual_process_id)?.process_type || null,
          actual_points: Number(findWork(form.actual_process_id)?.points || 0),
          actual_block: form.actual_block || null,
          actual_cluster: form.actual_cluster || null,
          actual_gp: form.actual_gp || null,
          actual_school_name: form.actual_school_name || null,
          actual_udise: form.actual_udise || null,
          actual_details: form.actual_details || null,
          remarks: form.remarks || null
        });
      }

      const savedLogs = await saveDailyLogs(payloads);
      for (const savedLog of savedLogs) {
        await onSaved(savedLog);
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Unable to save both plans.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlot = async () => {
    setSaving(true);
    try {
      if (activeSlotExisting?.plan_process_id) {
        const [planYear, planMonth] = dateStr.split('-').map(Number);
        const monthlyStatus = await fetchMonthlyPlanStatus(user.email, planYear, planMonth - 1);
        if (monthlyStatus?.status === 'confirmed') {
          setError('This month’s plan is confirmed and locked. Ask an admin to reopen it for corrections.');
          return;
        }
      }
      await deleteDailyLog(user.email, dateStr, activeSlot);
      await onSaved();
      if (activeSlot === 2) {
        setHasSlot2(false);
        setActiveSlot(1);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const prefix = mode; // 'plan' or 'actual'
  const [dateYear, dateMonth, dateDay] = dateStr.split('-').map(Number);
  const isSundayDate = new Date(dateYear, dateMonth - 1, dateDay).getDay() === 0;
  const plannedSlots = [
    { slot: 1, log: slot1Existing },
    { slot: 2, log: slot2Existing }
  ].filter(({ log }) => log?.plan_process_id);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/30 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] border border-slate-200 bg-white shadow-xl sm:max-w-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                <CalIcon className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Daily entry</p>
                <h2 className="text-sm font-bold text-slate-900">{dateStr}</h2>
              </div>
              {readOnly && (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-bold text-slate-700">
                  Read only
                </span>
              )}
              {holidayName && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
                  Holiday: {holidayName}
                </span>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close daily entry" className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">
            <X className="w-4 h-4 text-slate-600" />
          </button>
        </div>

        {/* Slot Switcher */}
        {mode === 'plan' && (
        <div className="px-4 pt-3 flex items-center gap-2">
          {quarterPlanProcess ? (
            <span className="rounded-lg border border-[#14263A] bg-[#14263A] px-3 py-1.5 text-xs font-semibold text-white">
              Plan {quarterPlanSlot}
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveSlot(1)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  activeSlot === 1
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Plan 1
              </button>

              {hasSlot2 ? (
                <button
                  type="button"
                  onClick={() => setActiveSlot(2)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    activeSlot === 2
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Plan 2
                </button>
              ) : !isPlanningLocked ? (
                <button
                  type="button"
                  onClick={() => {
                    setHasSlot2(true);
                    setActiveSlot(2);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                  title="Add Plan 2"
                  aria-label="Add Plan 2"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Plan 2
                </button>
              ) : null}
            </>
          )}
        </div>
        )}

        {isPlanningLocked && !readOnly && !monthlyPlanLocked && (
          <div className="mx-4 mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700" role="status">
            {isMonthlyPlanMode
              ? 'This monthly plan is confirmed. Plan changes are locked.'
              : 'Planning is locked. The planned location is prefilled when available; verify the implementation location before saving.'}
          </div>
        )}
        {isMonthlyPlanMode && !monthlyPlanLocked && isSundayDate && (
          <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-[#B8DCD6] bg-[#EAF5F3] px-3 py-2.5 text-xs font-medium text-[#0F766E]" role="note">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Sunday plans are optional. Add one only if work is scheduled.</span>
          </div>
        )}
        {mode === 'actual' && activeSlotExisting?.actual_process_id && isImplementationEditable && (
          <div className="mx-4 mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700" role="status">
            Saved implementation · Change is available within the 7-day edit window.
          </div>
        )}

        {/* Plan vs Implementation Tabs */}
        {!quarterPlanProcess && !isMonthlyPlanMode && !isPlanningLocked && (
          <div className="px-4 pt-3">
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setMode('plan')}
                className={`py-1.5 text-xs font-medium rounded-lg transition ${
                  mode === 'plan' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Plan
              </button>
              <button
                type="button"
                onClick={() => setMode('actual')}
                className={`py-1.5 text-xs font-medium rounded-lg transition ${
                  mode === 'actual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Implementation
              </button>
            </div>
          </div>
        )}

        {/* Form Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {readOnly ? (
            <section className="space-y-4" aria-label="Monthly plan details">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
                <p className="text-[11px] font-semibold text-slate-500">Plan process</p>
                <p className="mt-1 text-sm font-bold text-[#14263A]">
                  {activeSlotExisting?.plan_process_name ||
                    findWork(activeSlotExisting?.plan_process_id)?.process_name ||
                    'No planned process saved for this date.'}
                </p>
              </div>
              {readOnlyUnitLevel && readOnlyUnitValue && (
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                  <p className="text-[11px] font-semibold text-slate-500">{readOnlyUnitLevel}</p>
                  <p className="mt-1 text-sm font-semibold text-[#14263A]">{readOnlyUnitValue}</p>
                </div>
              )}
              {readOnlyPlanDetails && (
                <div>
                  <p className="text-xs font-semibold text-slate-600">Plan details</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{readOnlyPlanDetails}</p>
                </div>
              )}
              {activeSlotExisting?.actual_process_id && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
                  <p className="text-[11px] font-semibold text-slate-500">Implementation</p>
                  <p className="mt-1 text-sm font-bold text-[#14263A]">
                    {activeSlotExisting.actual_process_name || 'Implemented'}
                  </p>
                  {readOnlyActualUnitLevel && readOnlyActualUnitValue && (
                    <p className="mt-1 text-xs font-medium text-slate-700">
                      {readOnlyActualUnitLevel}: {readOnlyActualUnitValue}
                    </p>
                  )}
                  {readOnlyActualDetails && (
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                      {readOnlyActualDetails}
                    </p>
                  )}
                </div>
              )}
              {activeSlotExisting?.remarks && (
                <div>
                  <p className="text-xs font-semibold text-slate-600">Remarks</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                    {activeSlotExisting.remarks}
                  </p>
                </div>
              )}
            </section>
          ) : (
          <>
          {monthlyPlanLocked && mode === 'actual' && plannedSlots.length > 0 && (
            <section
              aria-label="Confirmed monthly plan details"
              className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3"
            >
              <h3 className="text-xs font-bold text-slate-800">Planned process</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {plannedSlots.map(({ slot, log }) => {
                  const summary = getPlanSummaryDetails(log);
                  return (
                    <article
                      key={slot}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                    >
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Plan {slot}
                      </p>
                      <p className="mt-1 text-sm font-semibold text-slate-900">
                        {log.plan_process_name || findWork(log.plan_process_id)?.process_name}
                      </p>
                      {summary.unitLabel && (
                        <p className="mt-1 text-xs font-medium text-teal-900">{summary.unitLabel}</p>
                      )}
                      {summary.details && (
                        <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                          {summary.details}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {mode === 'actual' && (
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Implementation</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSlot(1)}
                  aria-pressed={activeSlot === 1}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    activeSlot === 1
                      ? 'border-slate-800 bg-slate-800 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Implementation 1
                </button>
                {hasSlot2 ? (
                  <button
                    type="button"
                    onClick={() => setActiveSlot(2)}
                    aria-pressed={activeSlot === 2}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      activeSlot === 2
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Implementation 2
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setHasSlot2(true);
                      setActiveSlot(2);
                    }}
                    className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    + Add Implementation 2
                  </button>
                )}
              </div>
            </section>
          )}
          {mode === 'actual' && currentForm.plan_process_id && (
            <button
              type="button"
              onClick={plannedSlots.length === 2 ? copyBothPlansToActual : copyPlanToActual}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-200"
            >
              {plannedSlots.length === 2 ? 'Same as both plans' : 'Same as Plan'}
            </button>
          )}

          {isQuarterPlanSlot ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <p className="text-[11px] font-semibold text-[#14263A]">Quarterly plan for process</p>
              <p className="mt-0.5 text-sm font-bold text-[#102236]">
                {quarterPlanProcess.process_name}
              </p>
            </div>
          ) : (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {mode === 'plan' ? 'Plan Process' : 'Implementation Process'}
            </label>
            <select
              value={currentForm[`${prefix}_process_id`]}
              onChange={(event) => {
                const processId = event.target.value;
                setCurrentForm((prev) => ({
                  ...prev,
                  [`${prefix}_process_id`]: processId,
                  ...(prefix === 'plan' ? {
                    plan_block: '',
                    plan_cluster: '',
                    plan_gp: '',
                    plan_school_name: '',
                    plan_udise: '',
                    plan_details: ''
                  } : {
                    actual_block: '',
                    actual_cluster: '',
                    actual_gp: '',
                    actual_school_name: '',
                    actual_udise: '',
                    actual_details: '',
                    district_filter: user.role === 'DC' ? user.district : ''
                  })
                }));
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
            >
              <option value="">-- Select Process --</option>
              {workMaster.map((work) => (
                <option key={work.process_id} value={work.process_id}>
                  {work.process_name}
                </option>
              ))}
            </select>
            {mode === 'plan' && planWorkForMapping && (
              <p className="mt-1.5 break-words text-xs font-semibold leading-4 text-slate-700">
                {planWorkForMapping.process_name}
              </p>
            )}
          </div>
          )}

          {isMappedUnitSlot ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <h3 className="text-xs font-bold text-slate-800">
                {mode === 'actual'
                  ? 'Select the implementation reach unit for this process'
                  : isMonthlyPlanMode
                  ? 'Select the required reach unit for this primary process'
                  : `Select a process-related unit${isRequiredPlanUnit ? '' : ' (optional)'}`}
              </h3>
              {reachUnitLevels.length === 0 ? (
                <p className="text-xs text-red-700">No reach unit is configured for this process.</p>
              ) : (
                <>
                  {reachUnitLevels.length > 1 && (
                    <label className="block text-[11px] font-medium text-slate-600">
                      Unit level
                      <select
                        value={selectedUnitLevel}
                        onChange={(event) => {
                          const nextLevel = event.target.value;
                          setCurrentForm((prev) => ({
                            ...prev,
                            [`${unitPrefix}_block`]: '',
                            [`${unitPrefix}_cluster`]: ['School', 'Gram Panchayat'].includes(nextLevel)
                              ? prev[`${unitPrefix}_cluster`]
                              : '',
                            [`${unitPrefix}_gp`]: '',
                            [`${unitPrefix}_school_name`]: '',
                            [`${unitPrefix}_udise`]: '',
                            ...(mode === 'actual' && nextLevel !== 'District'
                              ? { district_filter: user.role === 'DC' ? user.district : '' }
                              : {}),
                            [`${unitPrefix}_details`]: formatPlanUnit(
                              nextLevel,
                              '',
                              parseWorkPlanDetails(prev[`${unitPrefix}_details`])
                            )
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        {reachUnitLevels.map((level) => (
                          <option key={level} value={level}>{level}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {needsUnitCluster && (
                    <label className="block text-[11px] font-medium text-slate-600">
                      Cluster
                      <select
                        value={unitClusterValue}
                        onChange={(event) =>
                          setCurrentForm((prev) => ({
                            ...prev,
                            [`${unitPrefix}_cluster`]: event.target.value,
                            [`${unitPrefix}_gp`]: '',
                            [`${unitPrefix}_school_name`]: '',
                            [`${unitPrefix}_udise`]: '',
                            [`${unitPrefix}_details`]: formatPlanUnit(
                              selectedUnitLevel,
                              '',
                              parseWorkPlanDetails(prev[`${unitPrefix}_details`])
                            )
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        disabled={!unitClusters.length}
                      >
                        <option value="">
                          {unitClusters.length ? '-- Select Cluster --' : 'No cluster options available'}
                        </option>
                        {unitClusters.map((cluster) => (
                          <option key={cluster} value={cluster}>{cluster}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="block text-[11px] font-medium text-slate-600">
                    {selectedUnitLevel}
                    {['teacher', 'zone'].includes(selectedUnitLevel.toLowerCase()) ? (
                      <input
                        type="text"
                        value={selectedUnitValue}
                        onChange={(event) =>
                          setCurrentForm((prev) => ({
                            ...prev,
                            [`${unitPrefix}_details`]: formatPlanUnit(
                              selectedUnitLevel,
                              event.target.value,
                              parseWorkPlanDetails(prev[`${unitPrefix}_details`])
                            )
                          }))
                        }
                        placeholder={`Enter ${selectedUnitLevel.toLowerCase()}`}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    ) : (
                      <select
                        value={selectedUnitValue}
                        onChange={(event) => {
                          const value = event.target.value;
                          setCurrentForm((prev) => {
                            if (mode === 'actual') {
                              const actualFieldByLevel = {
                                Block: 'actual_block',
                                Cluster: 'actual_cluster',
                                'Gram Panchayat': 'actual_gp',
                                School: 'actual_school_name'
                              };
                              const field = actualFieldByLevel[selectedUnitLevel];
                              return {
                                ...prev,
                                ...(selectedUnitLevel === 'District'
                                  ? { district_filter: value }
                                  : field ? { [field]: value } : {
                                    actual_details: formatPlanUnit(
                                      selectedUnitLevel,
                                      value,
                                      parseWorkPlanDetails(prev.actual_details)
                                    )
                                  })
                              };
                            }
                            return {
                              ...prev,
                              plan_details: formatPlanUnit(
                                selectedUnitLevel,
                                value,
                                parseWorkPlanDetails(prev.plan_details)
                              )
                            };
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        disabled={
                          unitOptions.length === 0 ||
                          (needsUnitCluster && !unitClusterValue)
                        }
                      >
                        <option value="">
                          {needsUnitCluster && !unitClusterValue
                            ? 'Select a cluster first'
                            : unitOptions.length
                              ? `-- Select ${selectedUnitLevel} --`
                              : `No ${selectedUnitLevel.toLowerCase()} options available`}
                        </option>
                        {unitOptions.map((unit) => (
                          <option key={unit} value={unit}>{unit}</option>
                        ))}
                      </select>
                    )}
                  </label>
                  {!unitOptions.length &&
                    !['teacher', 'zone'].includes(selectedUnitLevel.toLowerCase()) && (
                    <p className="text-[11px] text-amber-700">
                      {needsUnitCluster && !unitClusterValue
                        ? 'Select a cluster to narrow the available units.'
                        : `No ${selectedUnitLevel.toLowerCase()} options are currently available in the Locations data.`}
                    </p>
                  )}
                </>
              )}
            </div>
          ) : isSecondaryPlanProcess || mode === 'actual' ? null
            : isMonthlyPlanMode && mode === 'plan' && !planWorkForMapping ? null
              : (
                <LocationSelectors
                  prefix={prefix}
                  form={currentForm}
                  setForm={setCurrentForm}
                  locations={locations}
                  user={user}
                />
              )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {mode === 'plan' ? 'Plan Details' : 'Implementation Details'}
            </label>
            <textarea
              rows={2}
              value={isMappedUnitSlot || isSecondaryPlanProcess
                ? parseWorkPlanDetails(unitDetails)
                : currentForm[`${prefix}_details`]}
              onChange={(event) => {
                setCurrentForm((prev) => {
                  if (isMappedUnitSlot) {
                    const unitValueForDetails = mode === 'plan' ||
                      ['State', 'Teacher', 'Zone'].includes(selectedUnitLevel)
                      ? selectedUnitValue.trim()
                      : '';
                    return {
                      ...prev,
                      [`${unitPrefix}_details`]: unitValueForDetails
                        ? formatPlanUnit(
                          selectedUnitLevel,
                          unitValueForDetails,
                          event.target.value
                        )
                        : event.target.value
                    };
                  }
                  if (isSecondaryPlanProcess) {
                    return {
                      ...prev,
                      plan_details: event.target.value
                    };
                  }
                  return {
                    ...prev,
                    [`${prefix}_details`]: event.target.value
                  };
                });
              }}
              placeholder="Meeting agenda, school focus, or visit details..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-500/10"
            />
          </div>

          {(!isRequiredPlanUnit || selectedUnitValue.trim()) && !isPlanningLocked && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
            <input
              type="text"
              value={currentForm.remarks}
              onChange={(e) => setCurrentForm((prev) => ({ ...prev, remarks: e.target.value }))}
              placeholder="Optional remarks"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-500/10"
            />
          </div>
          )}

          {error && (
            <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {error}
            </div>
          )}
          </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-3.5 sm:px-6">
          {readOnly ? (
            <div className="flex w-full justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-[#14263A] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1C344A]"
              >
                Close
              </button>
            </div>
          ) : !isPlanningLocked && (activeSlot === 1 ? slot1Existing : slot2Existing) ? (
            <button
              type="button"
              onClick={handleDeleteSlot}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Slot {activeSlot}
            </button>
          ) : (
            <div />
          )}

          {!readOnly && (
            <div className="flex flex-wrap justify-end gap-2">
              {mode === 'actual' && !isImplementationEditable ? (
                <p className="self-center text-xs font-medium text-slate-600" role="status">
                  Implementation can be saved only within the 7-day edit window.
                </p>
              ) : (
              <>
              {mode === 'plan' && !isPlanningLocked && !quarterPlanProcess &&
                hasSlot2 && slot1Form.plan_process_id && slot2Form.plan_process_id && (
                  <button
                    type="button"
                    onClick={handleSaveBothPlans}
                    disabled={saving}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#14263A] bg-white px-3 py-2 text-xs font-semibold text-[#14263A] transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Saving...' : 'Save both plans'}
                  </button>
                )}
              {mode === 'actual' && slot1Form.actual_process_id && slot2Form.actual_process_id && (
                <button
                  type="button"
                  onClick={handleSaveBothImplementations}
                  disabled={saving}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#14263A] bg-white px-3 py-2 text-xs font-semibold text-[#14263A] transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save both implementations'}
                </button>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#14263A] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1C344A] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving
                  ? 'Saving...'
                  : mode === 'actual'
                    ? 'Save'
                    : `Save Plan-${activeSlot}`}
              </button>
              </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}