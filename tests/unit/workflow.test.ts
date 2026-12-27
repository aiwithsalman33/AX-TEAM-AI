import { describe, expect, it } from "vitest";
import { movesFrom, STATUSES } from "@/features/tasks/workflow";

describe("the moves a page offers", () => {
  const all = (viewer: Parameters<typeof movesFrom>[1]) => STATUSES.map((s) => movesFrom(s, viewer));

  it("an assignee goes forward up to the review", () => {
    expect(all({ admin: false, manages: false, own: true })).toEqual([[], ["in_progress"], ["in_review"], [], []]);
  });
  it("a manager plans, approves and moves back", () => {
    expect(all({ admin: false, manages: true, own: false })).toEqual([["todo"], ["backlog", "in_progress"], ["backlog", "todo", "in_review"], ["backlog", "todo", "in_progress", "completed"], ["backlog", "todo", "in_progress", "in_review"]]);
  });
  it("nobody approves their own work, except an admin", () => {
    expect(movesFrom("in_review", { admin: false, manages: true, own: true })).not.toContain("completed");
    expect(movesFrom("in_review", { admin: true, manages: true, own: true })).toContain("completed");
  });
});
