# Shangri-la PMS

Project management system for **Shangri-la Engineering**, a structural detailing and drafting firm. It works like Jira, set up for CAD detailing work: projects are split into tickets (or given whole to one engineer), each ticket has an assignee and a deadline, and engineers write a **day-end note** every day.

## Features

- **Projects**: code, client (fabricator or contractor), site, software (Tekla, SDS2, AutoCAD…), lead, start date and deadline, and scope.
- **Assign a whole project or parts of it**
  - *Assign whole project* creates one **Full Project** ticket for one engineer.
  - *Add part ticket* splits the work by type and area, for example "3D Modeling – Seq 1, Grid A‑D", "Shop Drawings", "Checking / QA", "Revision", "RFI".
- **New work added to a running project.** Use *Add new work* when the client sends extra scope, a change order or a revision. Record what it is, the client's reference (CO‑03, RFI‑12, Rev C…), the date it was received and its deadline. You can assign it straight away or split it into tickets. Each addition is tracked **separately from the original scope**, with its own progress and hours, so you can bill it on its own. Adding work to a Completed or On Hold project re-opens it.
- **Tickets** have keys like `SE-2401-3`. Each one has an assignee, a deadline, a priority, estimated hours, progress, and a status (To Do → In Progress → In Review → On Hold → Done).
- **Kanban board** for each project. Drag cards between columns to change their status.
- **Day-end report**: each engineer sees all their open tickets on one page and logs hours, work done, next steps and blockers or RFIs for each.
- **Manager dashboard** shows overdue tickets, tickets due this week, unassigned work, tickets waiting for checking, and who has or hasn't sent today's note. Blockers raised recently are listed too.
- **Reports**: a daily report of all notes for any date, plus a timesheet with CSV export. The timesheet shows hours by engineer and project, or by project and added work (for billing extra work).
- **Project folder on the NAS**: each project can store its NAS path, for example `\\NAS\Projects\SE-2401`, with a one-click copy button.
- **Automatic daily backups** of the database, which admins can see under Team.
- **Comments and history** on every ticket, so you can see who changed what and when.
- **Roles**
  - **Engineers** can see all projects, update the status and progress of their own tickets, and write day-end notes.
  - **Managers** can also create and edit projects and tickets, assign work, and view reports.
  - **Admins** can also manage team accounts.

## Running it on the office NAS (recommended)

See **[docs/NAS-SETUP.md](docs/NAS-SETUP.md)** for step-by-step instructions for Synology, QNAP and other NAS systems with Docker. In short, copy this folder to the NAS, set your time zone and admin login in `docker-compose.yml`, then run:

```bash
docker compose up -d --build     # then open http://<NAS-IP>:3000
```

## Running it on a PC / server

Requires **Node.js 22.13 or newer**. The database is Node's built-in SQLite, so you don't need a separate database server.

```bash
npm install
npm start            # http://localhost:3000
```

The first time it starts, it creates an admin account: `admin@shangrila.local` / `admin123`. **Change this password** on the Account page. To use your own login instead, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before the first start.

Optional demo data (sample projects, team and notes; every demo user's password is `password123`):

```bash
npm run seed
```

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `data/pms.db` | SQLite database file. Keep it on a local disk, not a network share. |
| `BACKUP_DIR` | `data/backups` | Where the daily backup copies go |
| `BACKUP_KEEP` | `30` | How many daily backups to keep (`0` turns them off) |
| `TZ` | system time zone | Office time zone, which decides what "today" is |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | see above | First admin account (used only on an empty database) |

Anyone on the office network can then open it in a browser at `http://<that-machine's-IP>:3000`.
