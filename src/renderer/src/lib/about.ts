// Everything about one person or one project (core's personView and projectView) from this
// computer's records, for their pages. The phone's lib/about.ts is the same.
import { useMemo } from "react";
import { personView, projectView, type PersonView, type ProjectView } from "@myapp/core";
import { useList } from "@/store/records";

export function usePersonView(id: string, today: string): PersonView | null {
  const person = useList("person");
  const date = useList("date");
  const event = useList("event");
  const fund = useList("fund");
  const owed = useList("owed");
  const money = useList("money");
  const item = useList("item");
  const todo = useList("todo");
  const memory = useList("memory");
  return useMemo(() => personView(id, { person, date, event, fund, owed, money, item, todo, memory }, today), [id, person, date, event, fund, owed, money, item, todo, memory, today]);
}

export function useProjectView(id: string, today: string): ProjectView | null {
  const project = useList("project");
  const client = useList("client");
  const work_log = useList("work_log");
  const domain = useList("domain");
  const server = useList("server");
  const todo = useList("todo");
  const memory = useList("memory");
  return useMemo(() => projectView(id, { project, client, work_log, domain, server, todo, memory }, today), [id, project, client, work_log, domain, server, todo, memory, today]);
}
