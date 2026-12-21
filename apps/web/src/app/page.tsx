'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CalendarCheck,
  CreditCard,
  Users,
  BookOpenCheck,
  MessageSquare,
  ShieldCheck,
  Layers,
  Lock,
  ClipboardList,
  Library,
  Bus,
  Stethoscope,
  GraduationCap,
  FileSpreadsheet,
  UserCheck,
} from 'lucide-react';
import { BrandMark } from '@/components/brand/schoolma-logo';
import { PublicFooter, PublicHeader } from '@/components/layout/public-chrome';

export default function LandingPage() {
  const [activeFaq, setActiveFaq] = useState<number | null>(1);

  return (
    <div className="min-h-screen bg-ivory-100 text-charcoal-900 selection:bg-terracotta-200 selection:text-forest-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-overlay focus:rounded-lg focus:bg-forest-900 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ivory-50"
      >
        Skip to main content
      </a>

      <PublicHeader />

      <main id="main-content">
        {/* Hero */}
        <section className="border-b border-warm-200">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-12 lg:px-8 lg:py-24">
            <div className="lg:col-span-6">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
                School operations, connected
              </p>

              <h1 className="mt-4 max-w-xl text-[40px] font-semibold leading-[1.08] tracking-[-0.03em] text-charcoal-950 sm:text-[52px] lg:text-[58px]">
                Run your school with clarity, not clutter.
              </h1>

              <p className="mt-5 max-w-lg text-base leading-relaxed text-warm-600">
                SchooMA brings admissions, attendance, examinations, report cards,
                fees and family communication into one calm workspace - built
                for the way schools in Ghana and beyond actually work.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/register-school"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-forest-800 px-6 py-3.5 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/50 focus-visible:ring-offset-2 focus-visible:ring-offset-ivory-100"
                >
                  Create your school workspace
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#platform"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-warm-300 bg-card px-6 py-3.5 text-sm font-semibold text-charcoal-800 transition-colors hover:border-warm-400 hover:bg-warm-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                >
                  See what is inside
                </a>
              </div>

              <ul className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-warm-200 pt-6 text-xs font-medium text-warm-600">
                <li className="flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                  Separate workspace for every school
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                  Role-based access for staff and families
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                  Email or SMS verification codes at sign-in
                </li>
              </ul>
            </div>

            <div className="lg:col-span-6">
              <div className="relative mx-auto max-w-[520px] lg:ml-auto">
                <div className="relative overflow-hidden rounded-xl border border-warm-200 bg-card shadow-panel">
                  <div className="flex items-center justify-between border-b border-warm-200 bg-ivory-50 px-5 py-4">
                    <div className="flex items-center gap-2.5">
                      <BrandMark size={28} />
                      <div>
                        <p className="text-xs font-bold text-charcoal-900">Your school workspace</p>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-500">
                          Illustrative view
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full border border-sage-300 bg-sage-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-forest-800">
                      Today
                    </span>
                  </div>

                  <div className="space-y-4 p-5">
                    <div className="rounded-2xl border border-warm-200 bg-ivory-100 p-4">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                          Next in your day
                        </p>
                        <CalendarCheck className="h-4 w-4 text-forest-600" aria-hidden="true" />
                      </div>
                      <div className="mt-3 space-y-2.5">
                        {[
                          ['Mark JHS 2 attendance', '08:30 · Class teacher'],
                          ['Review admission applications', '10:00 · Front office'],
                          ['Publish Term 2 report cards', '13:00 · Academic office'],
                        ].map(([title, meta], index) => (
                          <div
                            key={title}
                            className="flex items-center gap-3 rounded-xl border border-warm-200/80 bg-card px-3 py-2.5"
                          >
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                                index === 0
                                  ? 'bg-forest-800 text-ivory-100'
                                  : 'bg-sage-100 text-forest-700'
                              }`}
                            >
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-charcoal-900">{title}</p>
                              <p className="truncate text-[11px] font-medium text-warm-500">{meta}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl border border-sage-300/80 bg-sage-50 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                          Fees
                        </p>
                        <p className="mt-1.5 text-[13px] font-bold text-forest-900">
                          Ledger reconciled
                        </p>
                        <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">
                          Receipts and adjustments stay in one record.
                        </p>
                      </div>
                      <div className="rounded-2xl border border-warm-200 bg-warm-50 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                          Families
                        </p>
                        <p className="mt-1.5 text-[13px] font-bold text-charcoal-900">
                          Updates delivered
                        </p>
                        <p className="mt-1 text-[11px] font-medium leading-relaxed text-warm-600">
                          Messages grouped by class and guardian.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-2xl bg-forest-900 px-4 py-3.5 text-ivory-100">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-sage-300">
                          Access
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          Every role sees only its work
                        </p>
                      </div>
                      <Lock className="h-5 w-5 text-sage-300" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Platform */}
        <section id="platform" className="scroll-mt-20 border-b border-warm-200 bg-card py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-6 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-7">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
                  The platform
                </p>
                <h2 className="mt-3 max-w-xl text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-charcoal-950 sm:text-[38px]">
                  The whole school, arranged in one place.
                </h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-warm-600 lg:col-span-5 lg:justify-self-end">
                Each module has a clear job. Together they replace the scattered
                spreadsheets, paper registers and repeated data entry that slow a
                school down.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <FeatureCard
                icon={<Users className="h-5 w-5" />}
                number="01"
                title="Student records & admissions"
                description="Admissions, guardians, class placement, medical notes and the full student journey in one profile."
              />
              <FeatureCard
                icon={<CalendarCheck className="h-5 w-5" />}
                number="02"
                title="Attendance & academics"
                description="Timetables, class registers, subject allocation, assessment entry and grading schemes."
              />
              <FeatureCard
                icon={<BookOpenCheck className="h-5 w-5" />}
                number="03"
                title="Examinations & report cards"
                description="Continuous assessment and exam scores feed into calculated results and printable report cards."
              />
              <FeatureCard
                icon={<CreditCard className="h-5 w-5" />}
                number="04"
                title="Fees & finance"
                description="Fee structures, invoices, receipts, adjustments and a running balance the bursar can trust."
              />
              <FeatureCard
                icon={<MessageSquare className="h-5 w-5" />}
                number="05"
                title="Communication"
                description="Announcements, messages and notices organised by audience, with delivery status kept alongside the record."
              />
              <FeatureCard
                icon={<Layers className="h-5 w-5" />}
                number="06"
                title="Operations & reporting"
                description="Library, transport, health, inventory and procurement modules, with oversight reporting for school leadership."
              />
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                [<FileSpreadsheet key="r" className="h-4 w-4" />, 'Results & grading'],
                [<Library key="l" className="h-4 w-4" />, 'Library'],
                [<Bus key="t" className="h-4 w-4" />, 'Transport'],
                [<Stethoscope key="h" className="h-4 w-4" />, 'Health'],
              ].map(([icon, label]) => (
                <div
                  key={String(label)}
                  className="flex items-center gap-2 rounded-xl border border-warm-200 bg-ivory-100 px-3 py-2.5 text-[11px] font-bold uppercase tracking-wide text-warm-600"
                >
                  <span className="text-forest-600">{icon}</span>
                  {label}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Roles */}
        <section id="roles" className="scroll-mt-20 border-b border-warm-200 bg-forest-900 py-20 text-ivory-100 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-sage-300">
                Every role
              </p>
              <h2 className="mt-3 text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-ivory-50 sm:text-[38px]">
                One platform. A different view for each person.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-sage-300/90">
                Permissions determine what appears in the navigation, what can be
                edited and which records a person can reach. Nobody has to wade
                through another role&apos;s work to find their own.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <RoleCard
                icon={<GraduationCap className="h-4 w-4" />}
                title="Proprietors & headteachers"
                description="A clear view across enrolment, academics, staffing and finances, with the ability to trace decisions when something needs checking."
                items={['School-wide overview', 'Enrolment and staffing', 'Reporting and audit history']}
              />
              <RoleCard
                icon={<ClipboardList className="h-4 w-4" />}
                title="School administrators"
                description="The day-to-day running of the school, from student records and classes to staff roles and workspace settings."
                items={['Student and staff records', 'Classes and timetables', 'Roles and permissions']}
              />
              <RoleCard
                icon={<UserCheck className="h-4 w-4" />}
                title="Teachers & academic staff"
                description="The classes, students and assessments assigned to them, with attendance registers and score entry kept simple."
                items={['Class registers', 'Assessment and score entry', 'Results and report remarks']}
              />
              <RoleCard
                icon={<CreditCard className="h-4 w-4" />}
                title="Finance & support staff"
                description="Bursars, accountants, librarians, transport, health and front-office staff each get the tools for their part of the school day."
                items={['Fees, invoices and receipts', 'Library, transport and health', 'Front office and records']}
              />
              <RoleCard
                icon={<Users className="h-4 w-4" />}
                title="Parents & guardians"
                description="A guardian portal for the children linked to their account: attendance, results, fees and school notices."
                items={['Child overview and timetable', 'Results and attendance', 'Fee statements and notices']}
              />
              <RoleCard
                icon={<BookOpenCheck className="h-4 w-4" />}
                title="Students"
                description="A student portal for the classes, timetable, results and notices that belong to the learner."
                items={['Timetable and classes', 'Results and progress', 'Notices and resources']}
              />
            </div>
          </div>
        </section>

        {/* Security */}
        <section id="security" className="scroll-mt-20 border-b border-warm-200 bg-ivory-100 py-20 sm:py-24">
          <div className="mx-auto grid max-w-7xl gap-14 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
                Security
              </p>
              <h2 className="mt-3 text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-charcoal-950 sm:text-[38px]">
                Isolation is structural, not an afterthought.
              </h2>
              <p className="mt-5 max-w-md text-sm leading-relaxed text-warm-600">
                SchooMA is a multi-tenant platform. Every request carries a school
                context, and the interface only offers the actions a user&apos;s role
                permits. Sign-in is protected by a password and a single-use
                verification code.
              </p>
              <div className="mt-7 inline-flex items-center gap-2 rounded-full border border-sage-300 bg-sage-50 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-forest-800">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                School-level data boundaries
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              <SecurityCard
                icon={<Lock className="h-5 w-5" />}
                title="Tenant isolation"
                text="Records and users belong to one school context. Cross-school access is rejected, not hidden."
              />
              <SecurityCard
                icon={<ShieldCheck className="h-5 w-5" />}
                title="Role permissions"
                text="Navigation, actions and API access are filtered by role and membership."
              />
              <SecurityCard
                icon={<ClipboardList className="h-5 w-5" />}
                title="Audit history"
                text="Sensitive actions leave a trace so administrators can review who changed what."
              />
              <SecurityCard
                icon={<Lock className="h-5 w-5" />}
                title="Verification at sign-in"
                text="Each sign-in needs your password plus a fresh 5-digit code by email, or by SMS where a phone number is on file."
              />
            </div>
          </div>
        </section>

        {/* Plans */}
        <section id="plans" className="scroll-mt-20 border-b border-warm-200 bg-card py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
                Plans
              </p>
              <h2 className="mt-3 text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-charcoal-950 sm:text-[38px]">
                Start with the school you have today.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-warm-600">
                Workspaces are provisioned per school. Plan options, limits and
                module availability are confirmed with the SchooMA team during
                onboarding.
              </p>
            </div>

            <div className="mx-auto mt-12 grid max-w-4xl gap-5 md:grid-cols-2">
              <PlanCard
                name="Basic Plan"
                description="Core school management features for putting everyday records and administration in order."
                features={[
                  'Core school management modules',
                  'Student, staff and class records',
                  'Messaging and SMS enabled',
                  'Single school workspace',
                ]}
              />
              <PlanCard
                highlighted
                badge="Academic & finance"
                name="Premium Plan"
                description="Advanced academic and financial tools for schools running more of their operation in one place."
                features={[
                  'Everything in Basic',
                  'Advanced academic and financial tools',
                  'Higher student and staff capacity',
                  'Messaging and SMS enabled',
                ]}
              />
            </div>

            <p className="mx-auto mt-8 max-w-xl text-center text-xs leading-relaxed text-warm-500">
              No payment is taken on this page. Creating a workspace submits your
              school for review, and the right plan is agreed before activation.
            </p>
          </div>
        </section>

        {/* FAQ */}
        <section id="questions" className="scroll-mt-20 border-b border-warm-200 bg-ivory-100 py-20 sm:py-24">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
                Questions
              </p>
              <h2 className="mt-3 text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-charcoal-950 sm:text-[38px]">
                A few things schools ask first.
              </h2>
            </div>

            <div className="mt-10 space-y-3">
              <FaqAccordion
                isOpen={activeFaq === 1}
                onToggle={() => setActiveFaq(activeFaq === 1 ? null : 1)}
                question="What happens when I create a school workspace?"
                answer="You provide the school profile, location and an administrator account. SchooMA creates a separate workspace and emails the administrator a 5-digit verification code. Once the email is verified, platform operations review the school before activation. You can sign in with your password and a fresh email code while review is in progress."
              />
              <FaqAccordion
                isOpen={activeFaq === 2}
                onToggle={() => setActiveFaq(activeFaq === 2 ? null : 2)}
                question="Can different staff roles see different parts of the platform?"
                answer="Yes. Navigation, actions and API access are filtered by the roles and memberships assigned to each user. Headteachers, administrators, teachers, finance and support staff, students and families each get a workspace suited to their work."
              />
              <FaqAccordion
                isOpen={activeFaq === 3}
                onToggle={() => setActiveFaq(activeFaq === 3 ? null : 3)}
                question="Do guardians get their own access?"
                answer="Yes. Guardian accounts are linked to their children through the school. The family view covers attendance, results, fee statements and school notices for the children linked to that account."
              />
              <FaqAccordion
                isOpen={activeFaq === 4}
                onToggle={() => setActiveFaq(activeFaq === 4 ? null : 4)}
                question="Why is there a code at every sign-in?"
                answer="Each sign-in requires your password and a single-use 5-digit code. The code goes to your email by default, or by text message if your account has a phone number on file. Codes expire after five minutes, and you can request a new one if it does not arrive."
              />
              <FaqAccordion
                isOpen={activeFaq === 5}
                onToggle={() => setActiveFaq(activeFaq === 5 ? null : 5)}
                question="Is our school's data separated from other schools?"
                answer="Every school is a separate workspace. Data operations are scoped to the active school, and users only reach records permitted by their membership and role."
              />
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="bg-forest-900 py-16 text-ivory-100 sm:py-20">
          <div className="mx-auto flex max-w-5xl flex-col items-center px-4 text-center sm:px-6">
            <BrandMark size={46} />
            <h2 className="mt-6 max-w-2xl text-[30px] font-semibold leading-[1.12] tracking-[-0.02em] text-ivory-50 sm:text-[38px]">
              Give your school a calmer operating rhythm.
            </h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-sage-300/90">
              Set up the workspace, invite your team and bring the school&apos;s daily
              work into one clear system.
            </p>
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
              <Link
                href="/register-school"
                className="inline-flex items-center gap-2 rounded-lg bg-ivory-100 px-6 py-3.5 text-sm font-semibold text-forest-900 transition-colors hover:bg-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sage-300 focus-visible:ring-offset-2 focus-visible:ring-offset-forest-900"
              >
                Create your school workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-6 py-3.5 text-sm font-semibold text-ivory-100 transition-colors hover:bg-white/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sage-300"
              >
                Sign in to your workspace
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

function FeatureCard({
  icon,
  number,
  title,
  description,
}: {
  icon: React.ReactNode;
  number: string;
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-warm-200 bg-ivory-50 p-5 transition-colors hover:border-warm-300">
      <div className="flex items-start justify-between">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-sage-200 bg-sage-50 text-forest-700">
          {icon}
        </span>
        <span className="text-sm font-semibold text-warm-400">{number}</span>
      </div>
      <h3 className="mt-4 text-[15px] font-semibold text-charcoal-900">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-warm-600">{description}</p>
    </div>
  );
}

function RoleCard({
  icon,
  title,
  description,
  items,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  items: string[];
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sage-200">
          {icon}
        </span>
        <h3 className="text-[15px] font-semibold text-ivory-50">{title}</h3>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-sage-300">{description}</p>
      <ul className="mt-4 space-y-2 border-t border-white/10 pt-3.5">
        {items.map((item) => (
          <li key={item} className="flex items-center gap-2 text-[11px] font-medium text-sage-200">
            <span className="h-1 w-1 shrink-0 rounded-full bg-sage-400" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SecurityCard({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="rounded-xl border border-warm-200 bg-card p-5 shadow-xs">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sage-50 text-forest-700">
        {icon}
      </span>
      <h3 className="mt-3.5 text-sm font-semibold text-charcoal-900">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-warm-600">{text}</p>
    </div>
  );
}

function PlanCard({
  name,
  description,
  features,
  highlighted = false,
  badge,
}: {
  name: string;
  description: string;
  features: string[];
  highlighted?: boolean;
  badge?: string;
}) {
  return (
    <div
      className={`relative flex flex-col rounded-xl border p-6 ${
        highlighted
          ? 'border-forest-700 bg-forest-900 text-ivory-100'
          : 'border-warm-200 bg-ivory-50'
      }`}
    >
      {highlighted && badge && (
        <span className="absolute -top-2.5 left-5 rounded bg-sage-200 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-forest-900">
          {badge}
        </span>
      )}
      <h3 className={`text-xl font-semibold ${highlighted ? 'text-ivory-50' : 'text-charcoal-950'}`}>
        {name}
      </h3>
      <p className={`mt-1.5 text-xs leading-relaxed ${highlighted ? 'text-sage-300' : 'text-warm-600'}`}>
        {description}
      </p>

      <ul className={`mt-5 flex-1 space-y-2.5 border-t pt-4 ${highlighted ? 'border-white/10' : 'border-warm-200'}`}>
        {features.map((feature) => (
          <li
            key={feature}
            className={`flex items-start gap-2.5 text-xs ${highlighted ? 'text-sage-200' : 'text-warm-700'}`}
          >
            <Check
              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${highlighted ? 'text-sage-300' : 'text-forest-600'}`}
              aria-hidden="true"
            />
            {feature}
          </li>
        ))}
      </ul>

      <Link
        href="/register-school"
        className={`mt-6 inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 ${
          highlighted
            ? 'bg-ivory-100 text-forest-900 hover:bg-white focus-visible:ring-sage-300 focus-visible:ring-offset-forest-900'
            : 'border border-forest-700 bg-card text-forest-800 hover:bg-sage-50 focus-visible:ring-forest-600/40 focus-visible:ring-offset-ivory-50'
        }`}
      >
        Create a workspace
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

function FaqAccordion({
  question,
  answer,
  isOpen,
  onToggle,
}: {
  question: string;
  answer: string;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-warm-200 bg-card">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-charcoal-900 transition-colors hover:bg-ivory-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-forest-600/40"
        aria-expanded={isOpen}
      >
        <span>{question}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-warm-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {isOpen && (
        <div className="border-t border-warm-200 px-5 py-4 text-xs leading-relaxed text-warm-600">
          {answer}
        </div>
      )}
    </div>
  );
}
