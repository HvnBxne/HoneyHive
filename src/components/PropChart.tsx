"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { GameLogEntry } from "@/lib/types";

export function PropChart({
  games,
  stat,
  line,
  side,
}: {
  games: GameLogEntry[];
  stat: string;
  line: number;
  side: "over" | "under";
}) {
  const data = [...games]
    .slice(0, 20)
    .reverse()
    .map((g) => {
      const value = g.stats[stat] ?? 0;
      const hit = side === "over" ? value > line : value < line;
      return {
        name: `${g.atVs}${g.opponentAbbr}`,
        value,
        hit,
        date: g.date.slice(0, 10),
      };
    });
  const avg = data.length ? data.reduce((a, b) => a + b.value, 0) / data.length : 0;
  const sorted = [...data.map((d) => d.value)].sort((a, b) => a - b);
  const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid stroke="rgba(244,241,234,0.06)" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: "#A7A39A", fontSize: 11 }} />
          <YAxis tick={{ fill: "#A7A39A", fontSize: 11 }} />
          <Tooltip
            contentStyle={{ background: "#17191E", border: "1px solid #1F2229", color: "#F4F1EA" }}
            formatter={(value) => [String(value), stat]}
          />
          <ReferenceLine y={line} stroke="#F5B301" strokeDasharray="4 4" label={{ value: `Line ${line}`, fill: "#F5B301", fontSize: 11 }} />
          <ReferenceLine y={avg} stroke="#FFD666" strokeDasharray="2 2" />
          <ReferenceLine y={med} stroke="#A7A39A" strokeDasharray="2 6" />
          <Bar dataKey="value" radius={[4, 4, 0, 0]}>
            {data.map((entry) => (
              <Cell key={entry.date + entry.name} fill={entry.hit ? "#4CC38A" : "#E5484D"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
