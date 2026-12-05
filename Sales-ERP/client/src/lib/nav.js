// Sidebar menu. `roles` = who sees the link (route guards in App.jsx match this).
import {
  LayoutDashboard,
  Receipt,
  Warehouse,
  BarChart3,
  Workflow,
  XCircle,
  MessageSquareWarning,
  Gauge,
  Settings,
} from 'lucide-react';

const STAFF = ['ADMIN', 'SALES', 'VIEWER'];

export const NAV_SECTIONS = [
  {
    title: 'Sales',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: STAFF },
      { to: '/transactions', label: 'Transactions', icon: Receipt, roles: STAFF },
      { to: '/warehouse', label: 'Warehouse', icon: Warehouse, roles: STAFF },
      { to: '/reports', label: 'Reports', icon: BarChart3, roles: STAFF },
    ],
  },
  {
    title: 'FMS',
    items: [
      { to: '/fms', label: 'Order FMS', icon: Workflow, roles: STAFF },
      { to: '/lost', label: 'Lost Enquiries', icon: XCircle, roles: STAFF },
      { to: '/complaints', label: 'Complaints', icon: MessageSquareWarning, roles: STAFF },
      { to: '/scorecard', label: 'Scorecard', icon: Gauge, roles: STAFF },
    ],
  },
  {
    title: 'Admin',
    items: [{ to: '/settings/users', label: 'Settings', icon: Settings, roles: ['ADMIN'] }],
  },
];
