'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { collectUserRoles } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import {
  Activity,
  ClipboardList,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Users,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Menu,
  CheckSquare,
  Sparkles,
  Calendar,
  UserCheck,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const PRIORITY_STYLES: Record<string, string> = {
  LOW: 'bg-forest-50 text-forest-800 border-forest-200',
  MEDIUM: 'bg-amber-50 text-amber-800 border-amber-200',
  HIGH: 'bg-terracotta-50 text-terracotta-800 border-terracotta-200',
  URGENT: 'bg-danger-50 text-danger-800 border-danger-200',
};

const STATUS_STYLES: Record<string, string> = {
  ASSIGNED: 'bg-forest-50 text-forest-800 border-forest-200',
  ACKNOWLEDGED: 'bg-amber-50 text-amber-800 border-amber-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-800 border-blue-200',
  SUBMITTED_FOR_REVIEW: 'bg-purple-50 text-purple-800 border-purple-200',
  COMPLETED: 'bg-success-50 text-success-800 border-success-200',
  RETURNED_FOR_REVISION: 'bg-warning-50 text-warning-800 border-warning-200',
  OVERDUE: 'bg-danger-50 text-danger-800 border-danger-200',
  CANCELLED: 'bg-muted text-muted-foreground border-border',
};

const CATEGORY_OPTIONS = [
  'Student Registration',
  'Attendance Management',
  'Examination Preparation',
  'Marks Entry',
  'Lesson Preparation',
  'Class Supervision',
  'Report Submission',
  'Parent Communication',
  'Administrative Duties',
  'Other',
];

type TeacherTask = {
  id: string;
  title: string;
  description?: string | null;
  category: string;
  priority: string;
  status: string;
  instructions?: string | null;
  assignedById: string;
  assignedToId: string;
  classId?: string | null;
  sectionId?: string | null;
  subjectId?: string | null;
  startDate: string;
  dueDate: string;
  completedAt?: string | null;
  completionNote?: string | null;
  createdAt: string;
  updatedAt: string;
  assignedBy: { id: string; firstName: string; lastName: string; email: string };
  assignedTo: { id: string; firstName: string; lastName: string; email: string };
  class?: { id: string; name: string; code: string } | null;
  section?: { id: string; name: string; code: string } | null;
  subject?: { id: string; name: string; code: string } | null;
};

type TaskStats = {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  overdue: number;
  submittedForReview: number;
  returnedForRevision: number;
  cancelled: number;
};

export default function TeacherTasksPage() {
  const { user, activeSchoolId } = useAuth();
  const roles = useMemo(() => collectUserRoles(user, activeSchoolId), [
    user,
    activeSchoolId,
  ]);
  const canManage = roles.some(
    (r) => ['SCHOOL_ADMIN', 'PRINCIPAL', 'HR_OFFICER', 'HR', 'ADMIN'].includes(r),
  );

  const [tasks, setTasks] = useState<TeacherTask[]>([]);
  const [stats, setStats] = useState<TaskStats | null>(null);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterAssignee, setFilterAssignee] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    category: 'Administrative Duties',
    priority: 'MEDIUM',
    instructions: '',
    assignedToId: '',
    classId: '',
    sectionId: '',
    subjectId: '',
    startDate: '',
    dueDate: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (filterStatus) params.set('status', filterStatus);
      if (filterPriority) params.set('priority', filterPriority);
      if (filterAssignee) params.set('assignedToId', filterAssignee);

      const [tasksData, statsData, teachersData] = await Promise.all([
        apiFetch(`/teacher-tasks?${params.toString()}`),
        apiFetch('/teacher-tasks/stats'),
        apiFetch('/staff'),
      ]);
      setTasks(Array.isArray(tasksData?.items) ? tasksData.items : Array.isArray(tasksData) ? tasksData : []);
      setStats(statsData);
      setTeachers(Array.isArray(teachersData) ? teachersData : Array.isArray(teachersData?.items) ? teachersData.items : []);
    } catch (err: any) {
      setError(err.message || 'Unable to load tasks');
    } finally {
      setLoading(false);
    }
  }, [search, filterStatus, filterPriority, filterAssignee]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      const needle = search.toLowerCase();
      const matchesSearch =
        !needle ||
        t.title.toLowerCase().includes(needle) ||
        (t.description || '').toLowerCase().includes(needle) ||
        (t.assignedTo?.firstName || '').toLowerCase().includes(needle) ||
        (t.assignedTo?.lastName || '').toLowerCase().includes(needle);
      return matchesSearch;
    });
  }, [tasks, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/teacher-tasks', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          classId: createForm.classId || undefined,
          sectionId: createForm.sectionId || undefined,
          subjectId: createForm.subjectId || undefined,
        }),
      });
      setShowCreateModal(false);
      setCreateForm({
        title: '',
        description: '',
        category: 'Administrative Duties',
        priority: 'MEDIUM',
        instructions: '',
        assignedToId: '',
        classId: '',
        sectionId: '',
        subjectId: '',
        startDate: '',
        dueDate: '',
      });
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to create task');
    }
  };

  const handleUpdateStatus = async (
    taskId: string,
    status: string,
  ) => {
    setError('');
    try {
      await apiFetch(`/teacher-tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to update task');
    }
  };

  const handleDelete = async (taskId: string) => {
    if (
      !(await confirmAction({
        title: 'Delete this task?',
        description: 'This cannot be undone.',
        confirmLabel: 'Delete task',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setError('');
    try {
      await apiFetch(`/teacher-tasks/${taskId}`, { method: 'DELETE' });
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to delete task');
    }
  };

  if (loading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-forest-700" />
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Loading Task Workspace…
        </p>
      </div>
    );
  }

  const isOverdue = (task: TeacherTask) =>
    !['COMPLETED', 'CANCELLED'].includes(task.status) &&
    new Date(task.dueDate) < new Date();

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <CheckSquare className="w-4 h-4 text-forest-700" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-forest-800 bg-forest-50 border border-forest-200 px-2.5 py-0.5 rounded-full">
              Workforce Operations
            </span>
          </div>
          <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
            Task Management & Assignments
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Assign, track, and audit operational tasks for teachers and administrative staff.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button onClick={loadData} variant="outline" size="sm" className="gap-2 font-bold">
            <RefreshCw size={14} /> Refresh
          </Button>
          {canManage && (
            <Button
              onClick={() => setShowCreateModal(true)}
              className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-2 shadow-xs"
            >
              <Plus size={16} /> Create New Task
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-danger-200 bg-danger-50 p-4 text-xs font-bold text-danger-700 flex items-center gap-2">
          <AlertTriangle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Stats Grid */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Total Tasks"
            value={stats.total}
            sub="Assigned tasks"
            icon={<ClipboardList className="w-5 h-5 text-forest-700" />}
            color="bg-forest-50"
          />
          <StatCard
            title="Pending & In Progress"
            value={(stats.pending || 0) + (stats.inProgress || 0)}
            sub={`${stats.inProgress || 0} active now`}
            icon={<Activity className="w-5 h-5 text-amber-700" />}
            color="bg-amber-50"
          />
          <StatCard
            title="Completed"
            value={stats.completed || 0}
            sub="Successfully finished"
            icon={<CheckCircle2 className="w-5 h-5 text-success-700" />}
            color="bg-success-50"
          />
          <StatCard
            title="Overdue"
            value={stats.overdue || 0}
            sub="Past due date"
            icon={<Clock className="w-5 h-5 text-danger-700" />}
            color="bg-danger-50"
          />
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
        <div className="sm:col-span-1">
          <Input
            placeholder="Search tasks by title, description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search size={16} />}
          />
        </div>
        <div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full h-10 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground outline-hidden focus:ring-2 focus:ring-forest-600"
          >
            <option value="">All Statuses</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="SUBMITTED_FOR_REVIEW">Submitted for Review</option>
            <option value="COMPLETED">Completed</option>
            <option value="RETURNED_FOR_REVISION">Returned for Revision</option>
            <option value="OVERDUE">Overdue</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
        <div>
          <select
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
            className="w-full h-10 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground outline-hidden focus:ring-2 focus:ring-forest-600"
          >
            <option value="">All Staff Assignees</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.firstName} {t.lastName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tasks Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-border/60">
            <thead className="bg-muted/30">
              <tr>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Task Details</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Assigned Staff</th>
                <th className="px-5 py-4 text-left text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Category</th>
                <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Priority</th>
                <th className="px-5 py-4 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Due Date</th>
                <th className="px-5 py-4 text-right text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-16 text-center text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    No task records match your criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((task) => {
                  const overdue = isOverdue(task);
                  return (
                    <tr
                      key={task.id}
                      className={`hover:bg-muted/20 transition-colors ${
                        overdue ? 'bg-danger-50/30' : ''
                      }`}
                    >
                      <td className="px-5 py-4">
                        <div className="text-xs font-bold text-foreground truncate max-w-xs">
                          {task.title}
                        </div>
                        {task.description && (
                          <p className="text-[11px] font-medium text-muted-foreground truncate max-w-xs mt-0.5">
                            {task.description}
                          </p>
                        )}
                        <p className="text-[10px] font-semibold text-muted-foreground mt-1">
                          By: {task.assignedBy?.firstName ? `${task.assignedBy.firstName} ${task.assignedBy.lastName}` : 'System Admin'}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <div className="text-xs font-bold text-foreground">
                          {task.assignedTo?.firstName} {task.assignedTo?.lastName}
                        </div>
                        <p className="text-[10px] font-medium text-muted-foreground">
                          {task.assignedTo?.email}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-xs font-semibold text-foreground">
                        {task.category}
                      </td>
                      <td className="px-5 py-4 text-center">
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${PRIORITY_STYLES[task.priority] || 'bg-muted text-muted-foreground'}`}>
                          {task.priority}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-center">
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${STATUS_STYLES[task.status] || 'bg-muted text-muted-foreground'}`}>
                          {task.status?.replace(/_/g, ' ')}
                        </span>
                        {overdue && (
                          <span className="text-[9px] font-black text-danger-700 uppercase tracking-wider mt-1 block">
                            Overdue
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right text-xs font-bold text-foreground">
                        {new Date(task.dueDate).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {canManage && (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() =>
                                handleUpdateStatus(
                                  task.id,
                                  task.status === 'COMPLETED' ? 'IN_PROGRESS' : 'COMPLETED',
                                )
                              }
                              className="font-bold"
                            >
                              {task.status === 'COMPLETED' ? 'Reopen' : 'Complete'}
                            </Button>
                          )}
                          {canManage && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => handleDelete(task.id)}
                              className="text-danger-600 hover:bg-danger-50"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Task Modal */}
      {showCreateModal && (
        <Modal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          title="Create & Assign New Task"
          size="lg"
          footerActions={
            <>
              <Button variant="outline" onClick={() => setShowCreateModal(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleCreate}
                className="bg-forest-700 hover:bg-forest-800 text-white font-bold gap-1.5"
              >
                <Plus size={16} /> Create Task
              </Button>
            </>
          }
        >
          <form onSubmit={handleCreate} className="space-y-4">
            {error && (
              <div className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-xs font-bold text-danger-700">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Task Title *"
                value={createForm.title}
                onChange={(e) =>
                  setCreateForm({ ...createForm, title: e.target.value })
                }
                placeholder="e.g. Prepare Term 1 Examination Papers"
              />
              <Select
                label="Priority"
                value={createForm.priority}
                options={[
                  { value: 'LOW', label: 'Low' },
                  { value: 'MEDIUM', label: 'Medium' },
                  { value: 'HIGH', label: 'High' },
                  { value: 'URGENT', label: 'Urgent' },
                ]}
                onChange={(e) =>
                  setCreateForm({ ...createForm, priority: e.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Category"
                value={createForm.category}
                options={CATEGORY_OPTIONS.map((cat) => ({ value: cat, label: cat }))}
                onChange={(e) =>
                  setCreateForm({ ...createForm, category: e.target.value })
                }
              />
              <Select
                label="Assign To Staff *"
                value={createForm.assignedToId}
                options={[
                  { value: '', label: 'Select staff member...' },
                  ...teachers.map((t) => ({
                    value: t.id,
                    label: `${t.firstName} ${t.lastName} (${t.email || 'Staff'})`,
                  })),
                ]}
                onChange={(e) =>
                  setCreateForm({ ...createForm, assignedToId: e.target.value })
                }
              />
            </div>

            <Textarea
              label="Task Detailed Instructions"
              rows={3}
              value={createForm.instructions}
              onChange={(e) =>
                setCreateForm({ ...createForm, instructions: e.target.value })
              }
              placeholder="Provide detailed instructions, requirements, or guidelines for this assignment..."
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                type="date"
                label="Start Date"
                value={createForm.startDate}
                onChange={(e) =>
                  setCreateForm({ ...createForm, startDate: e.target.value })
                }
              />
              <Input
                type="date"
                label="Due Date *"
                value={createForm.dueDate}
                onChange={(e) =>
                  setCreateForm({ ...createForm, dueDate: e.target.value })
                }
              />
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function StatCard({ title, value, sub, icon, color }: { title: string; value: string | number; sub: string; icon: React.ReactNode; color: string }) {
  return (
    <div className="flex flex-col justify-between rounded-2xl border border-border/80 bg-card p-5 shadow-2xs">
      <div className="flex items-start justify-between">
        <div className={`rounded-xl p-3 ${color}`}>{icon}</div>
      </div>
      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
        <p className="mt-1 text-3xl font-black tracking-tight text-foreground">{value}</p>
        <p className="mt-1 text-[11px] font-medium text-muted-foreground">{sub}</p>
      </div>
    </div>
  );
}
