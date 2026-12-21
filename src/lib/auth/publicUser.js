/** Return only fields safe for public API responses. */
export function toPublicUser(user) {
  if (!user) return null;
  const id = user.id ?? user._id?.toString?.() ?? user._id;
  return {
    id: id == null ? null : String(id),
    walletAddress: user.walletAddress ?? null,
    displayName: user.displayName ?? user.fullName ?? null,
    avatar: user.avatar ?? user.avatarUrl ?? null,
    onboarding: user.onboarding ?? user.onboardingState ?? null,
  };
}
