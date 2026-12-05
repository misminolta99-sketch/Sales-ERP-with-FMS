// Mirrors the backend role rules so the UI can hide buttons a user can't use.
// (The backend still enforces everything — hiding is only for convenience.)
export const ROLE_LABEL = {
  ADMIN: 'Admin',
  SALES: 'Sales',
  VIEWER: 'Viewer',
  CUSTOMER: 'Customer',
};
export const STAFF = ['ADMIN', 'SALES', 'VIEWER'];

export const isStaff = (u) => !!u && STAFF.includes(u.role);
export const canWrite = (u) => !!u && (u.role === 'ADMIN' || u.role === 'SALES');
export const isAdmin = (u) => u?.role === 'ADMIN';

/** Where a user lands after logging in. */
export const homeFor = (u) => (u?.role === 'CUSTOMER' ? '/portal' : '/dashboard');
