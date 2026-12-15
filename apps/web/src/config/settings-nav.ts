import {
  School,
  Globe,
  BookOpen,
  Mail,
  Shield,
  Zap,
  Hash,
  Settings,
  CalendarCheck,
  DatabaseBackup,
  type LucideIcon,
} from 'lucide-react';

export type SettingsNavItem = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  roles: string[];
};

export type SettingsNavGroup = {
  group: string;
  items: SettingsNavItem[];
};

const ADMIN_ROLES = ['SCHOOL_ADMIN', 'ADMIN'];
const SCHOOL_ROLES = ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'];

/**
 * Single source of truth for the Settings module navigation and hub cards.
 * People, students, finance and personal account pages live in their own
 * top-level modules and are intentionally not duplicated here.
 */
export const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    group: 'School Setup',
    items: [
      {
        id: 'overview',
        label: 'Settings Overview',
        description: 'All school configuration areas in one place.',
        href: '/settings',
        icon: Settings,
        roles: [...SCHOOL_ROLES],
      },
      {
        id: 'profile',
        label: 'School Profile & Branding',
        description: 'School details, logo, colours, dashboard background and document branding.',
        href: '/settings/profile',
        icon: School,
        roles: [...SCHOOL_ROLES],
      },
      {
        id: 'academic',
        label: 'Academic Configuration',
        description: 'Academic years, terms, classes, sections and subjects.',
        href: '/settings/academic',
        icon: BookOpen,
        roles: [...SCHOOL_ROLES],
      },
      {
        id: 'attendance',
        label: 'Attendance & Notifications',
        description: 'School times, lateness grace, automatic absence and attendance alerts.',
        href: '/settings/attendance',
        icon: CalendarCheck,
        roles: [...SCHOOL_ROLES],
      },
      {
        id: 'localization',
        label: 'Localization & Region',
        description: 'Automatic date, time, timezone and currency settings with optional overrides.',
        href: '/settings/localization',
        icon: Globe,
        roles: [...SCHOOL_ROLES],
      },
    ],
  },
  {
    group: 'Security & Communication',
    items: [
      {
        id: 'security',
        label: 'Security & Access',
        description: 'Password policy, active devices, sign-in rules and security activity.',
        href: '/settings/security',
        icon: Shield,
        roles: [...ADMIN_ROLES],
      },
      {
        id: 'communication',
        label: 'Messaging & SMS',
        description: 'School sender identity, SMS credits, delivery logs and templates.',
        href: '/settings/communication',
        icon: Mail,
        roles: [...ADMIN_ROLES],
      },
    ],
  },
  {
    group: 'System',
    items: [
      {
        id: 'numbering',
        label: 'Numbering & Sequences',
        description: 'Prefixes, padding and year inclusion for generated identifiers.',
        href: '/settings/numbering',
        icon: Hash,
        roles: [...ADMIN_ROLES],
      },
      {
        id: 'features',
        label: 'Enabled Features',
        description: 'Modules currently available to your school.',
        href: '/settings/features',
        icon: Zap,
        roles: [...ADMIN_ROLES],
      },
      {
        id: 'backups',
        label: 'Data & Backups',
        description: 'Full school data backups, verification and download history.',
        href: '/settings/backups',
        icon: DatabaseBackup,
        roles: [...SCHOOL_ROLES],
      },
    ],
  },
];

export const SETTINGS_NAV_ITEMS: SettingsNavItem[] = SETTINGS_NAV_GROUPS.flatMap(
  (group) => group.items,
);

export function visibleSettingsGroups(roles: string[]): SettingsNavGroup[] {
  return SETTINGS_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.roles.some((role) => roles.includes(role))),
  })).filter((group) => group.items.length > 0);
}
