"use client";

import React, { useEffect, useState } from "react";
import {
  Building2,
  Sparkles,
  AlertCircle,
  Check,
  ChevronDown,
  Layers,
  UserCheck,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { showFeedback } from "@/components/layout/global-feedback";

export interface Department {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  headStaffId?: string | null;
  headTeacherId?: string | null;
  headStaff?: { id: string; firstName: string; lastName: string } | null;
  headTeacher?: { id: string; firstName: string; lastName: string } | null;
  _count?: { staff: number; teachers: number; positions: number };
}

export interface DirectoryEntry {
  id: string;
  firstName: string;
  lastName: string;
  type: "STAFF" | "TEACHER";
}

export interface StandardDepartmentPreset {
  id: string;
  name: string;
  code: string;
  category: "Academic" | "Administrative" | "Support" | "Co-Curricular";
  description: string;
}

export const STANDARD_DEPARTMENTS: StandardDepartmentPreset[] = [
  {
    id: "sci",
    name: "Academics & Science",
    code: "SCI",
    category: "Academic",
    description: "Oversees natural sciences, chemistry, physics, biology, and laboratory instruction.",
  },
  {
    id: "math",
    name: "Mathematics & Computing",
    code: "MATH",
    category: "Academic",
    description: "Coordinates mathematics curriculum, statistics, data literacy, and quantitative reasoning.",
  },
  {
    id: "lang",
    name: "Languages & Literature",
    code: "LANG",
    category: "Academic",
    description: "Oversees English language studies, literature, foreign languages, and communication skills.",
  },
  {
    id: "hum",
    name: "Humanities & Social Sciences",
    code: "HUM",
    category: "Academic",
    description: "Covers history, geography, social studies, civic education, and ethics.",
  },
  {
    id: "ict",
    name: "Information Technology & ICT",
    code: "ICT",
    category: "Support",
    description: "Manages campus technology infrastructure, software systems, network, and IT support.",
  },
  {
    id: "arts",
    name: "Creative & Performing Arts",
    code: "ARTS",
    category: "Co-Curricular",
    description: "Fosters visual arts, music performance, drama, design, and creative expression.",
  },
  {
    id: "pe",
    name: "Physical Education & Athletics",
    code: "PE",
    category: "Co-Curricular",
    description: "Coordinates physical education curriculum, sports teams, athletics, and physical wellness.",
  },
  {
    id: "admin",
    name: "Administration & Operations",
    code: "ADMIN",
    category: "Administrative",
    description: "Handles overall school administration, human resources, office management, and operations.",
  },
  {
    id: "fin",
    name: "Finance & Accounting",
    code: "FIN",
    category: "Administrative",
    description: "Oversees institution budgets, fee collection, payroll administration, and financial compliance.",
  },
  {
    id: "couns",
    name: "Student Guidance & Welfare",
    code: "COUNS",
    category: "Support",
    description: "Provides student counseling, career guidance, mental health support, and pastoral care.",
  },
];

interface DepartmentModalProps {
  isOpen?: boolean;
  department?: Department | null;
  people?: DirectoryEntry[];
  onClose: () => void;
  onSaved: (department?: Department) => void;
}

export function DepartmentModal({
  isOpen = true,
  department,
  people: initialPeople,
  onClose,
  onSaved,
}: DepartmentModalProps) {
  const currentHead = department?.headStaffId
    ? `staff:${department.headStaffId}`
    : department?.headTeacherId
      ? `teacher:${department.headTeacherId}`
      : "";

  const [form, setForm] = useState({
    name: department?.name ?? "",
    code: department?.code ?? "",
    description: department?.description ?? "",
    head: currentHead,
  });

  const [people, setPeople] = useState<DirectoryEntry[]>(initialPeople ?? []);
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Auto load directory staff if not provided
  useEffect(() => {
    if (initialPeople && initialPeople.length > 0) {
      setPeople(initialPeople);
      return;
    }
    let cancelled = false;
    async function fetchPeople() {
      setLoadingPeople(true);
      try {
        const data = await apiFetch("/hr/staff");
        if (!cancelled && Array.isArray(data)) {
          setPeople(data);
        }
      } catch {
        // non-blocking
      } finally {
        if (!cancelled) setLoadingPeople(false);
      }
    }
    fetchPeople();
    return () => {
      cancelled = true;
    };
  }, [initialPeople]);

  const headOptions = [
    { value: "", label: "No head assigned" },
    ...people.map((person) => ({
      value: `${person.type === "STAFF" ? "staff" : "teacher"}:${person.id}`,
      label: `${person.firstName.toUpperCase()} ${person.lastName.toUpperCase()} (${person.type === "STAFF" ? "Staff" : "Teacher"})`,
    })),
  ];

  function applyPreset(presetId: string) {
    if (!presetId) {
      setSelectedPresetId("");
      return;
    }
    const preset = STANDARD_DEPARTMENTS.find((p) => p.id === presetId);
    if (preset) {
      setSelectedPresetId(preset.id);
      setForm((prev) => ({
        ...prev,
        name: preset.name,
        code: preset.code,
        description: preset.description,
      }));
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    const trimmedName = form.name.trim();
    const trimmedCode = form.code.trim().toUpperCase();

    if (!trimmedName || !trimmedCode) {
      setError("Department name and unique code are required.");
      return;
    }

    if (trimmedCode.length < 2 || trimmedCode.length > 12) {
      setError("Department code must be between 2 and 12 characters.");
      return;
    }

    const [headType, headId] = form.head ? form.head.split(":") : ["", ""];
    setSaving(true);
    setError("");

    try {
      const result = await apiFetch(
        department ? `/hr/departments/${department.id}` : "/hr/departments",
        {
          method: department ? "PATCH" : "POST",
          body: JSON.stringify({
            name: trimmedName,
            code: trimmedCode,
            description: form.description.trim() || undefined,
            headStaffId: headType === "staff" ? headId : undefined,
            headTeacherId: headType === "teacher" ? headId : undefined,
          }),
        }
      );
      showFeedback(
        "SUCCESS",
        department ? "Department updated successfully." : "Department created successfully."
      );
      onSaved(result);
    } catch (err: any) {
      setError(err?.message || "Could not save the department.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={department ? "Edit department" : "New department"}
      size="md"
      footerActions={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl border-warm-300 font-bold hover:bg-warm-100"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="department-form"
            isLoading={saving}
            className="rounded-xl bg-forest-800 hover:bg-forest-900 text-white font-extrabold px-5"
          >
            {department ? "Save changes" : "Create department"}
          </Button>
        </>
      }
    >
      <form id="department-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-danger-200 bg-danger-50/90 p-3.5 text-xs font-semibold text-danger-800 animate-in fade-in duration-150"
          >
            <AlertCircle className="h-4 w-4 text-danger-600 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">{error}</div>
          </div>
        )}

        {/* Standard Preset Department Selection (Only show when creating new department) */}
        {!department && (
          <div className="rounded-2xl border border-forest-100 bg-forest-50/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="department-preset-select"
                className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-forest-800"
              >
                <Sparkles className="h-3.5 w-3.5 text-forest-600" />
                Select Standard Department or Create Custom
              </label>
              {selectedPresetId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPresetId("");
                    setForm({ name: "", code: "", description: "", head: form.head });
                  }}
                  className="text-[10px] font-bold text-forest-700 hover:underline"
                >
                  Clear preset
                </button>
              )}
            </div>
            <select
              id="department-preset-select"
              value={selectedPresetId}
              onChange={(e) => applyPreset(e.target.value)}
              className="w-full rounded-xl border border-forest-200 bg-white px-3 py-2 text-xs font-bold text-charcoal-900 shadow-xs focus:border-forest-600 focus:outline-hidden focus:ring-2 focus:ring-forest-600/20"
            >
              <option value="">-- Custom Department (Type Below) --</option>
              {STANDARD_DEPARTMENTS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name} ({preset.code}) - {preset.category}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Department Name */}
        <div className="space-y-1.5">
          <label
            htmlFor="department-name-input"
            className="block text-[11px] font-extrabold uppercase tracking-wider text-charcoal-700"
          >
            DEPARTMENT NAME <span className="text-danger-600">*</span>
          </label>
          <Input
            id="department-name-input"
            required
            placeholder="e.g. Academics & Science"
            value={form.name}
            onChange={(e) => {
              setSelectedPresetId("");
              setForm({ ...form, name: e.target.value });
            }}
            className="rounded-xl border-warm-300 text-sm font-semibold text-charcoal-900 placeholder:text-warm-400 focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20"
          />
        </div>

        {/* Department Code */}
        <div className="space-y-1.5">
          <label
            htmlFor="department-code-input"
            className="block text-[11px] font-extrabold uppercase tracking-wider text-charcoal-700"
          >
            CODE <span className="text-danger-600">*</span>
          </label>
          <Input
            id="department-code-input"
            required
            placeholder="SCI"
            value={form.code}
            onChange={(e) => {
              setSelectedPresetId("");
              setForm({ ...form, code: e.target.value.toUpperCase() });
            }}
            className="rounded-xl border-warm-300 font-mono text-sm font-extrabold tracking-wide uppercase text-charcoal-900 placeholder:text-warm-400 focus:border-forest-600 focus:ring-2 focus:ring-forest-600/20"
          />
          <p className="text-[11px] font-medium text-warm-500">
            Short unique code used in reports, 2-12 characters.
          </p>
        </div>

        {/* Head of Department */}
        <div className="space-y-1.5">
          <label
            htmlFor="department-head-select"
            className="block text-[11px] font-extrabold uppercase tracking-wider text-charcoal-700"
          >
            Head of department
          </label>
          <Select
            id="department-head-select"
            placeholder={loadingPeople ? "Loading staff directory..." : "No head assigned"}
            value={form.head}
            disabled={loadingPeople}
            options={headOptions}
            onChange={(e) => setForm({ ...form, head: e.target.value })}
            className="rounded-xl border-warm-300 text-xs font-semibold text-charcoal-900"
          />
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <label
            htmlFor="department-description-input"
            className="block text-[11px] font-extrabold uppercase tracking-wider text-charcoal-700"
          >
            Description
          </label>
          <textarea
            id="department-description-input"
            rows={3}
            className="w-full resize-none rounded-xl border border-warm-300 bg-card p-3 text-xs font-medium text-charcoal-900 placeholder:text-warm-400 focus:border-forest-600 focus:outline-hidden focus:ring-2 focus:ring-forest-600/20"
            placeholder="What this department is responsible for."
            value={form.description}
            onChange={(e) => {
              setSelectedPresetId("");
              setForm({ ...form, description: e.target.value });
            }}
          />
        </div>
      </form>
    </Modal>
  );
}
