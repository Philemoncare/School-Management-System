"use client";

import { Select } from '@/components/ui/input';
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import {
  Building,
  User,
  Check,
  CheckCircle,
  ArrowRight,
  ArrowLeft,
  Globe,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";

export default function OnboardingWizardPage() {
  const { user, selectSchool } = useAuth();
  const [step, setStep] = useState(1);
  const router = useRouter();

  const [firstName, setFirstName] = useState(user?.firstName || "");
  const [lastName, setLastName] = useState(user?.lastName || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [timezone, setTimezone] = useState("UTC");
  const [language, setLanguage] = useState("English");
  const [saving, setSaving] = useState(false);

  const totalSteps = 4;
  const nextStep = () => setStep((s) => Math.min(s + 1, totalSteps));
  const prevStep = () => setStep((s) => Math.max(s - 1, 1));

  const handleCompleteOnboarding = async () => {
    setSaving(true);
    try {
      await apiFetch("/users/me", {
        method: "PATCH",
        body: JSON.stringify({ firstName, lastName, phone }),
      });

      await apiFetch("/users/me/preferences", {
        method: "PATCH",
        body: JSON.stringify({ key: "timezone", value: timezone }),
      });
      await apiFetch("/users/me/preferences", {
        method: "PATCH",
        body: JSON.stringify({ key: "language", value: language }),
      });

      if (user?.memberships?.length > 0) {
        selectSchool(user.memberships[0].schoolId);
      } else {
        router.push("/dashboard");
      }
    } catch (err) {
      console.error("Failed completing onboarding setup", err);
      router.push("/dashboard");
    }
  };

  return (
    <div className="min-h-screen bg-ivory-50 flex flex-col items-center justify-center p-4 antialiased font-sans">
      <div className="w-full max-w-lg bg-card border border-warm-200 shadow-xs rounded-xl overflow-hidden">

        {/* Header */}
        <div className="bg-charcoal-950 px-6 py-4 text-white flex justify-between items-center">
          <div className="flex items-center gap-2">
            <Building className="text-sage-400" size={18} />
            <span className="text-sm font-semibold text-warm-200">
              Complete your setup
            </span>
          </div>
          <span className="text-xs font-medium text-sage-300">
            {step} of {totalSteps}
          </span>
        </div>

        {/* Progress bar */}
        <div className="h-1 bg-warm-100">
          <div
            className="h-full bg-forest-600 transition-all duration-300"
            style={{ width: `${(step / totalSteps) * 100}%` }}
          />
        </div>

        {/* Content */}
        <div className="p-6 md:p-8 min-h-[300px] flex flex-col justify-center">
          {step === 1 && (
            <div className="space-y-3 text-center">
              <div className="w-14 h-14 bg-sage-50 text-forest-700 border border-sage-200 rounded-full flex items-center justify-center mx-auto">
                <Building size={28} />
              </div>
              <h2 className="text-xl font-semibold text-charcoal-950">Welcome to SchooMA</h2>
              <p className="text-sm text-warm-500 max-w-sm mx-auto">
                A few quick steps to set up your account. This will only take a minute.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <User className="text-forest-700" size={18} />
                <h3 className="text-lg font-semibold text-charcoal-950">Your details</h3>
              </div>
              <p className="text-xs text-warm-500">Confirm your name and add a phone number so your school can reach you.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-warm-600 mb-1.5">First name</label>
                  <input
                    type="text"
                    className="w-full border border-warm-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-forest-600 focus:border-transparent"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-warm-600 mb-1.5">Last name</label>
                  <input
                    type="text"
                    className="w-full border border-warm-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-forest-600 focus:border-transparent"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-warm-600 mb-1.5">Phone number</label>
                <input
                  type="tel"
                  className="w-full border border-warm-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-forest-600 focus:border-transparent"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 024 123 4567"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <Globe className="text-forest-700" size={18} />
                <h3 className="text-lg font-semibold text-charcoal-950">Preferences</h3>
              </div>
              <p className="text-xs text-warm-500">Set your language and timezone so dates and times display correctly.</p>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-warm-600 mb-1.5">Language</label>
                  <Select
                    className="w-full border border-warm-200 rounded-lg px-3 py-2 text-sm bg-transparent"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    <option>English</option>
                    <option>Français</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-warm-600 mb-1.5">Timezone</label>
                  <Select
                    className="w-full border border-warm-200 rounded-lg px-3 py-2 text-sm bg-transparent"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                  >
                    <option value="Africa/Accra">Africa/Accra (GMT)</option>
                    <option value="Africa/Lagos">Africa/Lagos (WAT)</option>
                    <option value="Africa/Nairobi">Africa/Nairobi (EAT)</option>
                    <option value="UTC">UTC</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="America/New_York">America/New York</option>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <Building className="text-forest-700" size={18} />
                <h3 className="text-lg font-semibold text-charcoal-950">Your schools</h3>
              </div>
              <p className="text-xs text-warm-500">These are the schools you have access to. You can switch between them any time.</p>
              <div className="space-y-2">
                {user?.memberships?.map((m: any) => (
                  <div key={m.id} className="p-3 bg-ivory-50 border border-warm-100 rounded-lg flex justify-between items-center">
                    <span className="text-sm font-medium text-charcoal-800">{m.school?.name}</span>
                    <span className="text-xs font-medium bg-sage-50 text-forest-800 border border-sage-200 px-2 py-0.5 rounded-full">
                      {m.role?.name || "Member"}
                    </span>
                  </div>
                )) || <p className="text-sm text-warm-400">No school memberships found. Contact your school administrator.</p>}
              </div>
            </div>
          )}
        </div>

        {/* Footer controls */}
        <div className="bg-ivory-50 border-t border-warm-100 px-6 py-4 flex justify-between items-center">
          <button
            onClick={prevStep}
            disabled={step === 1}
            className={`flex items-center gap-1.5 text-sm font-medium text-warm-500 hover:text-charcoal-900 transition-colors ${
              step === 1 ? "opacity-30 pointer-events-none" : ""
            }`}
          >
            <ArrowLeft size={14} /> Back
          </button>

          {step < totalSteps ? (
            <button
              onClick={nextStep}
              className="flex items-center gap-1.5 px-4 py-2 bg-charcoal-950 hover:bg-charcoal-800 text-white text-sm font-medium rounded-lg transition-colors"
            >
              Continue <ArrowRight size={14} />
            </button>
          ) : (
            <button
              onClick={handleCompleteOnboarding}
              disabled={saving}
              className="flex items-center gap-1.5 px-4 py-2 bg-forest-700 hover:bg-forest-800 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
            >
              {saving ? "Saving..." : "Go to dashboard"} <Check size={14} />
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
