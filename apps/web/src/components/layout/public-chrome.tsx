'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BrandLockup } from '@/components/brand/schoolma-logo';

const NAV_LINKS = [
  { label: 'Platform', href: '/#platform' },
  { label: 'For every role', href: '/#roles' },
  { label: 'Security', href: '/#security' },
  { label: 'Plans', href: '/#plans' },
  { label: 'Questions', href: '/#questions' },
];

/**
 * Shared header for the public website (landing page and legal pages).
 * Section links are prefixed with `/` so they also work away from the landing
 * page, and the mobile menu closes on navigation or Escape.
 */
export function PublicHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  return (
    <header className="sticky top-0 z-sticky border-b border-warm-200 bg-ivory-100/95 backdrop-blur supports-[backdrop-filter]:bg-ivory-100/90">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="SchooMA home"
          onClick={() => setMobileOpen(false)}
          className="shrink-0 rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40 focus-visible:ring-offset-2 focus-visible:ring-offset-ivory-100"
        >
          <BrandLockup markSize={36} />
        </Link>

        <nav
          aria-label="Main navigation"
          className="hidden items-center gap-7 text-sm font-medium text-warm-600 lg:flex"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md py-1 transition-colors hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/login"
            className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-warm-700 transition-colors hover:bg-sage-100 hover:text-forest-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40 sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/register-school"
            className="hidden items-center gap-2 rounded-lg bg-forest-800 px-4 py-2.5 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/50 focus-visible:ring-offset-2 focus-visible:ring-offset-ivory-100 sm:inline-flex"
          >
            Create workspace
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-warm-600 transition-colors hover:bg-sage-100 hover:text-forest-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40 lg:hidden"
            aria-expanded={mobileOpen}
            aria-controls="public-mobile-menu"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div id="public-mobile-menu" className="border-t border-warm-200 bg-ivory-100 lg:hidden">
          <nav
            aria-label="Mobile navigation"
            className="mx-auto max-w-7xl px-4 py-4 sm:px-6"
          >
            <div className="grid gap-1">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-medium text-warm-700 transition-colors hover:bg-sage-100 hover:text-forest-900"
                >
                  {link.label}
                </Link>
              ))}
            </div>

            <div className="mt-4 grid gap-2 border-t border-warm-200 pt-4 sm:hidden">
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="inline-flex items-center justify-center rounded-lg border border-warm-300 bg-card px-4 py-2.5 text-sm font-semibold text-charcoal-800 transition-colors hover:bg-warm-50"
              >
                Sign in
              </Link>
              <Link
                href="/register-school"
                onClick={() => setMobileOpen(false)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-forest-800 px-4 py-2.5 text-sm font-semibold text-ivory-50 transition-colors hover:bg-forest-900"
              >
                Create workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

/**
 * Shared footer for public pages. Every link points at a real route or a
 * section of the landing page; support uses the platform address already
 * configured in the workspace settings.
 */
export function PublicFooter() {
  return (
    <footer className="border-t border-warm-200 bg-charcoal-950 py-12 text-ivory-100">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-1">
            <Link
              href="/"
              aria-label="SchooMA home"
              className="inline-flex rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sage-400/40"
            >
              <BrandLockup markSize={32} inverted subtitle="School Operations" />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-sage-300/80">
              School operations software for admissions, attendance, examinations,
              fees and family communication.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ivory-100">
              Platform
            </h3>
            <ul className="mt-4 space-y-3 text-sm font-medium text-sage-300/80">
              <li>
                <Link href="/#platform" className="transition-colors hover:text-ivory-100">
                  Features
                </Link>
              </li>
              <li>
                <Link href="/#roles" className="transition-colors hover:text-ivory-100">
                  For every role
                </Link>
              </li>
              <li>
                <Link href="/#security" className="transition-colors hover:text-ivory-100">
                  Security
                </Link>
              </li>
              <li>
                <Link href="/#plans" className="transition-colors hover:text-ivory-100">
                  Plans
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ivory-100">
              Account
            </h3>
            <ul className="mt-4 space-y-3 text-sm font-medium text-sage-300/80">
              <li>
                <Link href="/login" className="transition-colors hover:text-ivory-100">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/register-school" className="transition-colors hover:text-ivory-100">
                  Create workspace
                </Link>
              </li>
              <li>
                <Link href="/forgot-password" className="transition-colors hover:text-ivory-100">
                  Reset password
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ivory-100">
              Legal
            </h3>
            <ul className="mt-4 space-y-3 text-sm font-medium text-sage-300/80">
              <li>
                <Link href="/terms" className="transition-colors hover:text-ivory-100">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="transition-colors hover:text-ivory-100">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <a
                  href="mailto:support@schooma.com"
                  className="transition-colors hover:text-ivory-100"
                >
                  Contact support
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 sm:flex-row">
          <p className="text-xs font-medium text-sage-300/60">
            © {new Date().getFullYear()} SchooMA. All rights reserved.
          </p>
          <p className="text-xs font-medium text-sage-300/60">
            Multi-tenant platform with school-level data isolation.
          </p>
        </div>
      </div>
    </footer>
  );
}
