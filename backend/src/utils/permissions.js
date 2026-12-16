export const P = {
  DASHBOARD_VIEW: 'dashboard.view',
  PLATFORM_MANAGE: 'platform.manage',
  LOTS_VIEW: 'lots.view',
  LOTS_MANAGE: 'lots.manage',
  SLOTS_VIEW: 'slots.view',
  SLOTS_MANAGE: 'slots.manage',
  VEHICLES_VIEW: 'vehicles.view',
  VEHICLES_MANAGE: 'vehicles.manage',
  SESSIONS_VIEW: 'sessions.view',
  SESSIONS_CREATE: 'sessions.create',
  SESSIONS_CHECKOUT: 'sessions.checkout',
  SESSIONS_OVERRIDE: 'sessions.override',
  PAYMENTS_VIEW: 'payments.view',
  PAYMENTS_COLLECT: 'payments.collect',
  PAYMENTS_CONFIRM_CASH: 'payments.confirmCash',
  PAYMENTS_VOID: 'payments.void',
  RECEIPTS_VIEW: 'receipts.view',
  RECEIPTS_REPRINT: 'receipts.reprint',
  PRICING_VIEW: 'pricing.view',
  PRICING_MANAGE: 'pricing.manage',
  REPORTS_VIEW: 'reports.view',
  REPORTS_EXPORT: 'reports.export',
  STAFF_VIEW: 'staff.view',
  STAFF_MANAGE: 'staff.manage',
  AUDIT_VIEW: 'audit.view',
  SETTINGS_VIEW: 'settings.view',
  SETTINGS_MANAGE: 'settings.manage',
  NOTIFICATIONS_VIEW: 'notifications.view',
};

const SUPER_ADMIN_PERMS = [P.DASHBOARD_VIEW, P.PLATFORM_MANAGE, P.REPORTS_VIEW, P.STAFF_VIEW, P.STAFF_MANAGE, P.AUDIT_VIEW, P.SETTINGS_VIEW, P.SETTINGS_MANAGE, P.NOTIFICATIONS_VIEW];

const ROLE_PERMS = {
  SUPER_ADMIN: SUPER_ADMIN_PERMS,
  // Owner is the facility admin: everything except cross-organization platform management.
  PARKING_OWNER: [...new Set(SUPER_ADMIN_PERMS.filter((p) => p !== P.PLATFORM_MANAGE).concat(P.LOTS_VIEW,P.LOTS_MANAGE,P.SLOTS_VIEW,P.SLOTS_MANAGE,P.VEHICLES_VIEW,P.VEHICLES_MANAGE,P.SESSIONS_VIEW,P.SESSIONS_CREATE,P.SESSIONS_CHECKOUT,P.SESSIONS_OVERRIDE,P.PAYMENTS_VIEW,P.PAYMENTS_COLLECT,P.PAYMENTS_CONFIRM_CASH,P.PAYMENTS_VOID,P.RECEIPTS_VIEW,P.RECEIPTS_REPRINT,P.PRICING_VIEW,P.PRICING_MANAGE))],
  // Manager is read-only: observe operations and reports, never record or mutate them.
  MANAGER: [P.DASHBOARD_VIEW,P.LOTS_VIEW,P.SLOTS_VIEW,P.VEHICLES_VIEW,P.SESSIONS_VIEW,P.PAYMENTS_VIEW,P.RECEIPTS_VIEW,P.PRICING_VIEW,P.REPORTS_VIEW,P.REPORTS_EXPORT,P.STAFF_VIEW,P.AUDIT_VIEW,P.SETTINGS_VIEW,P.NOTIFICATIONS_VIEW],
  // Attendant records physical entry/exit only. Payments are handled at the cashier desk.
  ATTENDANT: [P.DASHBOARD_VIEW,P.LOTS_VIEW,P.SLOTS_VIEW,P.VEHICLES_VIEW,P.SESSIONS_VIEW,P.SESSIONS_CREATE,P.SESSIONS_CHECKOUT,P.RECEIPTS_VIEW,P.NOTIFICATIONS_VIEW],
  CASHIER: [P.DASHBOARD_VIEW,P.LOTS_VIEW,P.SESSIONS_VIEW,P.PAYMENTS_VIEW,P.PAYMENTS_COLLECT,P.PAYMENTS_CONFIRM_CASH,P.RECEIPTS_VIEW,P.RECEIPTS_REPRINT,P.NOTIFICATIONS_VIEW],
};

export function permissionsForRole(role) {
  return ROLE_PERMS[role] || [];
}
