import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LeaderboardTable } from "@/components/map/leaderboard";
import { MapExplorer } from "@/components/map/map-explorer";
import { Skeleton } from "@/components/ui/skeleton";
import { getDb } from "@/server/db/client";
import { leaderboard } from "@/server/reports/map";

export const metadata: Metadata = {
  title: "Map",
  description: "Live map of civic issues reported in Bengaluru, with a ward leaderboard.",
};

export default function MapPage() {
  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight">Bengaluru issue map</h1>
        <p className="text-muted-foreground">Every verified report, coloured by status. Tap a pin for details.</p>
      </header>
      <MapExplorer />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
        <Leaderboards />
      </Suspense>
    </div>
  );
}

async function Leaderboards() {
  await connection();
  const db = await getDb();
  const [corps, wards] = await Promise.all([leaderboard(db, "corporation", 5), leaderboard(db, "ward", 10)]);
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <LeaderboardTable title="City corporations" keyLabel="Corporation" rows={corps} />
      <LeaderboardTable title="Wards with the most open issues" keyLabel="Ward" rows={wards} />
    </div>
  );
}
