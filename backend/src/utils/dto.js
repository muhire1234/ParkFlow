export function userDTO(user, org = null, lots = []) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email || '',
    phone: user.phone || '',
    role: user.role,
    status: user.status,
    organizationId: user.organizationId ? String(user.organizationId) : null,
    organizationName: org?.name || '',
    permissions: user.permissions || [],
    lots: lots.map((l) => ({ id: String(l._id), name: l.name, timezone: l.timezone || 'Africa/Kigali' })),
    lastLoginAt: user.lastLoginAt || null,
  };
}
