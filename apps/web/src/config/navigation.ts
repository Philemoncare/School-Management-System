import {
  LayoutDashboard,
  Users,
  GraduationCap,
  CalendarCheck,
  BookOpenCheck,
  FileSpreadsheet,
  CreditCard,
  Library,
  Bus,
  Bell,
  Settings,
  BookMarked,
  ShieldCheck,
  Link,
  Building2,
  PieChart,
  GitPullRequest,
  Rocket,
  Clock,
  FileText,
  History,
  Layers,
  AlertCircle,
  TrendingUp,
  DatabaseBackup,
  MessageSquare,
  ClipboardList,
  ClipboardCheck,
  UserCheck,
  Briefcase,
  FolderOpen,
  MapPin,
  Truck,
  BookCopy,
  Receipt,
  Wallet,
  Scale,
  LifeBuoy,
  Megaphone,
  Monitor,
  ShoppingCart,
  Package,
  Stethoscope,
  Activity,
  Heart,
  Thermometer,
  Smartphone,
  Mail,
  UserCircle,
  BarChart3,
  File,
  Gavel,
  HardHat,
  PiggyBank,
  Book,
  GraduationCap as GradCap,
  Code2,
  Fingerprint,
  Target,
  Upload,
} from 'lucide-react';

export interface NavigationItem {
  label: string;
  icon: any;
  href: string;
  permission?: string;
  entitlement?: string;
  roles?: string[];
  badge?: string | number;
  children?: NavigationItem[];
}

export interface NavigationSection {
  title: string;
  items: NavigationItem[];
}

/* ============================================================
   PLATFORM SUPER ADMIN PORTAL
   Manages ALL schools across the platform
   ============================================================ */
export const SUPER_ADMIN_NAV: NavigationSection[] = [
  {
    title: 'Overview',
    items: [
      { label: 'Platform Overview', href: '/super-admin', icon: LayoutDashboard },
      { label: 'System Health', href: '/super-admin/monitoring', icon: BarChart3 },
    ],
  },
  {
    title: 'Schools',
    items: [
      { label: 'Registered Schools', href: '/super-admin/schools', icon: Building2 },
      { label: 'Registration Requests', href: '/super-admin/schools?status=PENDING', icon: ClipboardList },
    ],
  },
  {
    title: 'Subscriptions & Billing',
    items: [
      { label: 'School Subscriptions', href: '/super-admin/subscriptions', icon: CreditCard },
      { label: 'Subscription Plans', href: '/super-admin/plans', icon: PiggyBank },
    ],
  },
  {
    title: 'Payments & Transactions',
    items: [
      { label: 'Payment Transactions', href: '/super-admin/payments', icon: Receipt },
    ],
  },
  {
    title: 'SMS Management',
    items: [
      { label: 'SMS Overview', href: '/super-admin/sms', icon: Smartphone },
      { label: 'SMS Packages', href: '/super-admin/sms-packages', icon: Smartphone },
      { label: 'SMS Credit Ledger', href: '/super-admin/sms-credits', icon: Wallet },
    ],
  },
  {
    title: 'API Configuration',
    items: [
      { label: 'API & Integrations', href: '/super-admin/dev-mode', icon: Code2 },
    ],
  },
  {
    title: 'Attendance & Biometrics',
    items: [
      { label: 'Biometric Attendance', href: '/super-admin/attendance/biometric', icon: Fingerprint },
      { label: 'Attendance Notifications', href: '/super-admin/attendance/notifications', icon: Bell },
    ],
  },
  {
    title: 'School Departments & Configurations',
    items: [
      { label: 'School Departments', href: '/super-admin/departments', icon: Building2 },
      { label: 'School Feature Configurations', href: '/super-admin/settings/features', icon: FolderOpen },
    ],
  },
  {
    title: 'User Management',
    items: [
      { label: 'User Directory', href: '/super-admin/users', icon: Users },
      { label: 'Privileged Access', href: '/super-admin/support-access', icon: ShieldCheck },
    ],
  },
  {
    title: 'Platform Settings',
    items: [
      { label: 'Platform Settings', href: '/super-admin/settings', icon: Settings },
      { label: 'Maintenance', href: '/super-admin/maintenance', icon: Gavel },
      { label: 'Platform Backups', href: '/super-admin/backups', icon: DatabaseBackup },
      { label: 'Launch Readiness', href: '/super-admin/launch-readiness', icon: Link },
    ],
  },
  {
    title: 'Activity Logs',
    items: [
      { label: 'Audit Logs', href: '/super-admin/audit', icon: FileText },
      { label: 'Security Events', href: '/super-admin/security', icon: AlertCircle },
      { label: 'Operational Alerts', href: '/super-admin/operations', icon: Activity },
    ],
  },
  {
    title: 'Support & Notifications',
    items: [
      { label: 'Support Tickets', href: '/super-admin/tickets', icon: LifeBuoy },
      { label: 'Announcements', href: '/super-admin/announcements', icon: Megaphone },
    ],
  },
];

/* ============================================================
   SCHOOL ADMIN PORTAL
   Each school manages ONLY their own data
   ============================================================ */
export const SCHOOL_NAV: NavigationSection[] = [
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'School Management',
    items: [
      { label: 'Students', href: '/dashboard/students', icon: GraduationCap, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'ACCOUNTANT', 'HR', 'HR_OFFICER'] },
      { label: 'Parents & Guardians', href: '/dashboard/guardians', icon: UserCircle, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'RECEPTIONIST'] },
      { label: 'Classes', href: '/dashboard/academics/classes', icon: Layers, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Departments', href: '/dashboard/hr/departments', icon: Building2, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER'] },
      { label: 'Staff & HR', href: '/dashboard/hr/staff', icon: Briefcase, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'HR', 'HR_OFFICER'] },
    ],
  },
  {
    title: 'Academics',
    items: [
      { label: 'Subjects', href: '/dashboard/academics/subjects', icon: BookMarked, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Teacher Assignments', href: '/dashboard/academics/assignments', icon: UserCheck, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Academic Years & Terms', href: '/dashboard/academics/years', icon: Clock, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Timetable', href: '/dashboard/academics/timetable', icon: CalendarCheck, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Examinations', href: '/dashboard/examinations', icon: ClipboardList, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Assessments & Grading', href: '/dashboard/assessments', icon: ClipboardCheck, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER'] },
      { label: 'Continuous Assessment', href: '/dashboard/continuous-assessment', icon: BarChart3, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER'] },
      { label: 'Results', href: '/dashboard/results', icon: BarChart3, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Bulk Result Import', href: '/dashboard/results/import', icon: Upload, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Performance Reports', href: '/dashboard/results/performance', icon: TrendingUp, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'] },
      { label: 'Report Cards', href: '/dashboard/report-cards', icon: FileSpreadsheet, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Report Card Design', href: '/dashboard/report-cards/template', icon: FileText, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Student ID Cards', href: '/dashboard/id-cards', icon: CreditCard, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Academic Transcripts', href: '/dashboard/transcripts', icon: BookCopy, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Lesson Notes', href: '/dashboard/lesson-notes', icon: BookOpenCheck, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'] },
      { label: 'Content Library', href: '/content-library', icon: FolderOpen, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'] },
      { label: 'Elective Choices', href: '/dashboard/electives', icon: BookMarked, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACADEMIC_COORDINATOR'] },
    ],
  },
  {
    title: 'Attendance',
    items: [
      { label: 'Take Attendance', href: '/dashboard/attendance', icon: CalendarCheck, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER'] },
      { label: 'Attendance History', href: '/dashboard/attendance/history', icon: History, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER'] },
      { label: 'Attendance Reports', href: '/dashboard/attendance/reports', icon: BarChart3, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER'] },
      { label: 'Guardian Alerts', href: '/dashboard/attendance/notifications', icon: Bell, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Fingerprint Devices', href: '/dashboard/attendance/devices', icon: Fingerprint, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
    ],
  },
  {
    title: 'Communication',
    items: [
      { label: 'Messages & Announcements', href: '/dashboard/messages', icon: MessageSquare, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'SMS & Email Hub', href: '/communications', icon: Megaphone, roles: ['SCHOOL_ADMIN', 'ADMIN'] },
      { label: 'SMS Credits & Balance', href: '/dashboard/sms/balance', icon: Smartphone, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'ACCOUNTANT'] },
    ],
  },
  {
    title: 'Finance & Subscription',
    items: [
      { label: 'Fees & Finance', href: '/dashboard/finance', icon: Wallet, roles: ['SCHOOL_ADMIN', 'ADMIN', 'ACCOUNTANT'] },
      { label: 'Invoices & Payments', href: '/dashboard/finance/invoices', icon: FileText, roles: ['SCHOOL_ADMIN', 'ADMIN', 'ACCOUNTANT'] },
      { label: 'Subscription & Billing', href: '/dashboard/billing', icon: CreditCard, roles: ['SCHOOL_ADMIN', 'ADMIN'] },
    ],
  },
  {
    title: 'School Operations',
    items: [
      { label: 'Admissions', href: '/dashboard/admissions', icon: UserCheck, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL', 'RECEPTIONIST'] },
      { label: 'HR & Tasks', href: '/dashboard/hr', icon: Briefcase, roles: ['SCHOOL_ADMIN', 'ADMIN', 'HR', 'HR_OFFICER'] },
      { label: 'Positions', href: '/dashboard/hr/positions', icon: Briefcase, roles: ['SCHOOL_ADMIN', 'ADMIN', 'HR', 'HR_OFFICER'] },
      { label: 'Library', href: '/dashboard/library', icon: Library, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Transport', href: '/dashboard/transport', icon: Bus, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Health & Clinic', href: '/health', icon: Stethoscope, roles: ['SCHOOL_ADMIN', 'ADMIN', 'NURSE', 'MEDICAL_OFFICER'] },
      { label: 'Inventory & Assets', href: '/inventory', icon: Package, roles: ['SCHOOL_ADMIN', 'ADMIN', 'INVENTORY_OFFICER', 'STOREKEEPER'] },
      { label: 'Procurement', href: '/procurement', icon: ShoppingCart, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PROCUREMENT_OFFICER'] },
    ],
  },
  {
    title: 'Settings',
    items: [
      { label: 'School Settings', href: '/settings', icon: Settings, roles: ['SCHOOL_ADMIN', 'ADMIN', 'PRINCIPAL'] },
      { label: 'Users & Permissions', href: '/dashboard/users', icon: ShieldCheck, roles: ['SCHOOL_ADMIN', 'ADMIN'] },
      { label: 'Audit Activity', href: '/dashboard/activity', icon: History, roles: ['SCHOOL_ADMIN', 'ADMIN'] },
    ],
  },
];

export const TEACHER_NAV: NavigationSection[] = [
  {
    title: 'Workspace',
    items: [
      { label: 'Dashboard', href: '/teacher/dashboard', icon: LayoutDashboard },
      { label: 'My Duties', href: '/teacher/duties', icon: ClipboardCheck },
      { label: 'My Tasks', href: '/teacher/tasks', icon: ClipboardList },
      { label: 'My Classes', href: '/teacher/classes', icon: BookMarked },
      { label: 'My Students', href: '/teacher/students', icon: GraduationCap },
      { label: 'Student Growth', href: '/teacher/student-growth', icon: TrendingUp },
      { label: 'Student Performance', href: '/teacher/performance', icon: BarChart3 },
      { label: 'Timetable', href: '/teacher/timetable', icon: Clock },
    ]
  },
  {
    title: 'Academic',
    items: [
      { label: 'Attendance', href: '/teacher/attendance', icon: CalendarCheck },
      { label: 'Guardian Alerts', href: '/teacher/attendance/notifications', icon: Bell },
      { label: 'Assessments', href: '/teacher/assessments', icon: BookOpenCheck },
      { label: 'Continuous Assessment', href: '/teacher/continuous-assessment', icon: BarChart3 },
      { label: 'Lesson Notes', href: '/teacher/lesson-notes', icon: BookOpenCheck },
      { label: 'Content Library', href: '/content-library', icon: FolderOpen },
      { label: 'Assignments', href: '/teacher/assignments', icon: FileText },
      { label: 'Reports', href: '/teacher/reports', icon: FileSpreadsheet },
      { label: 'Resources', href: '/teacher/resources', icon: FolderOpen },
    ]
  },
  {
    title: 'Communication',
    items: [
      { label: 'Messages', href: '/teacher/messages', icon: MessageSquare },
      { label: 'Announcements', href: '/teacher/announcements', icon: Bell },
      { label: 'Notifications', href: '/teacher/notifications', icon: Bell },
    ]
  },
  {
    title: 'Personal',
    items: [
      { label: 'Profile', href: '/teacher/profile', icon: Users },
      { label: 'Settings', href: '/teacher/settings', icon: Settings },
    ]
  }
];

export const STUDENT_NAV: NavigationSection[] = [
  {
    title: 'Learning',
    items: [
      { label: 'Dashboard', href: '/student/dashboard', icon: LayoutDashboard },
      { label: 'My Classes', href: '/student/classes', icon: BookMarked },
      { label: 'Subjects', href: '/student/subjects', icon: BookOpenCheck },
      { label: 'Timetable', href: '/student/timetable', icon: Clock },
      { label: 'Resources & Past Questions', href: '/student/resources', icon: FolderOpen },
      { label: 'Teachers', href: '/student/teachers', icon: Users },
      { label: 'School', href: '/student/school', icon: Building2 },
    ]
  },
  {
    title: 'Academic',
    items: [
      { label: 'Progress', href: '/student/progress', icon: TrendingUp },
      { label: 'Development', href: '/student/development', icon: Target },
      { label: 'Attendance', href: '/student/attendance', icon: CalendarCheck },
      { label: 'Assessments', href: '/student/assessments', icon: ClipboardList },
      { label: 'Assignments', href: '/student/assignments', icon: FileText },
      { label: 'Examinations', href: '/student/examinations', icon: ClipboardCheck },
      { label: 'Results', href: '/student/results', icon: FileSpreadsheet },
      { label: 'Elective Subjects', href: '/student/electives', icon: BookMarked },
    ]
  },
  {
    title: 'Finance & Tools',
    items: [
      { label: 'Fees', href: '/student/fees', icon: Wallet },
      { label: 'My Loans', href: '/student/library', icon: Library },
      { label: 'Library Catalogue', href: '/student/library/books', icon: BookCopy },
      { label: 'Transport', href: '/student/transport', icon: Bus },
    ]
  },
  {
    title: 'Communication',
    items: [
      { label: 'Announcements', href: '/student/announcements', icon: Megaphone },
      { label: 'Messages', href: '/student/messages', icon: MessageSquare },
    ]
  },
  {
    title: 'Personal',
    items: [
      { label: 'My Profile', href: '/student/profile', icon: UserCircle },
      { label: 'Account & Security', href: '/profile', icon: ShieldCheck },
    ]
  }
];

export const PARENT_NAV: NavigationSection[] = [
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', href: '/parent/dashboard', icon: LayoutDashboard },
      { label: 'Children', href: '/parent/children', icon: GraduationCap },
    ]
  },
  {
    title: 'Academic',
    items: [
      { label: 'Attendance', href: '/parent/attendance', icon: CalendarCheck },
      { label: 'Assignments', href: '/parent/assignments', icon: ClipboardList },
      { label: 'Results', href: '/parent/results', icon: FileSpreadsheet },
      { label: 'Transcript', href: '/parent/transcript', icon: BookCopy },
      { label: 'Timetable', href: '/parent/timetable', icon: Clock },
    ]
  },
  {
    title: 'Finance & Operations',
    items: [
      { label: 'Fees', href: '/parent/fees', icon: Wallet },
      { label: 'Library', href: '/parent/library', icon: Library },
      { label: 'Transport', href: '/parent/transport', icon: Bus },
    ]
  },
  {
    title: 'Communication',
    items: [
      { label: 'Announcements', href: '/dashboard/announcements', icon: Bell },
    ]
  }
];

export const ACCOUNTANT_NAV: NavigationSection[] = [
  {
    title: 'Finance',
    items: [
      { label: 'Dashboard', href: '/accountant/dashboard', icon: LayoutDashboard },
      { label: 'Fee Structures', href: '/accountant/fees', icon: PiggyBank },
      { label: 'Invoices', href: '/accountant/invoices', icon: FileText },
      { label: 'Payments', href: '/accountant/payments', icon: CreditCard },
      { label: 'Receipts', href: '/accountant/receipts', icon: Receipt },
      { label: 'Ledger', href: '/accountant/ledger', icon: Scale },
      { label: 'Outstanding Balances', href: '/accountant/outstanding', icon: AlertCircle },
      { label: 'Billing', href: '/accountant/billing', icon: Receipt },
      { label: 'Record Refund', href: '/accountant/refunds/new', icon: History },
      { label: 'Reports', href: '/accountant/reports', icon: BarChart3 },
    ]
  },
  {
    title: 'Communication',
    items: [
      { label: 'Messages', href: '/dashboard/messages', icon: MessageSquare },
      { label: 'Notifications', href: '/dashboard/notifications', icon: Bell },
    ]
  }
];

export const LIBRARIAN_NAV: NavigationSection[] = [
  {
    title: 'Library',
    items: [
      { label: 'Dashboard', href: '/librarian/dashboard', icon: LayoutDashboard },
      { label: 'Books', href: '/librarian/books', icon: Library },
      { label: 'Issue Loan', href: '/librarian/loans/issue', icon: BookCopy },
      { label: 'Return Loan', href: '/librarian/loans/return', icon: GitPullRequest },
      { label: 'Reports', href: '/librarian/reports', icon: BarChart3 },
    ]
  }
];

export const HR_NAV: NavigationSection[] = [
  {
    title: 'Human Resources',
    items: [
      { label: 'Dashboard', href: '/dashboard/hr', icon: LayoutDashboard },
      { label: 'Staff', href: '/dashboard/hr/staff', icon: Users },
      { label: 'Departments', href: '/dashboard/hr/departments', icon: Building2 },
      { label: 'Positions', href: '/dashboard/hr/positions', icon: Briefcase },
      { label: 'Leave', href: '/dashboard/hr/leave', icon: Clock },
    ]
  }
];

export const RECEPTIONIST_NAV: NavigationSection[] = [
  {
    title: 'Front Office',
    items: [
      { label: 'Dashboard', href: '/receptionist/dashboard', icon: LayoutDashboard },
      { label: 'Visitors Desk', href: '/receptionist/visitors', icon: Users },
      { label: 'Appointments', href: '/receptionist/appointments', icon: CalendarCheck },
      { label: 'Enquiries Log', href: '/receptionist/enquiries', icon: ClipboardList },
      { label: 'Student Checkout', href: '/receptionist/student-checkout', icon: GraduationCap },
      { label: 'Late Arrivals', href: '/receptionist/late-arrivals', icon: Clock },
      { label: 'Deliveries Log', href: '/receptionist/deliveries', icon: Truck },
      { label: 'Lost & Found', href: '/receptionist/lost-found', icon: AlertCircle },
    ]
  }
];

export const TRANSPORT_NAV: NavigationSection[] = [
  {
    title: 'Transport',
    items: [
      { label: 'Transport Overview', href: '/dashboard/transport', icon: LayoutDashboard },
    ]
  }
];

export const HEALTH_NAV: NavigationSection[] = [
  {
    title: 'Clinic Ops',
    items: [
      { label: 'Dashboard', href: '/health', icon: LayoutDashboard },
      { label: 'Clinic Queue', href: '/health/clinic/queue', icon: Clock },
      { label: 'New Visit', href: '/health/visits/new', icon: Stethoscope },
    ]
  },
  {
    title: 'Records',
    items: [
      { label: 'Incidents', href: '/health/incidents', icon: AlertCircle },
    ]
  }
];