import React from "react";
import Link from "next/link";
import { PublicFooter, PublicHeader } from "@/components/layout/public-chrome";

export const metadata = {
  title: "Privacy Policy - SchooMA",
  description: "How SchooMA handles school and account information.",
};

const sections = [
  {
    title: "Information we process",
    body: "SchooMA processes the account details you provide and the school records your team enters, such as student, staff, academic, attendance and fee information. Your school decides what is entered and who can see it.",
  },
  {
    title: "Why we process it",
    body: "We use information to run your workspace, authenticate users, keep records isolated by school, provide support, maintain security and meet the operational needs of the service.",
  },
  {
    title: "Tenant isolation",
    body: "Each school workspace is separated from every other school workspace. Access is limited by membership, role and permission, and requests are checked against the active school.",
  },
  {
    title: "Sharing",
    body: "We do not sell school data. Information is shared only with service providers needed to operate SchooMA, or where required by law. Schools control the communication channels connected to their workspace.",
  },
  {
    title: "Data security",
    body: "Access to the platform is protected by authentication, encrypted connections and role-based permissions. We apply reasonable technical and organisational measures to protect the information processed through SchooMA. No system is completely secure, and your school should also maintain good security practices such as strong passwords and controlled access.",
  },
  {
    title: "Retention",
    body: "Records are kept for as long as the school's workspace is active, subject to the school's own retention requirements and applicable law. Administrators can request changes to workspace membership and access.",
  },
  {
    title: "Your choices",
    body: "You can review and update your profile from your account settings. For questions about school records, contact your school administrator. For platform questions, email support@schooma.com.",
  },
  {
    title: "Children's data",
    body: "SchooMA processes information about students, including minors, on behalf of schools. The school is responsible for obtaining any consents required under applicable law and for notifying families about how student information is used. We do not collect data directly from children outside of the school relationship.",
  },
  {
    title: "Changes to this policy",
    body: "We may update this privacy policy from time to time. Where changes are significant, we will communicate them through the workspace or the contact your school has provided. Continued use of the service after changes are communicated constitutes acceptance of the updated policy.",
  },
];

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-ivory-100 text-charcoal-900 selection:bg-terracotta-200 selection:text-forest-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-overlay focus:rounded-lg focus:bg-forest-900 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ivory-50"
      >
        Skip to main content
      </a>
      <PublicHeader />

      <main id="main-content" className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-terracotta-600">
          Legal
        </p>
        <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.02em] text-charcoal-950 sm:text-4xl">
          Privacy Policy
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-warm-600">
          A plain-language summary of the information SchooMA handles and the
          controls schools have over it.
        </p>
        <p className="mt-2 text-xs font-medium text-warm-500">
          Effective 20 December 2026
        </p>

        <div className="mt-10 space-y-8">
          {sections.map((section) => (
            <section key={section.title} className="border-t border-warm-200 pt-6">
              <h2 className="text-lg font-semibold text-charcoal-950">
                {section.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-warm-600">
                {section.body}
              </p>
            </section>
          ))}
        </div>

        <div className="mt-12 rounded-surface border border-warm-200 bg-card p-5 text-xs leading-relaxed text-warm-600 shadow-xs">
          <p>
            This summary does not replace your school&apos;s own privacy notices
            or agreements with families and staff.
          </p>
          <p className="mt-3">
            Read the{" "}
            <Link
              href="/terms"
              className="font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 hover:text-forest-950"
            >
              Terms of Service
            </Link>{" "}
            or return to the{" "}
            <Link
              href="/"
              className="font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 hover:text-forest-950"
            >
              SchooMA home page
            </Link>
            .
          </p>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
