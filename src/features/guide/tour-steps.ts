import type { Role } from "@/lib/session";

/** `target` is the data-tour value of the element to point at. Without one, or when it is hidden, the step shows in the middle. */
export type Step = { target?: string; title: string; text: string };

const LAST: Step[] = [
  { target: "account", title: "Your settings", text: "Change your name, phone number, password and theme here." },
  { target: "/guide", title: "The guide", text: "It explains every page with pictures. You can also start this tour again from there." },
];

export const TOUR: Record<Role, Step[]> = {
  employee: [
    { title: "Welcome to Ax team", text: "This short tour shows you where everything is. It takes about a minute." },
    { target: "clock", title: "Check in and out", text: "Press Check in when you start work. Take breaks here, and check out when you finish. Your hours are counted for you." },
    { target: "/employee/tasks", title: "Your tasks", text: "Press Start on a task to record your time. Tick its stages as you finish them, then send it for review." },
    { target: "/employee/projects", title: "Projects", text: "See the projects of your team, and how far each one is." },
    { target: "/employee/attendance", title: "Attendance", text: "Look up your earlier days, and ask for a correction if you forgot to check out." },
    { target: "/employee/leave", title: "Leave", text: "See the days you have left and apply for leave. Your manager is told at once." },
    ...LAST,
  ],
  manager: [
    { title: "Welcome to Ax team", text: "This short tour shows you how to run your team here. It takes about a minute." },
    { target: "clock", title: "Your own work time", text: "Managers check in and out too. An admin approves your leave and corrections." },
    { target: "/manager/team", title: "Your team", text: "Every group that you manage, with check-in, check-out, breaks and today's tasks. You can invite new members here." },
    { target: "/manager/leave", title: "Leave requests", text: "Approve or reject leave. A number in the menu shows how many requests wait for you." },
    { target: "/manager/projects", title: "Projects", text: "Plan a project, split it into modules and follow every stage." },
    { target: "/manager/tasks", title: "Tasks", text: "Plan work in the backlog, follow it on the board or in a list, and approve what is in review." },
    { target: "/manager/reports", title: "Reports", text: "Attendance, tasks, time and leave for any period, also as a CSV file." },
    ...LAST,
  ],
  admin: [
    { title: "Welcome to Ax team", text: "This short tour shows you how to set up the company. It takes about a minute." },
    { target: "/admin/organisation", title: "Departments and teams", text: "Start here. Create departments, then teams, and see who manages whom." },
    { target: "/admin/users", title: "Users", text: "Add people, choose their role and team, and approve new accounts." },
    { target: "/admin/attendance", title: "Attendance", text: "Check-ins and corrections of the whole company." },
    { target: "/admin/leave", title: "Leave", text: "Every request, who approved it and the days everyone has left." },
    { target: "/admin/projects", title: "Projects", text: "Follow every project, module by module." },
    { target: "/admin/settings", title: "Company settings", text: "Set the shift, holidays, leave types and timezone before your team starts." },
    ...LAST,
  ],
};
