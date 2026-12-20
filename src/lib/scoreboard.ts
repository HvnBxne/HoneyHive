export function reconcileScoreboard(total: number | null | undefined, margin: number | null | undefined) {
  if (total == null || margin == null || !Number.isFinite(total) || !Number.isFinite(margin) || total < 0) {
    return { away: null, home: null, clamped: false };
  }
  const boundedM = Math.max(-total, Math.min(total, margin));
  const totalTenths = Math.round(total * 10);
  const awayTenths = Math.min(totalTenths, Math.max(0, Math.round((total + boundedM) * 5)));
  const homeTenths = totalTenths - awayTenths;
  return { away: awayTenths / 10, home: homeTenths / 10, clamped: boundedM !== margin };
}
