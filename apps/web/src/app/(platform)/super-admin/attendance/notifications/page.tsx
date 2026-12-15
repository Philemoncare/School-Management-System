'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Loader2, RefreshCw, Smartphone, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function SuperAdminAttendanceNotificationsPage() {
  const [data, setData] = useState<any>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setData(await apiFetch(`/super-admin/attendance/notifications/overview?days=${days}`));
    } catch (err: any) {
      setError(err?.message || 'Could not load platform attendance notification monitoring.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [days]);

  const totals = data?.totals || {};
  const byStatus = totals.byStatus || {};
  const schools: any[] = data?.schoolsWithAlerts || [];
  const balances: any[] = data?.smsBalances || [];
  const failures: any[] = data?.recentFailures || [];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-forest-700">Platform Attendance</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-charcoal-900">Attendance Notifications</h1>
          <p className="mt-1 text-sm font-medium text-warm-500">
            Platform-wide guardian alert delivery and SMS usage monitoring.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="rounded-lg border border-warm-200 bg-card px-3 py-2 text-xs font-semibold text-charcoal-900"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}>
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm font-semibold text-warm-500">
          <Loader2 className="animate-spin" size={18} /> Loading platform monitoring…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {[
              { label: 'Total alerts', value: totals.notifications ?? 0 },
              { label: 'Sent', value: byStatus.SENT ?? 0 },
              { label: 'Delivered', value: byStatus.DELIVERED ?? 0 },
              { label: 'Failed', value: byStatus.FAILED ?? 0 },
              { label: 'SMS credits used', value: totals.smsCreditsUsed ?? 0 },
            ].map((card) => (
              <div key={card.label} className="rounded-2xl border border-warm-200 bg-card p-4 shadow-xs">
                <p className="text-[10px] font-bold uppercase tracking-wider text-warm-500">{card.label}</p>
                <p className="mt-1 text-2xl font-bold text-charcoal-900">{card.value}</p>
              </div>
            ))}
          </div>

          <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="border-b border-warm-100 p-4">
              <h2 className="text-sm font-bold text-charcoal-900">School breakdown</h2>
              <p className="text-xs text-warm-500">Guardian alerts and SMS usage by school</p>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-warm-100 text-xs">
                <thead className="bg-ivory-50 text-[10px] font-bold uppercase tracking-wider text-warm-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left">School</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Sent</th>
                    <th className="px-4 py-2.5 text-right">Delivered</th>
                    <th className="px-4 py-2.5 text-right">Failed</th>
                    <th className="px-4 py-2.5 text-right">SMS</th>
                    <th className="px-4 py-2.5 text-right">SMS credits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {schools.map((school) => (
                    <tr key={school.schoolId}>
                      <td className="px-4 py-2.5 font-semibold text-charcoal-900">{school.schoolName} <span className="text-warm-400">({school.schoolCode})</span></td>
                      <td className="px-4 py-2.5 text-right">{school.total}</td>
                      <td className="px-4 py-2.5 text-right">{school.sent}</td>
                      <td className="px-4 py-2.5 text-right text-success-700">{school.delivered}</td>
                      <td className="px-4 py-2.5 text-right text-danger-700">{school.failed}</td>
                      <td className="px-4 py-2.5 text-right">{school.sms}</td>
                      <td className="px-4 py-2.5 text-right">{school.smsCreditsUsed}</td>
                    </tr>
                  ))}
                  {schools.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-warm-500">No attendance alerts in this window.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
              <div className="border-b border-warm-100 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                  <Smartphone size={15} className="text-forest-700" /> School SMS balances
                </h2>
              </div>
              <div className="max-h-80 overflow-y-auto">
                <table className="min-w-full divide-y divide-warm-100 text-xs">
                  <tbody className="divide-y divide-warm-100">
                    {balances.map((school) => (
                      <tr key={school.id}>
                        <td className="px-4 py-2.5 font-semibold text-charcoal-900">{school.name} <span className="text-warm-400">({school.code})</span></td>
                        <td className="px-4 py-2.5 text-right font-bold text-forest-700">{Number(school.smsCreditBalance).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
              <div className="border-b border-warm-100 p-4">
                <h2 className="text-sm font-bold text-charcoal-900">Recent delivery failures</h2>
              </div>
              <div className="max-h-80 divide-y divide-warm-100 overflow-y-auto">
                {failures.map((item) => (
                  <div key={item.id} className="p-3 text-xs">
                    <p className="font-bold text-charcoal-900">
                      {item.school?.name || 'School'} · {item.recipientName} · {item.event || 'Alert'}
                    </p>
                    <p className="mt-0.5 text-danger-700">{item.failureReason || 'Delivery failed'}</p>
                  </div>
                ))}
                {failures.length === 0 && (
                  <p className="p-6 text-center text-xs text-warm-500">No recent failures.</p>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
