import { describe, expect, it } from "vitest";
import { welcomeText } from "@/features/people/welcome-mail";

const person = { name: "Nila", email: "nila@example.test", joiningDate: "2026-01-05", teams: ["Media: Video"] };

describe("welcome email", () => {
  it("gives an employee created by an admin everything needed to start", () => {
    const text = welcomeText({ ...person, role: "employee", temporaryPassword: "temp-pass-123" }, "https://team.test");
    for (const part of ["Hello Nila", "Welcome to the Axxeler team", "https://team.test/login", "nila@example.test", "Temporary password: temp-pass-123", "Role: Employee", "Team: Media: Video", "Check in"]) expect(text).toContain(part);
  });
  it("mentions no temporary password to someone who chose their own", () => {
    const text = welcomeText({ ...person, role: "manager", teams: ["A: B", "A: C"] }, "https://team.test");
    expect(text).not.toContain("Temporary password");
    expect(text).toContain("the password you chose");
    expect(text).toContain("Teams: A: B, A: C");
  });
});
