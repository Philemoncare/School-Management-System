import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  canAccessAppPath,
  defaultLandingForRoles,
  expandRoleAliases,
} from './lib/auth/roles';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/content-library',
  '/super-admin',
  '/teacher',
  '/student',
  '/parent',
  '/accountant',
  '/librarian',
  '/hr',
  '/receptionist',
  '/transport',
  '/health',
  '/inventory',
  '/assets',
  '/procurement',
  '/communications',
  '/profile',
  '/settings',
  '/onboarding',
];

function rolesFromToken(token: string): string[] | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (!Array.isArray(payload?.roles)) return null;
    const roles = payload.roles.filter(
      (role: unknown): role is string => typeof role === 'string' && role.trim().length > 0,
    );
    return roles.length > 0 ? expandRoleAliases(roles) : null;
  } catch {
    return null;
  }
}

export function proxy(request: NextRequest) {
  const token = request.cookies.get('auth_token')?.value;
  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!token && isProtected) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (token && isProtected) {
    const roles = rolesFromToken(token);
    if (!roles) {
      if (pathname === '/super-admin' || pathname.startsWith('/super-admin/')) {
        return NextResponse.redirect(new URL('/dashboard', request.url));
      }
    } else if (!canAccessAppPath(roles, pathname)) {
      const destination = defaultLandingForRoles(roles);
      if (destination !== pathname) {
        return NextResponse.redirect(new URL(destination, request.url));
      }
    }
  }

  return NextResponse.next();
}

export function middleware(request: NextRequest) {
  return proxy(request);
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|icon.svg|.*\\..*).*)'],
};
