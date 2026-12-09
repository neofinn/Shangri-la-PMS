// Loads demo data (team, projects, tickets, day-end notes) into an EMPTY system.
// Usage: npm run seed      (all demo users get the password "password123")
const { db, hashPassword, tx } = require('./db');

if (db.prepare('SELECT COUNT(*) AS n FROM projects').get().n > 0) {
  console.log('Database already has projects - seed skipped.');
  process.exit(0);
}

const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const pw = hashPassword('password123');

tx(() => {
  const addUser = (name, email, role, designation) => Number(db.prepare(
    'INSERT OR IGNORE INTO users (name, email, password_hash, role, designation) VALUES (?,?,?,?,?)',
  ).run(name, email, pw, role, designation).lastInsertRowid) || db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;

  const mgr = addUser('Ravi Kumar', 'ravi@shangrila.local', 'manager', 'Project Manager');
  const e1 = addUser('Anita Sharma', 'anita@shangrila.local', 'engineer', 'Senior Modeler (Tekla)');
  const e2 = addUser('Mohammed Irfan', 'irfan@shangrila.local', 'engineer', 'Detailer');
  const e3 = addUser('Priya Nair', 'priya@shangrila.local', 'engineer', 'Checker');
  const e4 = addUser('Suresh Babu', 'suresh@shangrila.local', 'engineer', 'Drafter (AutoCAD)');

  const addProject = (code, name, client, location, software, lead, start, due, description) => Number(db.prepare(
    `INSERT INTO projects (code, name, client, location, software, lead_id, start_date, due_date, description, nas_path, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(code, name, client, location, software, lead, start, due, description, `\\\\NAS\\Projects\\${code}`, mgr).lastInsertRowid);

  let seqs = {};
  const addTask = (pid, code, t) => {
    seqs[code] = (seqs[code] || 0) + 1;
    db.prepare('UPDATE projects SET task_seq = ? WHERE id = ?').run(seqs[code], pid);
    const id = Number(db.prepare(`INSERT INTO tasks (project_id, key, title, description, type, scope, area, status, priority, assignee_id,
      reporter_id, start_date, due_date, estimated_hours, progress, completed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      pid, `${code}-${seqs[code]}`, t.title, t.description || null, t.type, t.scope || 'Part', t.area || null, t.status, t.priority || 'Medium',
      t.assignee, mgr, t.start || day(-10), t.due, t.est || null, t.progress || 0, t.status === 'Done' ? new Date().toISOString() : null,
    ).lastInsertRowid);
    db.prepare('INSERT INTO activity (project_id, task_id, user_id, action) VALUES (?,?,?,?)').run(pid, id, mgr, `created ${code}-${seqs[code]}`);
    return id;
  };
  const note = (task, user, offset, hours, progress, work, next, blockers) => db.prepare(
    'INSERT INTO daily_notes (task_id, user_id, note_date, hours, progress, work_done, next_steps, blockers) VALUES (?,?,?,?,?,?,?,?)',
  ).run(task, user, day(offset), hours, progress, work, next || null, blockers || null);

  // Project 1: split into parts
  const p1 = addProject('SE-2401', 'Riverside Warehouse - Steel Detailing', 'Apex Fabricators', 'Houston, TX', 'Tekla Structures', e1,
    day(-14), day(18), 'Pre-engineered warehouse, 120m x 60m. Main frames, purlins, girts, bracing and mezzanine. AISC 360-16. Submit for approval in 2 sequences.');
  const t1 = addTask(p1, 'SE-2401', { title: 'Model main frames & bracing', type: '3D Modeling', area: 'Seq 1, Grid 1-8', status: 'In Progress', priority: 'High', assignee: e1, due: day(3), est: 60, progress: 65 });
  const t2 = addTask(p1, 'SE-2401', { title: 'Model mezzanine framing', type: '3D Modeling', area: 'Seq 2, Grid A-C / 9-14', status: 'In Progress', assignee: e2, due: day(6), est: 40, progress: 30 });
  const t3 = addTask(p1, 'SE-2401', { title: 'Anchor bolt plan & setting details', type: 'Anchor Bolt Plans', status: 'In Review', priority: 'Urgent', assignee: e4, due: day(-1), est: 16, progress: 100 });
  addTask(p1, 'SE-2401', { title: 'Check anchor bolt plan', type: 'Checking / QA', status: 'To Do', priority: 'Urgent', assignee: e3, due: day(1), est: 6 });
  addTask(p1, 'SE-2401', { title: 'Shop drawings - Seq 1 beams & columns', type: 'Shop Drawings', area: 'Seq 1', status: 'To Do', assignee: null, due: day(12), est: 80 });
  addTask(p1, 'SE-2401', { title: 'Erection drawings - Seq 1', type: 'Erection Drawings', area: 'Seq 1', status: 'To Do', assignee: e4, due: day(14), est: 24 });

  // Project 2: assigned as a whole
  const p2 = addProject('SE-2402', 'Greenfield School Canopy', 'BuildRight Contractors', 'Dallas, TX', 'AutoCAD', e2,
    day(-5), day(9), 'Small canopy structure - 14 columns, HSS framing. Full package: GA, shop and erection drawings.');
  const t5 = addTask(p2, 'SE-2402', { title: 'Complete project scope - Greenfield School Canopy', type: 'Full Project', scope: 'Full', status: 'In Progress', priority: 'High', assignee: e2, due: day(9), est: 70, progress: 40 });

  // Project 3: revision work
  const p3 = addProject('SE-2398', 'Metro Retail Mall - Phase 2', 'Steelworks Inc.', 'Austin, TX', 'Tekla Structures', e3,
    day(-40), day(25), 'Phase 2 detailing. Revision B received per architect changes on Level 3.');
  const t6 = addTask(p3, 'SE-2398', { title: 'Incorporate Rev B changes - Level 3', type: 'Revision', area: 'Level 3, Grid D-H', status: 'In Progress', priority: 'High', assignee: e1, due: day(4), est: 20, progress: 50 });
  addTask(p3, 'SE-2398', { title: 'RFI: beam elevation conflict at grid F/7', type: 'RFI', status: 'On Hold', assignee: e3, due: day(2) });
  addTask(p3, 'SE-2398', { title: 'Phase 2 GA drawings', type: 'GA Drawings', status: 'Done', assignee: e4, due: day(-6), est: 30, progress: 100 });

  // New work received after the project started (tracked separately from the original scope).
  const w1 = Number(db.prepare(`INSERT INTO work_packages (project_id, name, reference, description, received_date, due_date, created_by)
    VALUES (?,?,?,?,?,?,?)`).run(p1, 'Mezzanine stair & handrails', 'CO-02', 'Client added a steel stair with handrails from mezzanine to ground floor (email 05-Dec).',
    day(-3), day(10), mgr).lastInsertRowid);
  const t7 = addTask(p1, 'SE-2401', { title: 'Model stair stringers, treads & handrails', type: '3D Modeling', area: 'Grid C/12-13', status: 'In Progress', priority: 'High', assignee: e2, due: day(7), est: 14, progress: 20 });
  const t8 = addTask(p1, 'SE-2401', { title: 'Stair shop drawings', type: 'Shop Drawings', status: 'To Do', assignee: e4, due: day(10), est: 10 });
  db.prepare('UPDATE tasks SET package_id = ? WHERE id IN (?, ?)').run(w1, t7, t8);
  note(t7, e2, -1, 3, 20, 'Stair stringers modeled, treads in progress.', 'Handrails and landing connection.');

  note(t1, e1, -2, 8, 50, 'Modeled frames on grid 1-5 including haunch connections.', 'Continue grid 6-8, add X-bracing.');
  note(t1, e1, -1, 8.5, 65, 'Completed frames on grid 6-8. Started rod bracing at roof level.', 'Finish wall bracing, clash check.', 'Base plate size at grid 8 not clear on contract drawing S-201 - need confirmation.');
  note(t2, e2, -1, 4, 30, 'Mezzanine beams modeled on grid A-B.', 'Grid B-C beams and stair openings.');
  note(t3, e4, -1, 7, 100, 'Finished anchor bolt plan and 6 setting details. Sent for checking.', null);
  note(t5, e2, -1, 4, 40, 'Canopy GA plan and elevations drafted.', 'Start HSS connection details.');
  note(t6, e1, -2, 3, 50, 'Reviewed Rev B clouds, updated 12 beams on Level 3.', 'Update connections and re-issue drawings.', 'Waiting on RFI response for F/7 conflict.');
});

console.log('Demo data loaded. Demo logins (password "password123"):');
console.log('  manager:  ravi@shangrila.local');
console.log('  engineer: anita@shangrila.local, irfan@shangrila.local, priya@shangrila.local, suresh@shangrila.local');
