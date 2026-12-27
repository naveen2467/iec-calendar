import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { fetchTeamLogs } from '../services/logsApi';
import AdminQuarterEditor from './AdminQuarterEditor';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function exportCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function TeamDashboard({
  user,
  year,
  quarterYear = year,
  monthIndex,
  teamMembers = [],
  workMaster = [],
  locations = []
}) {
  const isAdmin = user.role === 'admin';
  const [selectedState, setSelectedState] = useState(isAdmin ? '' : user.state);
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(monthIndex); // 0..11 or 'all'
  const [selectedMember, setSelectedMember] = useState('');
  const [selectedProcess, setSelectedProcess] = useState('');
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);

  const statesList = useMemo(() => {
    return [...new Set(teamMembers.map((m) => m.state).filter(Boolean))].sort();
  }, [teamMembers]);

  const stateMembers = useMemo(() => {
    return teamMembers.filter((m) => (!selectedState || m.state === selectedState));
  }, [teamMembers, selectedState]);

  const districtsList = useMemo(
    () => [...new Set(stateMembers.map((member) => member.district).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b)),
    [stateMembers]
  );

  const scopedMembers = useMemo(
    () => stateMembers.filter((member) =>
      !selectedDistrict || member.district === selectedDistrict),
    [stateMembers, selectedDistrict]
  );

  const filteredLogs = useMemo(() => {
    if (!selectedProcess) return logs;
    return logs.filter((log) =>
      log.plan_process_id === selectedProcess ||
      log.actual_process_id === selectedProcess
    );
  }, [logs, selectedProcess]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setLoading(true);
    });
    fetchTeamLogs({
      year,
      monthIndex: selectedMonth,
      state: selectedState,
      district: selectedDistrict,
      userEmail: selectedMember
    })
      .then((data) => {
        if (active) setLogs(data);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year, selectedMonth, selectedState, selectedDistrict, selectedMember]);

  const kpis = useMemo(() => {
    let planned = 0;
    let actual = 0;
    let points = 0;
    const activeSet = new Set();

    filteredLogs.forEach((l) => {
      activeSet.add(l.user_email);
      if (l.plan_process_id) planned += 1;
      if (l.actual_process_id) {
        actual += 1;
        points += Number(l.actual_points || 0);
      }
    });

    const pct = planned > 0 ? Math.round((actual / planned) * 100) : 0;
    return {
      reportingMembers: activeSet.size,
      totalMembers: scopedMembers.length,
      planned,
      actual,
      pct,
      points: Number(points.toFixed(1))
    };
  }, [filteredLogs, scopedMembers]);

  // Member-wise summary
  const memberRows = useMemo(() => {
    const map = {};
    scopedMembers.forEach((m) => {
      map[m.email.toLowerCase()] = {
        name: m.name,
        email: m.email.toLowerCase(),
        state: m.state,
        district: m.district || '-',
        role: m.role,
        planned: 0,
        actual: 0,
        points: 0,
        lastDate: '-'
      };
    });

    filteredLogs.forEach((l) => {
      const key = l.user_email.toLowerCase();
      if (!map[key]) {
        map[key] = {
          name: l.user_name,
          email: key,
          state: l.state,
          district: l.district || '-',
          role: 'DC',
          planned: 0,
          actual: 0,
          points: 0,
          lastDate: '-'
        };
      }
      if (l.plan_process_id) map[key].planned += 1;
      if (l.actual_process_id) {
        map[key].actual += 1;
        map[key].points = Number((map[key].points + Number(l.actual_points || 0)).toFixed(1));
      }
      if (map[key].lastDate === '-' || l.log_date > map[key].lastDate) {
        map[key].lastDate = l.log_date;
      }
    });

    return Object.values(map)
      .filter((r) => !selectedMember || r.email === selectedMember.toLowerCase())
      .sort((a, b) => b.points - a.points);
  }, [scopedMembers, filteredLogs, selectedMember]);

  // Process-wise consolidated summary for filtered team
  const processRows = useMemo(() => {
    const pMap = {};
    filteredLogs.forEach((l) => {
      if (l.plan_process_id) {
        if (!pMap[l.plan_process_id]) pMap[l.plan_process_id] = { planned: 0, actual: 0, points: 0 };
        pMap[l.plan_process_id].planned += 1;
      }
      if (l.actual_process_id) {
        if (!pMap[l.actual_process_id]) pMap[l.actual_process_id] = { planned: 0, actual: 0, points: 0 };
        pMap[l.actual_process_id].actual += 1;
        pMap[l.actual_process_id].points += Number(l.actual_points || 0);
      }
    });

    return workMaster
      .map((w) => ({
        ...w,
        planned: pMap[w.process_id]?.planned || 0,
        actual: pMap[w.process_id]?.actual || 0,
        total_points: Number((pMap[w.process_id]?.points || 0).toFixed(1))
      }))
      .filter((r) => r.planned > 0 || r.actual > 0);
  }, [filteredLogs, workMaster]);

  const handleExportTeam = () => {
    const period = selectedMonth === 'all' ? `${year}_FullYear` : `${year}_${MONTHS[selectedMonth]}`;
    exportCsv(
      `Team_Summary_${selectedState || 'AllStates'}_${period}.csv`,
      ['Name', 'Email', 'State', 'District', 'Role', 'Planned', 'Implemented', 'Completion %', 'Points', 'Last Log Date'],
      memberRows.map((m) => [
        m.name,
        m.email,
        m.state,
        m.district,
        m.role,
        m.planned,
        m.actual,
        m.planned > 0 ? `${Math.round((m.actual / m.planned) * 100)}%` : '0%',
        m.points,
        m.lastDate
      ])
    );
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-1 gap-2.5 flex-1 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">State</label>
            <select
              value={selectedState}
              disabled={!isAdmin}
              onChange={(e) => {
                setSelectedState(e.target.value);
                setSelectedDistrict('');
                setSelectedMember('');
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100"
            >
              {isAdmin && <option value="">All States</option>}
              {statesList.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">District</label>
            <select
              value={selectedDistrict}
              onChange={(e) => {
                setSelectedDistrict(e.target.value);
                setSelectedMember('');
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="">All Districts</option>
              {districtsList.map((district) => (
                <option key={district} value={district}>{district}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Period</label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="all">Full Year {year}</option>
              {MONTHS.map((m, idx) => (
                <option key={m} value={idx}>{m} {year}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Team Member</label>
            <select
              value={selectedMember}
              onChange={(e) => setSelectedMember(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="">All Members ({scopedMembers.length})</option>
              {scopedMembers.map((m) => (
                <option key={m.email} value={m.email}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Process</label>
            <select
              value={selectedProcess}
              onChange={(e) => setSelectedProcess(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="">All Processes</option>
              {workMaster
                .filter((work) => work.process_id !== 'LEAVE')
                .map((work) => (
                  <option key={work.process_id} value={work.process_id}>
                    {work.process_name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportTeam}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
        >
          <Download className="w-3.5 h-3.5" /> Export Team CSV
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">Reporting Members</div>
          <div className="text-xl font-bold text-slate-900 mt-1">
            {kpis.reportingMembers} <span className="text-xs font-normal text-slate-400">/ {kpis.totalMembers}</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">Total Planned</div>
          <div className="text-xl font-bold text-blue-700 mt-1">{kpis.planned}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">Implemented ({kpis.pct}%)</div>
          <div className="text-xl font-bold text-emerald-700 mt-1">{kpis.actual}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <div className="text-[11px] text-slate-500">Total Points</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{kpis.points}</div>
        </div>
      </div>

      {/* Member-wise Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">
          Member-wise Performance
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading team data...</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3">Name</th>
                <th className="py-2.5 px-3">State</th>
                <th className="py-2.5 px-3">District</th>
                <th className="py-2.5 px-3 text-right">Planned</th>
                <th className="py-2.5 px-3 text-right">Actual</th>
                <th className="py-2.5 px-3 text-right">%</th>
                <th className="py-2.5 px-3 text-right">Points</th>
                <th className="py-2.5 px-3 text-right">Last Log</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {memberRows.map((m) => {
                const pct = m.planned > 0 ? Math.round((m.actual / m.planned) * 100) : 0;
                return (
                  <tr key={m.email} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-medium text-slate-900">{m.name}</td>
                    <td className="py-2 px-3 text-slate-600">{m.state}</td>
                    <td className="py-2 px-3 text-slate-600">{m.district}</td>
                    <td className="py-2 px-3 text-right text-blue-700 font-medium">{m.planned}</td>
                    <td className="py-2 px-3 text-right text-emerald-700 font-medium">{m.actual}</td>
                    <td className="py-2 px-3 text-right text-slate-600">{pct}%</td>
                    <td className="py-2 px-3 text-right font-semibold text-slate-900">{m.points}</td>
                    <td className="py-2 px-3 text-right text-slate-500">{m.lastDate}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Process-wise Team Consolidation */}
      {processRows.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">
            Process-wise Team Breakdown
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3">ID</th>
                <th className="py-2 px-3">Process</th>
                <th className="py-2 px-3 text-right">Planned</th>
                <th className="py-2 px-3 text-right">Actual</th>
                <th className="py-2 px-3 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {processRows.map((p) => (
                <tr key={p.process_id}>
                  <td className="py-2 px-3 font-mono font-medium">{p.process_id}</td>
                  <td className="py-2 px-3">{p.process_name}</td>
                  <td className="py-2 px-3 text-right text-blue-700">{p.planned}</td>
                  <td className="py-2 px-3 text-right text-emerald-700">{p.actual}</td>
                  <td className="py-2 px-3 text-right font-semibold">{p.total_points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <AdminQuarterEditor
          key={selectedMember}
          year={quarterYear}
          members={scopedMembers}
          selectedMember={selectedMember}
          workMaster={workMaster}
          locations={locations}
        />
      )}
    </div>
  );
}