import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { fetchMonthlyLogs } from '../services/logsApi';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function exportToCsv(filename, headers, rows) {
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ConsolidationView({ user, year, monthIndex, workMaster = [] }) {
  const [scope, setScope] = useState('month'); // 'month' | 'year'
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user?.email) return;
    setLoading(true);
    const mArg = scope === 'year' ? 'all' : monthIndex;
    fetchMonthlyLogs(user.email, year, mArg)
      .then(setLogs)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [user, year, monthIndex, scope]);

  const rows = useMemo(() => {
    const planCount = {};
    const actualCount = {};
    const earnedPoints = {};

    logs.forEach((l) => {
      if (l.plan_process_id) {
        planCount[l.plan_process_id] = (planCount[l.plan_process_id] || 0) + 1;
      }
      if (l.actual_process_id) {
        actualCount[l.actual_process_id] = (actualCount[l.actual_process_id] || 0) + 1;
        earnedPoints[l.actual_process_id] =
          (earnedPoints[l.actual_process_id] || 0) + Number(l.actual_points || 0);
      }
    });

    return workMaster.map((w) => {
      const planned = planCount[w.process_id] || 0;
      const actual = actualCount[w.process_id] || 0;
      const pts = earnedPoints[w.process_id] || 0;
      return {
        ...w,
        planned,
        actual,
        total_points: Number(pts.toFixed(1))
      };
    });
  }, [logs, workMaster]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        planned: acc.planned + r.planned,
        actual: acc.actual + r.actual,
        points: Number((acc.points + r.total_points).toFixed(1))
      }),
      { planned: 0, actual: 0, points: 0 }
    );
  }, [rows]);

  const handleExport = () => {
    const label = scope === 'year' ? `${year}_FullYear` : `${year}_${MONTHS[monthIndex]}`;
    exportToCsv(
      `Consolidation_${user.name}_${label}.csv`,
      ['Type', 'Process ID', 'Process Name', 'Unit Points', 'Planned', 'Implemented', 'Total Points'],
      rows.map((r) => [
        r.process_type,
        r.process_id,
        r.process_name,
        r.points,
        r.planned,
        r.actual,
        r.total_points
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            My Consolidation ({scope === 'year' ? `Full Year ${year}` : `${MONTHS[monthIndex]} ${year}`})
          </h2>
          <p className="text-xs text-slate-500">
            Planned: <b>{totals.planned}</b> • Implemented: <b>{totals.actual}</b> • Points: <b>{totals.points}</b>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`px-3 py-1 text-xs font-medium rounded-lg ${
                scope === 'month' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => setScope('year')}
              className={`px-3 py-1 text-xs font-medium rounded-lg ${
                scope === 'year' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Full Year {year}
            </button>
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading consolidation...</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">ID</th>
                <th className="py-2.5 px-3">Process</th>
                <th className="py-2.5 px-3 text-right">Pts/Unit</th>
                <th className="py-2.5 px-3 text-right">Planned</th>
                <th className="py-2.5 px-3 text-right">Actual</th>
                <th className="py-2.5 px-3 text-right">Total Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.process_id} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        r.process_type === 'Pri'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.process_type}
                    </span>
                  </td>
                  <td className="py-2 px-3 font-mono font-medium text-slate-800">{r.process_id}</td>
                  <td className="py-2 px-3 text-slate-800">{r.process_name}</td>
                  <td className="py-2 px-3 text-right text-slate-500">{r.points}</td>
                  <td className="py-2 px-3 text-right font-medium text-blue-700">{r.planned}</td>
                  <td className="py-2 px-3 text-right font-medium text-emerald-700">{r.actual}</td>
                  <td className="py-2 px-3 text-right font-semibold text-slate-900">{r.total_points}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-900 text-white font-semibold">
                <td colSpan={4} className="py-2.5 px-3">Grand Total</td>
                <td className="py-2.5 px-3 text-right">{totals.planned}</td>
                <td className="py-2.5 px-3 text-right">{totals.actual}</td>
                <td className="py-2.5 px-3 text-right">{totals.points}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  );
}