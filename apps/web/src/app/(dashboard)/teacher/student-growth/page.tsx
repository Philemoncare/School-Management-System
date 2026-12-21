'use client';

import { confirmAction } from '@/components/ui/confirm-dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { useAuth } from '@/context/auth-context';
import { showFeedback } from '@/components/layout/global-feedback';
import { Modal } from '@/components/ui/modal';
import {
  formatPercent,
  formatShortDate,
  TrendPill,
} from '@/components/progress/charts';
import {
  AlertCircle,
  Award,
  BookOpen,
  ClipboardList,
  ExternalLink,
  GraduationCap,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Target,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';

const FEEDBACK_CATEGORIES = ['FEEDBACK', 'PRAISE', 'IMPROVEMENT', 'CONDUCT', 'BEHAVIOUR', 'GENERAL'];
const ACHIEVEMENT_CATEGORIES = ['ACADEMIC', 'ATTENDANCE', 'SPORTS', 'LEADERSHIP', 'ARTS', 'COMMUNITY', 'EXTRACURRICULAR', 'OTHER'];
const RESOURCE_TYPES = ['NOTE', 'SLIDES', 'WORKSHEET', 'VIDEO', 'LINK', 'BOOK', 'OTHER'];

function Panel({
  title,
  description,
  icon,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-warm-100 p-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 shrink-0 text-forest-700">{icon}</span>
          <div>
            <h2 className="text-sm font-bold text-charcoal-900 sm:text-base">{title}</h2>
            {description && <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-warm-500">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export default function TeacherStudentGrowthPage() {
  const { activeSchoolId } = useAuth();
  const [students, setStudents] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [resources, setResources] = useState<any[]>([]);
  const [loadingLists, setLoadingLists] = useState(true);
  const [listError, setListError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [growth, setGrowth] = useState<any>(null);
  const [loadingGrowth, setLoadingGrowth] = useState(false);
  const [growthError, setGrowthError] = useState('');

  const [feedbackModal, setFeedbackModal] = useState(false);
  const [feedbackForm, setFeedbackForm] = useState({
    title: '',
    category: 'FEEDBACK',
    content: '',
    subjectId: '',
    visibleToStudent: true,
    visibleToGuardians: true,
  });
  const [achievementModal, setAchievementModal] = useState(false);
  const [achievementForm, setAchievementForm] = useState({
    title: '',
    category: 'ACADEMIC',
    description: '',
    achievedOn: new Date().toISOString().slice(0, 10),
    certificateUrl: '',
  });
  const [resourceModal, setResourceModal] = useState(false);
  const [resourceForm, setResourceForm] = useState({
    title: '',
    description: '',
    type: 'NOTE',
    url: '',
    classId: '',
    sectionId: '',
    subjectId: '',
  });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadLists = useCallback(async () => {
    if (!activeSchoolId) {
      setLoadingLists(false);
      return;
    }
    setLoadingLists(true);
    setListError('');
    try {
      const [studentRows, assignmentRows, resourceRows] = await Promise.all([
        apiFetch('/teacher-portal/students'),
        apiFetch('/teacher-portal/assignments'),
        apiFetch('/student-progress/resources'),
      ]);
      setStudents(Array.isArray(studentRows) ? studentRows : []);
      setAssignments(Array.isArray(assignmentRows) ? assignmentRows : []);
      setResources(Array.isArray(resourceRows) ? resourceRows : []);
    } catch (err: any) {
      setListError(err?.message || 'Could not load your classes and students.');
    } finally {
      setLoadingLists(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const loadGrowth = useCallback(async (studentId: string) => {
    if (!studentId) {
      setGrowth(null);
      return;
    }
    setLoadingGrowth(true);
    setGrowthError('');
    try {
      setGrowth(await apiFetch(`/student-progress/students/${studentId}`));
    } catch (err: any) {
      setGrowth(null);
      setGrowthError(err?.message || 'Could not load this student’s progress. You may only view students in your assigned classes.');
    } finally {
      setLoadingGrowth(false);
    }
  }, []);

  useEffect(() => {
    void loadGrowth(selectedStudentId);
  }, [selectedStudentId, loadGrowth]);

  const filteredStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return students.filter((row) => {
      if (!query) return true;
      const student = row.student || {};
      return `${student.firstName || ''} ${student.lastName || ''} ${student.studentNumber || ''} ${row.class?.name || ''} ${row.section?.name || ''}`
        .toLowerCase()
        .includes(query);
    });
  }, [students, search]);

  const selectedEnrollment = students.find((row) => (row.student?.id || row.studentId) === selectedStudentId);
  const subjects = growth?.subjectPerformance || [];
  const growthSubjects = subjects.filter((row: any) => row.currentPercentage !== null);

  const classOptions = useMemo(() => {
    const map = new Map<string, any>();
    assignments.forEach((assignment: any) => {
      const clazz = assignment.section?.class;
      if (clazz?.id) map.set(clazz.id, clazz);
    });
    return Array.from(map.values());
  }, [assignments]);

  const sectionOptions = useMemo(() => {
    const map = new Map<string, any>();
    assignments
      .filter((assignment: any) => !resourceForm.classId || assignment.section?.classId === resourceForm.classId)
      .forEach((assignment: any) => {
        if (assignment.section?.id) map.set(assignment.section.id, assignment.section);
      });
    return Array.from(map.values());
  }, [assignments, resourceForm.classId]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, any>();
    assignments.forEach((assignment: any) => {
      if (assignment.subject?.id) map.set(assignment.subject.id, assignment.subject);
    });
    return Array.from(map.values());
  }, [assignments]);

  const managedSubjects = useMemo(() => {
    const map = new Map<string, any>();
    assignments.forEach((assignment: any) => {
      if (assignment.subject?.id) map.set(assignment.subject.id, { id: assignment.subject.id, name: assignment.subject.name });
    });
    (growth?.subjectPerformance || []).forEach((subject: any) => {
      if (subject.subjectId) map.set(subject.subjectId, { id: subject.subjectId, name: subject.subjectName });
    });
    return Array.from(map.values());
  }, [assignments, growth]);

  function openFeedbackModal() {
    setFeedbackForm({
      title: '',
      category: 'FEEDBACK',
      content: '',
      subjectId: '',
      visibleToStudent: true,
      visibleToGuardians: true,
    });
    setFormError('');
    setFeedbackModal(true);
  }

  function openAchievementModal() {
    setAchievementForm({
      title: '',
      category: 'ACADEMIC',
      description: '',
      achievedOn: new Date().toISOString().slice(0, 10),
      certificateUrl: '',
    });
    setFormError('');
    setAchievementModal(true);
  }

  function openResourceModal() {
    const enrollment = selectedEnrollment;
    const matching = assignments.find(
      (assignment: any) =>
        assignment.section?.id === enrollment?.sectionId || assignment.section?.classId === enrollment?.classId,
    );
    setResourceForm({
      title: '',
      description: '',
      type: 'NOTE',
      url: '',
      classId: enrollment?.classId || matching?.section?.classId || '',
      sectionId: enrollment?.sectionId || matching?.section?.id || '',
      subjectId: matching?.subjectId || '',
    });
    setFormError('');
    setResourceModal(true);
  }

  async function submitFeedback() {
    if (!selectedStudentId) return;
    if (!feedbackForm.content.trim()) {
      setFormError('Write the feedback or remark before publishing.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      await apiFetch(`/student-progress/students/${selectedStudentId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          title: feedbackForm.title.trim() || null,
          category: feedbackForm.category,
          content: feedbackForm.content.trim(),
          subjectId: feedbackForm.subjectId || null,
          status: 'PUBLISHED',
          visibleToStudent: feedbackForm.visibleToStudent,
          visibleToGuardians: feedbackForm.visibleToGuardians,
        }),
      });
      showFeedback('SUCCESS', 'Feedback published to the student portal.');
      setFeedbackModal(false);
      await loadGrowth(selectedStudentId);
    } catch (err: any) {
      setFormError(err?.message || 'Could not publish feedback.');
    } finally {
      setSaving(false);
    }
  }

  async function submitAchievement() {
    if (!selectedStudentId) return;
    if (!achievementForm.title.trim()) {
      setFormError('Achievement title is required.');
      return;
    }
    if (achievementForm.certificateUrl.trim() && !/^https?:\/\//i.test(achievementForm.certificateUrl.trim())) {
      setFormError('Certificate link must start with http:// or https://.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      await apiFetch(`/student-progress/students/${selectedStudentId}/achievements`, {
        method: 'POST',
        body: JSON.stringify({
          title: achievementForm.title.trim(),
          category: achievementForm.category,
          description: achievementForm.description.trim() || null,
          achievedOn: achievementForm.achievedOn || undefined,
          certificateUrl: achievementForm.certificateUrl.trim() || null,
          status: 'PUBLISHED',
        }),
      });
      showFeedback('SUCCESS', 'Achievement recorded.');
      setAchievementModal(false);
      await loadGrowth(selectedStudentId);
    } catch (err: any) {
      setFormError(err?.message || 'Could not save the achievement.');
    } finally {
      setSaving(false);
    }
  }

  async function submitResource() {
    if (!resourceForm.title.trim()) {
      setFormError('Resource title is required.');
      return;
    }
    if (!/^https?:\/\//i.test(resourceForm.url.trim())) {
      setFormError('Resource link must start with http:// or https://.');
      return;
    }
    if (!resourceForm.classId && !resourceForm.subjectId) {
      setFormError('Choose the class or subject this resource is for.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      await apiFetch('/student-progress/resources', {
        method: 'POST',
        body: JSON.stringify({
          title: resourceForm.title.trim(),
          description: resourceForm.description.trim() || null,
          type: resourceForm.type,
          url: resourceForm.url.trim(),
          classId: resourceForm.classId || null,
          sectionId: resourceForm.sectionId || null,
          subjectId: resourceForm.subjectId || null,
          status: 'PUBLISHED',
        }),
      });
      showFeedback('SUCCESS', 'Learning resource shared with students.');
      setResourceModal(false);
      await Promise.all([loadLists(), selectedStudentId ? loadGrowth(selectedStudentId) : Promise.resolve()]);
    } catch (err: any) {
      setFormError(err?.message || 'Could not share the resource.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteFeedback(id: string) {
    if (
      !(await confirmAction({
        title: 'Delete this feedback?',
        description: 'Students and guardians will no longer see it.',
        confirmLabel: 'Delete feedback',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusyId(id);
    try {
      await apiFetch(`/student-progress/feedback/${id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Feedback removed.');
      await loadGrowth(selectedStudentId);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not delete feedback.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteAchievement(id: string) {
    if (!selectedStudentId) return;
    if (
      !(await confirmAction({
        title: 'Delete this achievement record?',
        description: 'This cannot be undone.',
        confirmLabel: 'Delete achievement',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusyId(id);
    try {
      await apiFetch(`/student-progress/students/${selectedStudentId}/achievements/${id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Achievement removed.');
      await loadGrowth(selectedStudentId);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not delete the achievement.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteResource(id: string) {
    if (
      !(await confirmAction({
        title: 'Delete this learning resource?',
        description: 'It will be removed from the student portal.',
        confirmLabel: 'Delete resource',
        variant: 'danger',
      }))
    ) {
      return;
    }
    setBusyId(id);
    try {
      await apiFetch(`/student-progress/resources/${id}`, { method: 'DELETE' });
      showFeedback('SUCCESS', 'Resource removed.');
      await Promise.all([loadLists(), selectedStudentId ? loadGrowth(selectedStudentId) : Promise.resolve()]);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not delete the resource.');
    } finally {
      setBusyId(null);
    }
  }

  if (loadingLists && students.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-20 text-center">
        <RefreshCw size={26} className="animate-spin text-forest-700" />
        <p className="text-xs font-semibold text-warm-500">Loading your students and resources…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">Student Growth & Resources</h1>
            <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-warm-500">
              View verified progress for students in your assigned classes, publish teacher feedback and achievements, and share learning resources. Official scores and result records cannot be edited here.
            </p>
          </div>
          <button
            type="button"
            onClick={openResourceModal}
            className="inline-flex w-fit items-center gap-1.5 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2 text-xs font-bold text-forest-800 hover:bg-forest-100"
          >
            <Plus size={14} /> Share resource
          </button>
        </div>
        {listError && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
            <AlertCircle size={14} className="mt-0.5 shrink-0" /> {listError}
            <button type="button" onClick={() => void loadLists()} className="ml-auto font-bold underline">Retry</button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-4">
        {/* Student selector */}
        <aside className="space-y-4 xl:col-span-1">
          <div className="overflow-hidden rounded-2xl border border-warm-200 bg-card shadow-xs">
            <div className="border-b border-warm-100 p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-charcoal-900">
                  <Users size={16} className="text-forest-700" /> My Students
                </h2>
                <span className="rounded-full bg-ivory-100 px-2 py-0.5 text-[10px] font-bold text-warm-600">{students.length}</span>
              </div>
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-warm-200 bg-ivory-50 px-3 py-2">
                <Search size={14} className="text-warm-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name, class, ID…"
                  className="w-full bg-transparent text-xs font-medium text-charcoal-900 outline-hidden"
                />
              </div>
            </div>
            <div className="max-h-[460px] overflow-y-auto">
              {filteredStudents.length === 0 ? (
                <p className="p-4 text-center text-[11px] font-medium text-warm-500">
                  {students.length === 0 ? 'No active students are enrolled in your assigned sections.' : 'No students match your search.'}
                </p>
              ) : (
                <ul className="divide-y divide-warm-100">
                  {filteredStudents.map((row) => {
                    const student = row.student || {};
                    const id = student.id || row.studentId;
                    const active = id === selectedStudentId;
                    return (
                      <li key={row.id || id}>
                        <button
                          type="button"
                          onClick={() => setSelectedStudentId(id)}
                          className={`w-full px-4 py-3 text-left transition ${
                            active ? 'bg-sage-50/70' : 'hover:bg-ivory-50'
                          }`}
                        >
                          <p className={`truncate text-xs font-bold ${active ? 'text-forest-800' : 'text-charcoal-900'}`}>
                            {student.firstName} {student.lastName}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] font-semibold text-warm-500">
                            {student.studentNumber || 'No ID'} · {row.class?.name || 'Class'}
                            {row.section?.name ? ` / ${row.section.name}` : ''}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <Panel
            title="My shared resources"
            description="Resources you shared appear in the portal for students matching the selected class, section and subject."
            icon={<BookOpen size={17} />}
          >
            {resources.length === 0 ? (
              <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-3 text-center text-[11px] font-medium leading-relaxed text-warm-500">
                You have not shared any learning resources yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {resources.map((resource) => (
                  <li key={resource.id} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={resource.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-charcoal-900 hover:text-forest-700"
                      >
                        <span className="line-clamp-2">{resource.title}</span>
                        <ExternalLink size={11} className="shrink-0" />
                      </a>
                      <button
                        type="button"
                        disabled={busyId === resource.id}
                        onClick={() => void deleteResource(resource.id)}
                        className="shrink-0 rounded-lg border border-danger-200 bg-danger-50 p-1.5 text-danger-700 hover:bg-danger-100 disabled:opacity-50"
                        aria-label={`Delete ${resource.title}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                      {String(resource.type || 'LINK').replace(/_/g, ' ')}
                      {resource.subject?.name ? ` · ${resource.subject.name}` : ''}
                      {resource.status === 'DRAFT' ? ' · Draft' : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>

        {/* Student growth detail */}
        <div className="space-y-6 xl:col-span-3">
          {!selectedStudentId ? (
            <div className="rounded-2xl border border-dashed border-warm-200 bg-card p-10 text-center">
              <GraduationCap size={34} className="mx-auto mb-2 text-warm-300" />
              <p className="text-sm font-bold text-charcoal-900">Select a student to view their growth</p>
              <p className="mx-auto mt-1 max-w-md text-xs font-medium leading-relaxed text-warm-500">
                You can only access students in sections you are assigned to. Choose a student on the left to review verified academic progress, attendance, assignments and feedback.
              </p>
            </div>
          ) : loadingGrowth && !growth ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-warm-200 bg-card py-16 text-xs font-semibold text-warm-500">
              <Loader2 size={16} className="animate-spin text-forest-700" /> Loading student growth…
            </div>
          ) : growthError ? (
            <div className="rounded-2xl border border-danger-200 bg-danger-50 p-5">
              <div className="flex items-start gap-2 text-sm font-bold text-danger-800">
                <AlertCircle size={18} className="mt-0.5 shrink-0" /> {growthError}
              </div>
              <button
                type="button"
                onClick={() => void loadGrowth(selectedStudentId)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-danger-200 bg-card px-3 py-1.5 text-xs font-bold text-danger-700"
              >
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          ) : growth ? (
            <>
              <section className="rounded-2xl border border-warm-200 bg-card p-5 shadow-xs">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h2 className="text-lg font-black text-charcoal-900">{growth.student?.fullName || 'Student'}</h2>
                    <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-warm-500">
                      {growth.student?.studentNumber || 'No student ID'} · {growth.student?.className || 'No active class'}
                      {growth.student?.sectionName ? ` / ${growth.student.sectionName}` : ''}
                      {growth.student?.academicYearName ? ` · ${growth.student.academicYearName}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={openFeedbackModal}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-forest-800"
                    >
                      <MessageSquare size={14} /> Add feedback
                    </button>
                    <button
                      type="button"
                      onClick={openAchievementModal}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-warm-200 bg-ivory-50 px-3.5 py-2 text-xs font-bold text-warm-700 hover:bg-warm-100"
                    >
                      <Award size={14} /> Add achievement
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Overall average</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-charcoal-900">
                      {growth.summary?.hasAcademicData ? formatPercent(growth.summary.overallAverage, 1) : '-'}
                    </p>
                    {growth.summary?.hasAcademicData ? (
                      <div className="mt-1.5"><TrendPill direction={growth.summary.trend} delta={growth.summary.change} label={growth.summary.trendLabel} /></div>
                    ) : (
                      <p className="mt-1 text-[10px] font-medium text-warm-400">No verified scores yet</p>
                    )}
                  </div>
                  <div className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Attendance</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-charcoal-900">
                      {growth.attendance?.available ? formatPercent(growth.attendance.rate, 1) : '-'}
                    </p>
                    <p className="mt-1 text-[10px] font-medium text-warm-500">
                      {growth.attendance?.available ? `${growth.attendance.absent} absent · ${growth.attendance.late} late · ${growth.attendance.excused} excused` : 'No registers recorded'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Assignments</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-charcoal-900">
                      {growth.assignments?.available ? formatPercent(growth.assignments.completionRate, 0) : '-'}
                    </p>
                    <p className="mt-1 text-[10px] font-medium text-warm-500">
                      {growth.assignments?.available ? `${growth.assignments.completed}/${growth.assignments.total} submitted · ${growth.assignments.overdue} overdue` : 'No published assignments'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Class position</p>
                    <p className="mt-1 text-xl font-black tabular-nums text-charcoal-900">
                      {growth.summary?.classPosition ? `${growth.summary.classPosition.position}${growth.summary.classPosition.totalStudents ? ` / ${growth.summary.classPosition.totalStudents}` : ''}` : '-'}
                    </p>
                    <p className="mt-1 text-[10px] font-medium text-warm-500">
                      {growth.summary?.classPosition
                        ? growth.summary.classPosition.termName || 'Published ranking'
                        : growth.summary?.positionPolicyEnabled === false
                          ? 'Hidden by school reporting policy'
                          : 'Not published yet'}
                    </p>
                  </div>
                </div>
              </section>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Panel title="Insights" icon={<TrendingUp size={17} />}>
                  {(growth.insights || []).length === 0 ? (
                    <p className="text-xs font-medium text-warm-500">No insights available yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {growth.insights.map((insight: any, index: number) => (
                        <li key={`${insight.type}-${index}`} className="rounded-xl border border-warm-100 bg-ivory-50/40 p-3">
                          <p className="text-xs font-bold text-charcoal-900">{insight.title}</p>
                          <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">{insight.description}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Subject performance" icon={<ClipboardList size={17} />}>
                  {subjects.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-xs font-medium text-warm-500">
                      No verified subject scores are published for this student yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-warm-200 text-left">
                        <thead>
                          <tr>
                            {['Subject', 'Current', 'Change', 'Status'].map((heading) => (
                              <th key={heading} className="px-2 py-2 text-[10px] font-extrabold uppercase tracking-wider text-warm-400">{heading}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-warm-100">
                          {subjects.map((subject: any) => (
                            <tr key={subject.subjectId}>
                              <td className="px-2 py-2.5 text-xs font-bold text-charcoal-900">
                                {subject.subjectName}
                                <p className="text-[10px] font-semibold text-warm-400">{subject.source === 'SUBJECT_RESULT' ? 'Published result' : `${subject.assessmentsCount} assessments`}</p>
                              </td>
                              <td className="px-2 py-2.5 text-xs font-black tabular-nums text-charcoal-900">{formatPercent(subject.currentPercentage, 1)}</td>
                              <td className={`px-2 py-2.5 text-xs font-bold tabular-nums ${subject.change === null ? 'text-warm-400' : subject.change > 0 ? 'text-success-700' : subject.change < 0 ? 'text-danger-700' : 'text-warm-600'}`}>
                                {subject.change === null ? '-' : `${subject.change > 0 ? '+' : ''}${subject.change}`}
                              </td>
                              <td className="px-2 py-2.5">
                                {subject.needsImprovement ? (
                                  <span className="rounded-full border border-terracotta-200 bg-terracotta-50 px-2 py-0.5 text-[9px] font-bold text-terracotta-800">Needs support</span>
                                ) : subject.currentPercentage === null ? (
                                  <span className="text-[10px] font-semibold text-warm-400">No score</span>
                                ) : (
                                  <span className="text-[10px] font-bold text-forest-700">On track</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {growthSubjects.length === 0 && subjects.length > 0 && (
                    <p className="mt-2 text-[10px] font-medium text-warm-500">Subjects without verified scores are not treated as weak performance.</p>
                  )}
                </Panel>
              </div>

              <Panel
                title="Feedback & approved remarks"
                description="Published feedback is visible to students and, when enabled, linked guardians. Report card remarks appear here after publication."
                icon={<MessageSquare size={17} />}
                action={
                  <button
                    type="button"
                    onClick={openFeedbackModal}
                    className="inline-flex items-center gap-1 rounded-lg border border-forest-200 bg-forest-50 px-2.5 py-1.5 text-[10px] font-bold text-forest-800 hover:bg-forest-100"
                  >
                    <Plus size={12} /> Add
                  </button>
                }
              >
                {(growth.feedback || []).length === 0 ? (
                  <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                    No feedback published for this student yet.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {growth.feedback.map((item: any) => (
                      <li key={item.id} className="rounded-xl border border-warm-200 bg-ivory-50/40 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-charcoal-900">{item.title}</p>
                            <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                              {String(item.category || 'FEEDBACK').replace(/_/g, ' ')}
                              {item.subjectName ? ` · ${item.subjectName}` : ''}
                              {item.teacherName ? ` · ${item.teacherName}` : ''}
                              {item.source === 'REPORT_CARD' ? ' · Report card remark' : ''}
                            </p>
                          </div>
                          {item.source === 'FEEDBACK' && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void deleteFeedback(item.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-danger-200 bg-danger-50 px-2 py-1 text-[10px] font-bold text-danger-700 hover:bg-danger-100 disabled:opacity-50"
                            >
                              <Trash2 size={11} /> Delete
                            </button>
                          )}
                        </div>
                        <p className="mt-2 whitespace-pre-line text-xs font-medium leading-relaxed text-charcoal-800">{item.content}</p>
                        {item.publishedAt && <p className="mt-2 text-[10px] font-semibold text-warm-400">{formatShortDate(item.publishedAt)}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel
                title="Achievements & awards"
                description="Published achievements appear in the student and guardian portals."
                icon={<Award size={17} />}
                action={
                  <button
                    type="button"
                    onClick={openAchievementModal}
                    className="inline-flex items-center gap-1 rounded-lg border border-warm-200 bg-ivory-50 px-2.5 py-1.5 text-[10px] font-bold text-warm-700 hover:bg-warm-100"
                  >
                    <Plus size={12} /> Add
                  </button>
                }
              >
                {(growth.achievements || []).length === 0 ? (
                  <p className="rounded-xl border border-dashed border-warm-200 bg-ivory-50/40 p-4 text-center text-xs font-medium text-warm-500">
                    No achievements recorded for this student yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {growth.achievements.map((item: any) => (
                      <li key={item.id} className="flex items-start justify-between gap-3 rounded-xl border border-warm-200 bg-ivory-50/40 p-3.5">
                        <div>
                          <p className="text-xs font-bold text-charcoal-900">{item.title}</p>
                          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-warm-400">
                            {String(item.category || 'OTHER').replace(/_/g, ' ')} · {formatShortDate(item.achievedOn)}
                          </p>
                          {item.description && <p className="mt-1 text-[11px] font-medium text-warm-600">{item.description}</p>}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void deleteAchievement(item.id)}
                          className="shrink-0 rounded-lg border border-danger-200 bg-danger-50 p-2 text-danger-700 hover:bg-danger-100 disabled:opacity-50"
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel title="Goals & growth indicators" icon={<Target size={17} />}>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {(growth.growthIndicators || []).map((indicator: any) => (
                    <div key={indicator.key} className="rounded-xl border border-warm-200 bg-ivory-50/40 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-charcoal-900">{indicator.label}</p>
                        {indicator.available && indicator.value !== null && indicator.value !== undefined && (
                          <span className="text-xs font-black tabular-nums text-charcoal-900">{typeof indicator.value === 'number' ? indicator.value : indicator.value}</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-warm-400">{indicator.statusLabel}</p>
                      <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-500">{indicator.detail}</p>
                    </div>
                  ))}
                </div>
                {(growth.goals || []).length > 0 && (
                  <div className="mt-4 border-t border-warm-100 pt-4">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Student personal goals</p>
                    <ul className="mt-2 space-y-2">
                      {growth.goals.map((goal: any) => (
                        <li key={goal.id} className="flex items-center justify-between gap-2 rounded-xl border border-warm-100 bg-ivory-50/40 px-3 py-2">
                          <span className="text-xs font-bold text-charcoal-900">{goal.title}</span>
                          <span className="text-[10px] font-bold uppercase text-warm-500">{goal.status}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Panel>
            </>
          ) : null}
        </div>
      </div>

      {/* Feedback modal */}
      <Modal
        isOpen={feedbackModal}
        onClose={() => !saving && setFeedbackModal(false)}
        title="Publish teacher feedback"
        size="md"
        footerActions={
          <>
            <button type="button" disabled={saving} onClick={() => setFeedbackModal(false)} className="rounded-xl border border-warm-200 bg-card px-4 py-2 text-xs font-bold text-warm-600 disabled:opacity-50">Cancel</button>
            <button type="button" disabled={saving} onClick={() => void submitFeedback()} className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
              {saving && <Loader2 size={13} className="animate-spin" />} Publish feedback
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {formError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
              <AlertCircle size={14} className="mt-0.5 shrink-0" /> {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Title (optional)</span>
              <input value={feedbackForm.title} onChange={(event) => setFeedbackForm((prev) => ({ ...prev, title: event.target.value }))} maxLength={160} placeholder="e.g. Great improvement in algebra" className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500" />
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Category</span>
              <select value={feedbackForm.category} onChange={(event) => setFeedbackForm((prev) => ({ ...prev, category: event.target.value }))} className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500">
                {FEEDBACK_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Subject (optional)</span>
            <select value={feedbackForm.subjectId} onChange={(event) => setFeedbackForm((prev) => ({ ...prev, subjectId: event.target.value }))} className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500">
              <option value="">General / class teacher feedback</option>
              {managedSubjects.map((subject) => (
                <option key={subject.id} value={subject.id}>{subject.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Comment *</span>
            <textarea value={feedbackForm.content} onChange={(event) => setFeedbackForm((prev) => ({ ...prev, content: event.target.value }))} rows={4} maxLength={2000} placeholder="Share specific, constructive feedback about learning progress or conduct…" className="mt-1 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900 outline-hidden focus:border-forest-500" />
          </label>
          <div className="space-y-2 rounded-xl border border-warm-100 bg-ivory-50/60 p-3">
            <label className="flex items-center gap-2 text-[11px] font-bold text-charcoal-800">
              <input type="checkbox" checked={feedbackForm.visibleToStudent} onChange={(event) => setFeedbackForm((prev) => ({ ...prev, visibleToStudent: event.target.checked }))} className="h-4 w-4 rounded border-warm-300 accent-forest-700" />
              Visible to student
            </label>
            <label className="flex items-center gap-2 text-[11px] font-bold text-charcoal-800">
              <input type="checkbox" checked={feedbackForm.visibleToGuardians} onChange={(event) => setFeedbackForm((prev) => ({ ...prev, visibleToGuardians: event.target.checked }))} className="h-4 w-4 rounded border-warm-300 accent-forest-700" />
              Visible to linked guardians
            </label>
          </div>
          <p className="text-[10px] font-medium leading-relaxed text-warm-400">Feedback is published immediately with the current time and your teacher identity. Official score and result records are untouched.</p>
        </div>
      </Modal>

      {/* Achievement modal */}
      <Modal
        isOpen={achievementModal}
        onClose={() => !saving && setAchievementModal(false)}
        title="Record student achievement"
        size="md"
        footerActions={
          <>
            <button type="button" disabled={saving} onClick={() => setAchievementModal(false)} className="rounded-xl border border-warm-200 bg-card px-4 py-2 text-xs font-bold text-warm-600 disabled:opacity-50">Cancel</button>
            <button type="button" disabled={saving} onClick={() => void submitAchievement()} className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
              {saving && <Loader2 size={13} className="animate-spin" />} Save achievement
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {formError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
              <AlertCircle size={14} className="mt-0.5 shrink-0" /> {formError}
            </div>
          )}
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Achievement title *</span>
            <input value={achievementForm.title} onChange={(event) => setAchievementForm((prev) => ({ ...prev, title: event.target.value }))} maxLength={140} placeholder="e.g. Runner-up, Regional Science Quiz" className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500" />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Category</span>
              <select value={achievementForm.category} onChange={(event) => setAchievementForm((prev) => ({ ...prev, category: event.target.value }))} className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500">
                {ACHIEVEMENT_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Date achieved</span>
              <input type="date" value={achievementForm.achievedOn} onChange={(event) => setAchievementForm((prev) => ({ ...prev, achievedOn: event.target.value }))} className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500" />
            </label>
          </div>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Description (optional)</span>
            <textarea value={achievementForm.description} onChange={(event) => setAchievementForm((prev) => ({ ...prev, description: event.target.value }))} rows={3} maxLength={800} className="mt-1 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900 outline-hidden focus:border-forest-500" />
          </label>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Certificate link (optional)</span>
            <input value={achievementForm.certificateUrl} onChange={(event) => setAchievementForm((prev) => ({ ...prev, certificateUrl: event.target.value }))} maxLength={500} placeholder="https://…" className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500" />
          </label>
        </div>
      </Modal>

      {/* Resource modal */}
      <Modal
        isOpen={resourceModal}
        onClose={() => !saving && setResourceModal(false)}
        title="Share learning resource"
        size="md"
        footerActions={
          <>
            <button type="button" disabled={saving} onClick={() => setResourceModal(false)} className="rounded-xl border border-warm-200 bg-card px-4 py-2 text-xs font-bold text-warm-600 disabled:opacity-50">Cancel</button>
            <button type="button" disabled={saving} onClick={() => void submitResource()} className="inline-flex items-center gap-1.5 rounded-xl bg-forest-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
              {saving && <Loader2 size={13} className="animate-spin" />} Share resource
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {formError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-[11px] font-semibold text-danger-800">
              <AlertCircle size={14} className="mt-0.5 shrink-0" /> {formError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Title *</span>
              <input value={resourceForm.title} onChange={(event) => setResourceForm((prev) => ({ ...prev, title: event.target.value }))} maxLength={160} placeholder="e.g. Algebra revision worksheet" className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500" />
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Type</span>
              <select value={resourceForm.type} onChange={(event) => setResourceForm((prev) => ({ ...prev, type: event.target.value }))} className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2.5 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500">
                {RESOURCE_TYPES.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Link *</span>
            <input value={resourceForm.url} onChange={(event) => setResourceForm((prev) => ({ ...prev, url: event.target.value }))} maxLength={1000} placeholder="https://…" className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-3 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500" />
          </label>
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Description (optional)</span>
            <textarea value={resourceForm.description} onChange={(event) => setResourceForm((prev) => ({ ...prev, description: event.target.value }))} rows={2} maxLength={1000} className="mt-1 w-full rounded-xl border border-warm-200 bg-card px-3 py-2 text-xs font-medium text-charcoal-900 outline-hidden focus:border-forest-500" />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Class</span>
              <select
                value={resourceForm.classId}
                onChange={(event) => setResourceForm((prev) => ({ ...prev, classId: event.target.value, sectionId: '' }))}
                className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500"
              >
                <option value="">All my classes</option>
                {classOptions.map((clazz) => (
                  <option key={clazz.id} value={clazz.id}>{clazz.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Section</span>
              <select
                value={resourceForm.sectionId}
                onChange={(event) => setResourceForm((prev) => ({ ...prev, sectionId: event.target.value }))}
                disabled={!resourceForm.classId}
                className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500 disabled:opacity-50"
              >
                <option value="">All sections</option>
                {sectionOptions.map((section) => (
                  <option key={section.id} value={section.id}>{section.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-warm-500">Subject</span>
              <select
                value={resourceForm.subjectId}
                onChange={(event) => setResourceForm((prev) => ({ ...prev, subjectId: event.target.value }))}
                className="mt-1 h-10 w-full rounded-xl border border-warm-200 bg-card px-2 text-xs font-semibold text-charcoal-900 outline-hidden focus:border-forest-500"
              >
                <option value="">All my subjects</option>
                {subjectOptions.map((subject) => (
                  <option key={subject.id} value={subject.id}>{subject.name}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="rounded-xl border border-warm-100 bg-ivory-50/60 px-3 py-2 text-[11px] font-medium leading-relaxed text-warm-500">
            Choose at least the class or subject. Only students in matching classes and subjects will see this resource. You can only share for classes or subjects you are assigned to teach.
          </p>
        </div>
      </Modal>
    </div>
  );
}
