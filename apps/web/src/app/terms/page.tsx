import React from "react";
import Link from "next/link";
import { PublicFooter, PublicHeader } from "@/components/layout/public-chrome";

export const metadata = {
  title: "Terms of Service - SchooMA",
  description: "The terms that apply when your school uses SchooMA.",
};

const sections = [
  {
    title: "Using SchooMA",
    body: "SchooMA provides a workspace for school administration, academics, finance and family communication. Your school is responsible for the accuracy of the records it enters and for giving the right people access.",
  },
  {
    title: "Accounts and access",
    body: "Each person should use their own account. School administrators control membership, roles and permissions inside their workspace. You are responsible for keeping your sign-in details secure and for telling your administrator if access should change.",
  },
  {
    title: "School data",
    body: "Records belong to your school. We process them to provide the service, keep the workspace secure and support your team. Tenant isolation is applied so one school's records are not shown to another school.",
  },
  {
    title: "Acceptable use",
    body: "Do not use SchooMA to break the law, interfere with the service, attempt to access another school's data, or upload harmful content. Access may be suspended where use puts the service or other schools at risk.",
  },
  {
    title: "Fees and subscription",
    body: "Access to SchooMA is provided under a subscription plan agreed between your school and the platform. Payment terms, billing cycles and renewal conditions follow the plan your school selected. Failure to meet payment obligations may result in restricted access to the workspace.",
  },
  {
    title: "Intellectual property",
    body: "The SchooMA platform, including its software, design and documentation, is owned by the SchooMA team. Your school retains ownership of the data it enters. We do not claim ownership of your school records.",
  },
  {
    title: "Limitation of liability",
    body: "SchooMA is provided as a tool to support school operations. We take care to keep the service reliable, but we cannot guarantee that it will be error-free or uninterrupted. Our liability is limited to the extent permitted by applicable law and does not extend to indirect losses arising from use of the platform.",
  },
  {
    title: "Termination",
    body: "Your school may stop using SchooMA at any time. We may suspend or terminate a workspace where there is a breach of these terms, non-payment, or where continued operation would put the service or other schools at risk. On termination, your school may request export of its records within a reasonable period.",
  },
  {
    title: "Availability and changes",
    body: "We work to keep SchooMA available and to improve it over time. Features may change as the product develops. Where a change materially affects how your school uses the service, we will communicate it through the workspace or the contact your school has provided.",
  },
  {
    title: "Questions",
    body: "If you have a question about these terms, contact your school administrator or the SchooMA team at support@schooma.com.",
  },
];

export default function TermsPage() {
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
          Terms of Service
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-warm-600">
          These terms describe how schools and their teams use SchooMA. They are
          written to be read, not to hide the important parts.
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
            Your school&apos;s administrator remains responsible for local
            policies, parental consent and statutory record-keeping requirements.
          </p>
          <p className="mt-3">
            Read the{" "}
            <Link
              href="/privacy"
              className="font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 hover:text-forest-950"
            >
              Privacy Policy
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
