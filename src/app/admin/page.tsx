"use client";

import { OwnerPanel } from "@/components/OwnerPanel";

export default function AdminPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-space)] text-2xl font-semibold">Owner Panel</h1>
        <p className="mt-1 text-sm text-muted">Owner access for site traffic and HoneyHive accounts.</p>
      </div>
      <OwnerPanel />
    </div>
  );
}
