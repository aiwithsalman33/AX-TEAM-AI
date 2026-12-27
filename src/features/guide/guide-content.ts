import type { Role } from "@/lib/session";

/** `image` is a file in public/guide, made by "npm run guide:screenshots". */
export type Topic = { id: string; title: string; text: string; steps: string[]; image?: { name: string; alt: string }; link?: { href: string; label: string } };

const SETTINGS: Topic = {
  id: "settings", title: "Change your settings", text: "Your name, phone number, password and theme are on one page.",
  steps: ["Open Settings in the menu, or choose your name at the top.", "Change your name or phone number, then press Save profile.", "To change your password, enter the current one and the new one twice. It needs at least 10 characters.", "Choose the light theme, the dark theme, or the same as your device."],
  image: { name: "settings", alt: "The settings page with profile, password and appearance" }, link: { href: "/settings", label: "Open settings" },
};

export const GUIDE: Record<Role, Topic[]> = {
  employee: [
    {
      id: "check-in", title: "Check in, take breaks and check out", text: "Your work time starts when you check in, not when you sign in.",
      steps: ["Press Check in on the Today page when you start.", "Press Take break before a break, and Resume after it. Breaks do not count as work time.", "Press Check out when you finish. Signing out also checks you out."],
      image: { name: "employee-today", alt: "The Today page with the work timer and open tasks" }, link: { href: "/employee", label: "Open Today" },
    },
    {
      id: "tasks", title: "Record time on your tasks", text: "Each task goes from To do to In progress, In review and Done. Your manager approves the last step.",
      steps: ["Press Start on a task. Only one task runs at a time: starting another one pauses the first.", "A break pauses the task, and it continues when you resume. Checking out stops it.", "When every stage is done, press Send for review on the task, or drag its card to In review. For a video edit, you are asked for the Google Drive link of the video."],
      image: { name: "employee-tasks", alt: "The task board with the time spent on each task" }, link: { href: "/employee/tasks", label: "Open My tasks" },
    },
    {
      id: "stages", title: "Update the stages of a task", text: "Stages show how far a task is.",
      steps: ["Open a task to see its stages.", "Press the circle next to a stage when it is done. Your name and the time are saved.", "Add your own stages, one per line, if the work needs more steps.", "Write a comment to ask your manager something."],
      image: { name: "employee-task", alt: "A task with its stages, details and time spent" },
    },
    {
      id: "leave", title: "Apply for leave", text: "Your manager gets an email, and the request appears on their dashboard.",
      steps: ["Open Leave and press Apply for leave.", "Choose the type and the dates. You see how many days it uses before you send it.", "Follow the decision on the same page. You also get an email."],
      image: { name: "employee-leave", alt: "Leave balances and requests" }, link: { href: "/employee/leave", label: "Open Leave" },
    },
    {
      id: "corrections", title: "Fix a forgotten check-out", text: "Hours without a check-out are not counted until they are corrected.",
      steps: ["Open Attendance and find the day.", "Press Correct, enter the real times and a reason.", "Your manager approves it, and the hours are added."],
      link: { href: "/employee/attendance", label: "Open Attendance" },
    },
    SETTINGS,
  ],
  manager: [
    {
      id: "day", title: "See your team's day", text: "The dashboard shows everyone in your teams and updates every 30 seconds.",
      steps: ["Look at My team now for the check-in, check-out, breaks and hours of each person.", "Tasks today shows the time on each task. A green dot marks the one that is running.", "Choose a name for that person's attendance, leave, tasks and time."],
      image: { name: "manager-dashboard", alt: "The manager dashboard with the team's status, breaks and tasks" }, link: { href: "/manager", label: "Open the dashboard" },
    },
    {
      id: "team", title: "Invite team members", text: "New members can sign in at once. No admin approval is needed.",
      steps: ["Open My team. Each of your groups has its own table.", "Press Invite member, enter the name and email, and choose the team.", "Pass on the temporary password if email is not set up. It must be changed at the first sign-in."],
      image: { name: "manager-team", alt: "The groups of a manager, with every member" }, link: { href: "/manager/team", label: "Open My team" },
    },
    {
      id: "projects", title: "Run a project in modules", text: "A project has a start and a due date. Its modules are tasks, and each task has stages.",
      steps: ["Open Projects and press New project. Seven days are filled in, and you can change them.", "Open the project and press Add module for each part of the work. Choose who does it.", "Write the stages, one per line. The progress updates when they are finished."],
      image: { name: "manager-project", alt: "A project with its modules, stages and time spent" }, link: { href: "/manager/projects", label: "Open Projects" },
    },
    {
      id: "tasks", title: "Plan, follow and approve tasks", text: "A task moves one step at a time: Backlog, To do, In progress, In review, Done.",
      steps: ["Open Tasks and press New task. Put it in To do, or in the Backlog to plan it later.", "Follow the work on the Board, or switch to List to sort and filter. Drag a card, or use its status menu, to move it.", "Open a task in In review. Press Approve, or Request changes and say what to change.", "You can give tasks to yourself too. Another manager or an admin approves those."],
      image: { name: "manager-tasks", alt: "The task board with four columns, filters and cards" }, link: { href: "/manager/tasks", label: "Open Tasks" },
    },
    {
      id: "leave", title: "Decide on leave", text: "You get an email for each request, and the menu shows how many are waiting.",
      steps: ["Open Leave. You see who else in the team is away on the same dates.", "Press Approve, or press Reject and give a reason.", "The employee gets an email, and the balance is updated."],
      image: { name: "manager-leave", alt: "Leave requests that wait for a decision, and the calendar" }, link: { href: "/manager/leave", label: "Open Leave" },
    },
    {
      id: "reports", title: "Download reports", text: "Time on tasks lists the hours per person, project and task.",
      steps: ["Open Reports and choose attendance, tasks, time or leave.", "Set the dates and the team, then press Apply.", "Press Download CSV to open it in Excel or Google Sheets."],
      image: { name: "manager-reports", alt: "The report about time on tasks" }, link: { href: "/manager/reports", label: "Open Reports" },
    },
    SETTINGS,
  ],
  admin: [
    {
      id: "company", title: "1. Set the company rules", text: "Do this first, because attendance and leave depend on it.",
      steps: ["Open Company settings and set the timezone, the shift and the weekly days off.", "Add the holidays, and check the leave types and days per year.", "Press Send test email to check that emails arrive. The email values are set on the server."],
      link: { href: "/admin/settings", label: "Open Company settings" },
    },
    {
      id: "organisation", title: "2. Create departments and teams", text: "A team can be any group, such as Interns, Batch 1 or Batch 2.",
      steps: ["Press New department, for example Engineering.", "Press Add team in the department for each group.", "Switch to By manager to see who manages whom."],
      image: { name: "admin-organisation", alt: "Departments with their teams, managers and members" }, link: { href: "/admin/organisation", label: "Open Departments and teams" },
    },
    {
      id: "users", title: "3. Add people", text: "Each employee belongs to one team. A manager can manage several.",
      steps: ["Open Users and press New user. Choose the role and the team.", "For a manager, tick the teams they manage.", "People can also create an account themselves. Approve them at the top of this page."],
      image: { name: "admin-users", alt: "The list of users with their roles and teams" }, link: { href: "/admin/users", label: "Open Users" },
    },
    {
      id: "dashboard", title: "4. Follow the company", text: "The dashboard shows everyone today, and updates every 30 seconds.",
      steps: ["Everyone today lists check-in, check-out, breaks, hours and tasks.", "Managers and their work shows each manager's own tasks and those of their teams. Choose a name for the details.", "Open Projects to follow every project, module by module.", "Open the audit log to see who changed what."],
      image: { name: "admin-dashboard", alt: "The admin dashboard with everyone's day" }, link: { href: "/admin", label: "Open the dashboard" },
    },
    SETTINGS,
  ],
};
