'use client';

import React, { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Loader2, RefreshCw, Smartphone, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/layout/page-header';
import {
  TableContainer,
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableCell,
  TableEmptyRow,
} from '@/components/ui/table';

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
      <PageHeader
        badge="Platform Attendance"
        title="Attendance Notifications"
        description="Platform-wide guardian alert delivery and SMS usage monitoring."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={String(days)} onChange={(event) => setDays(Number(event.target.value))}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}>
              Refresh
            </Button>
          </div>
        }
      />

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

          <Card>
            <CardHeader className="border-b border-warm-100">
              <CardTitle className="text-sm">School breakdown</CardTitle>
              <p className="text-xs text-warm-500">Guardian alerts and SMS usage by school</p>
            </CardHeader>
            <CardContent className="p-0">
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>School</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="text-right">Sent</TableHead>
                      <TableHead className="text-right">Delivered</TableHead>
                      <TableHead className="text-right">Failed</TableHead>
                      <TableHead className="text-right">SMS</TableHead>
                      <TableHead className="text-right">SMS credits</TableHead>
                    </TableRow>
                  </TableHeader>
                  <tbody className="divide-y divide-warm-100">
                    {schools.length === 0 ? (
                      <TableEmptyRow colSpan={7}>No attendance alerts in this window.</TableEmptyRow>
                    ) : (
                      schools.map((school) => (
                        <TableRow key={school.schoolId}>
                          <TableCell className="font-semibold text-charcoal-900">
                            {school.schoolName} <span className="text-warm-400">({school.schoolCode})</span>
                          </TableCell>
                          <TableCell className="text-right">{school.total}</TableCell>
                          <TableCell className="text-right">{school.sent}</TableCell>
                          <TableCell className="text-right text-success-700">{school.delivered}</TableCell>
                          <TableCell className="text-right text-danger-700">{school.failed}</TableCell>
                          <TableCell className="text-right">{school.sms}</TableCell>
                          <TableCell className="text-right">{school.smsCreditsUsed}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </tbody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="border-b border-warm-100">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Smartphone size={15} className="text-forest-700" /> School SMS balances
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-80 overflow-y-auto p-0">
                <TableContainer>
                  <Table>
                    <tbody className="divide-y divide-warm-100">
                      {balances.map((school) => (
                        <TableRow key={school.id}>
                          <TableCell className="font-semibold text-charcoal-900">
                            {school.name} <span className="text-warm-400">({school.code})</span>
                          </TableCell>
                          <TableCell className="text-right font-bold text-forest-700">
                            {Number(school.smsCreditBalance).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))}
                    </tbody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-warm-100">
                <CardTitle className="text-sm">Recent delivery failures</CardTitle>
              </CardHeader>
              <CardContent className="max-h-80 divide-y divide-warm-100 overflow-y-auto p-0">
                {failures.length === 0 ? (
                  <p className="p-6 text-center text-xs text-warm-500">No recent failures.</p>
                ) : (
                  failures.map((item) => (
                    <div key={item.id} className="p-3 text-xs">
                      <p className="font-bold text-charcoal-900">
                        {item.school?.name || 'School'} · {item.recipientName} · {item.event || 'Alert'}
                      </p>
                      <p className="mt-0.5 text-danger-700">{item.failureReason || 'Delivery failed'}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
