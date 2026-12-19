'use client';

import { useEffect, useState } from 'react';
import {
  Users,
  Clock,
  Search,
  ArrowRight,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useApi } from '@/hooks/use-api';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { formatDistanceToNow } from 'date-fns';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function ClinicQueue() {
  const api = useApi();
  const [queue, setQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const fetchQueue = async () => {
    try {
      const res = await api.get('/health/queue');
      setQueue(res || []);
    } catch (error) {
      console.error('Failed to fetch queue', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, [api]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchQueue();
  };

  const handleUpdateStatus = async (visitId: string, status: string) => {
    try {
      await api.patch(`/health/visits/${visitId}`, { status });
      setQueue(prev => prev.map(v => v.id === visitId ? { ...v, status } : v).filter(v => ['CHECKED_IN', 'ASSESSMENT', 'OBSERVATION'].includes(status)));
    } catch (error) {
      console.error('Failed to update status', error);
    }
  };

  const filteredQueue = queue.filter(visit => {
    if (!search.trim()) return true;
    const student = visit.profile?.student;
    const name = `${student?.firstName || ''} ${student?.lastName || ''}`.toLowerCase();
    const num = (student?.studentNumber || '').toLowerCase();
    const q = search.toLowerCase();
    return name.includes(q) || num.includes(q);
  });

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl flex items-center gap-2">
            <Users className="text-forest-500" /> Clinic Queue
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Real-time management of checked-in clinic visitors and active assessments.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} className="gap-2">
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Badge variant="outline" className="text-sm py-1 px-3">
            {queue.length} {queue.length === 1 ? 'Student Waiting' : 'Students Waiting'}
          </Badge>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student name or ID..."
            className="pl-9"
          />
        </div>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Visit Type</TableHead>
                <TableHead>Wait Time</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12">
                    <Loader2 className="animate-spin mx-auto text-forest-600" size={28} />
                  </TableCell>
                </TableRow>
              ) : filteredQueue.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12 text-muted-foreground">
                    <Users className="mx-auto h-8 w-8 text-muted-foreground/50 mb-2" />
                    {search ? 'No waiting students match your search.' : 'The clinic queue is currently empty'}
                  </TableCell>
                </TableRow>
              ) : (
                filteredQueue.map((visit) => (
                  <TableRow key={visit.id}>
                    <TableCell className="font-medium">
                      <div>{visit.profile?.student?.firstName} {visit.profile?.student?.lastName}</div>
                      <div className="text-xs text-muted-foreground">{visit.profile?.student?.studentNumber}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{visit.visitType}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 text-sm">
                        <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                        {formatDistanceToNow(new Date(visit.checkInAt), { addSuffix: true })}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={
                        visit.status === 'CHECKED_IN' ? 'bg-warning-100 text-warning-800 border-warning-200' :
                        visit.status === 'ASSESSMENT' ? 'bg-sage-100 text-forest-900 border-forest-200' :
                        'bg-terracotta-100 text-terracotta-800 border-terracotta-200'
                      }>
                        {visit.status?.replace('_', ' ')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {visit.status === 'CHECKED_IN' && (
                          <Button size="sm" onClick={() => handleUpdateStatus(visit.id, 'ASSESSMENT')}>
                            Start Assessment
                          </Button>
                        )}
                        {visit.status === 'ASSESSMENT' && (
                          <Button size="sm" variant="outline" onClick={() => handleUpdateStatus(visit.id, 'OBSERVATION')}>
                            To Observation
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="gap-1">
                          View <ArrowRight className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
