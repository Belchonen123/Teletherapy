"use client";

import { DateTime } from "luxon";
import { useMemo, useState } from "react";
import {
  CalendarPlus,
  Minus,
  Plus,
  ShieldBan,
  Stethoscope,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type WeeklyRule = {
  _id: string;
  kind: "weekly_rule";
  timezone: string;
  weekday: number;
  startMinuteLocal: number;
  endMinuteLocal: number;
  status: "available" | "blocked" | "in_person_only";
  visitTypes?: Array<"initial" | "individual" | "family" | "group">;
  note?: string;
};

type Props = {
  timezone: string;
  bufferMinutes: number;
  rules: WeeklyRule[];
  onSaveRule: (input: {
    weekday: number;
    startMinuteLocal: number;
    endMinuteLocal: number;
    status: WeeklyRule["status"];
    visitTypes: string[];
  }) => void;
};

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const visitTypeOptions = [
  { id: "initial", label: "Initial" },
  { id: "individual", label: "Follow-up" },
  { id: "family", label: "Family" },
  { id: "group", label: "Group" },
] as const;

function minutesToLabel(minute: number) {
  const hh = Math.floor(minute / 60);
  const mm = minute % 60;
  const dt = DateTime.fromObject({ hour: hh, minute: mm });
  return dt.toFormat("h:mm a");
}

function clampMinute(value: number) {
  return Math.max(0, Math.min(24 * 60, Math.floor(value)));
}

export function WeeklyAvailabilityGrid(props: Props) {
  const [weekday, setWeekday] = useState(1);
  const [startMinute, setStartMinute] = useState(9 * 60);
  const [endMinute, setEndMinute] = useState(17 * 60);
  const [status, setStatus] = useState<WeeklyRule["status"]>("available");
  const [visitTypes, setVisitTypes] = useState<string[]>(["individual"]);

  const rulesByDay = useMemo(() => {
    const map = new Map<number, WeeklyRule[]>();
    for (const rule of props.rules) {
      const list = map.get(rule.weekday) ?? [];
      list.push(rule);
      map.set(rule.weekday, list);
    }
    for (const [key, list] of map.entries()) {
      list.sort((a, b) => a.startMinuteLocal - b.startMinuteLocal);
      map.set(key, list);
    }
    return map;
  }, [props.rules]);

  const nowLabel = useMemo(() => {
    const now = DateTime.now().setZone(props.timezone);
    return `${now.toFormat("cccc, LLL d")} (${props.timezone})`;
  }, [props.timezone]);

  function toggleVisitType(id: string) {
    setVisitTypes((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  }

  function save() {
    props.onSaveRule({
      weekday,
      startMinuteLocal: clampMinute(startMinute),
      endMinuteLocal: clampMinute(endMinute),
      status,
      visitTypes,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium">Weekly availability</p>
          <p className="text-xs text-muted-foreground">
            {nowLabel} · Buffer {props.bufferMinutes} min
          </p>
        </div>
        <Badge variant="secondary">Stored in UTC (rendered local)</Badge>
      </div>

      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Day</span>
            <select
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={weekday}
              onChange={(e) => setWeekday(Number(e.target.value))}
            >
              {weekdays.map((label, index) => (
                <option key={label} value={index}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1 text-sm">
            <span className="font-medium">Start</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setStartMinute((v) => Math.max(0, v - 30))}
                aria-label="Start earlier"
              >
                <Minus className="size-4" aria-hidden="true" />
              </Button>
              <span className="min-w-24 text-sm">
                {minutesToLabel(startMinute)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setStartMinute((v) => Math.min(24 * 60, v + 30))}
                aria-label="Start later"
              >
                <Plus className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </label>

          <label className="grid gap-1 text-sm">
            <span className="font-medium">End</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setEndMinute((v) => Math.max(0, v - 30))}
                aria-label="End earlier"
              >
                <Minus className="size-4" aria-hidden="true" />
              </Button>
              <span className="min-w-24 text-sm">
                {minutesToLabel(endMinute)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setEndMinute((v) => Math.min(24 * 60, v + 30))}
                aria-label="End later"
              >
                <Plus className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </label>

          <label className="grid gap-1 text-sm">
            <span className="font-medium">Slot type</span>
            <select
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as WeeklyRule["status"])
              }
            >
              <option value="available">Available</option>
              <option value="in_person_only">In-person only</option>
              <option value="blocked">Blocked</option>
            </select>
          </label>
        </div>

        <div className="mt-4 space-y-2">
          <p className="text-sm font-medium">Visit types</p>
          <div className="flex flex-wrap gap-2">
            {visitTypeOptions.map((opt) => {
              const active = visitTypes.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleVisitType(opt.id)}
                  className={[
                    "inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs transition",
                    active
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/30",
                  ].join(" ")}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="button" onClick={save}>
            <CalendarPlus className="mr-2 size-4" aria-hidden="true" />
            Add weekly rule
          </Button>
          <p className="text-xs text-muted-foreground">
            Weekly rules repeat in your timezone and convert to UTC for storage.
          </p>
        </div>
      </Card>

      <div className="grid gap-3">
        {weekdays.map((label, index) => {
          const rules = rulesByDay.get(index) ?? [];
          return (
            <Card key={label} className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">{label}</p>
                <Badge variant="outline">{rules.length} rules</Badge>
              </div>
              {rules.length ? (
                <div className="mt-3 grid gap-2">
                  {rules.map((rule) => {
                    const icon =
                      rule.status === "blocked"
                        ? ShieldBan
                        : rule.status === "in_person_only"
                          ? Stethoscope
                          : CalendarPlus;
                    const Icon = icon;
                    return (
                      <div
                        key={rule._id}
                        className="flex flex-col gap-1 rounded-md border border-border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="inline-flex items-center gap-2 font-medium">
                            <Icon
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            {minutesToLabel(rule.startMinuteLocal)} -{" "}
                            {minutesToLabel(rule.endMinuteLocal)}
                            <span className="ml-2 text-xs text-muted-foreground capitalize">
                              {rule.status.replaceAll("_", " ")}
                            </span>
                          </p>
                          {rule.visitTypes?.length ? (
                            <p className="text-xs text-muted-foreground">
                              {rule.visitTypes.join(", ")}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  No weekly rules yet.
                </p>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
