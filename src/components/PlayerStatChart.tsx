"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ResearchGame } from "@/lib/team-research";

export function PlayerStatChart({
  games,
  stat,
  line,
}: {
  games: ResearchGame[];
  stat: string;
  line?: number | null;
}) {
  const data = [...games]
    .slice(0, 20)
    .reverse()
    .map((game) => {
      const value = game.stats[stat];
      const posted = line != null && Number.isFinite(line);
      return {
        name: `${game.atVs}${game.opponentAbbr}`,
        value: typeof value === "number" && Number.isFinite(value) ? value : 0,
        hit: posted ? value > line : true,
        date: game.date.slice(0, 10),
        missing: typeof value !== "number" || !Number.isFinite(value),
      };
    });

  return (
    <div className="h-56 w-full sm:h-64">
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid stroke="rgba(244,241,234,0.06)" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: "#A7A39A", fontSize: 10 }} interval={0} angle={-30} textAnchor="end" height={42} />
          <YAxis tick={{ fill: "#A7A39A", fontSize: 11 }} width={32} />
          <Tooltip
            contentStyle={{ background: "#17191E", border: "1px solid #1F2229", color: "#F4F1EA" }}
            formatter={(value) => [String(value), stat]}
          />
          {line != null && Number.isFinite(line) ? (
            <ReferenceLine y={line} stroke="#F5B301" strokeDasharray="4 4" label={{ value: `Line ${line}`, fill: "#F5B301", fontSize: 11 }} />
          ) : null}
          <Bar dataKey="value" radius={[4, 4, 0, 0]}>
            {data.map((entry) => (
              <Cell
                key={`${entry.date}-${entry.name}`}
                fill={entry.missing ? "#3a3d45" : line != null ? (entry.hit ? "#4CC38A" : "#E5484D") : "#F5B301"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
