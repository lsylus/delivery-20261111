"""Account-scoped saved projects and named plans sharing immutable model assets."""
from datetime import datetime, timezone
from ..domain.errors import require
from .repository import uid


def project_list(repo, principal):
    """List up to 100 readable projects without returning model geometry or paths."""
    with repo.tx() as c:
        rows = c.execute("""
            SELECT p.id, json_extract(p.body,'$.name') AS name,
                   json_extract(p.body,'$.created_at') AS created_at,
                   json_extract(p.body,?) AS revision,
                   json_extract(m.body,'$.snapshot.source_manifest.main_file') AS filename,
                   json_array_length(json_extract(m.body,'$.snapshot.instances')) AS instance_count,
                   (SELECT COUNT(*) FROM project_plans s WHERE s.project=p.id AND s.module=?) AS plan_count
            FROM projects p
            LEFT JOIN host_project_access a ON a.project=p.id AND a.owner=?
            LEFT JOIN revisions r ON r.id=json_extract(p.body,?)
            LEFT JOIN models m ON m.id=json_extract(r.body,'$.model_ref.model_id') AND m.project=p.id
            WHERE p.owner=? AND (a.can_read IS NULL OR a.can_read=1)
            ORDER BY p.rowid DESC LIMIT 101
        """, (f'$.module_states.{principal.module}', principal.module, principal.owner,
              f'$.module_states.{principal.module}', principal.owner)).fetchall()
        return dict(projects=[dict(id=r['id'], name=r['name'], created_at=r['created_at'],
                    revision=r['revision'] or 'empty', filename=r['filename'],
                    instance_count=r['instance_count'] or 0,
                    plan_count=r['plan_count'] or int(bool(r['revision']))) for r in rows[:100]],
                    has_more=len(rows)>100)


def plans(repo, principal, project):
    with repo.tx() as c:
        p = repo.bound(c, principal, project)
        active = c.execute('SELECT plan FROM active_project_plans WHERE project=? AND module=?',
                           (project, principal.module)).fetchone()
        rows = c.execute('SELECT * FROM project_plans WHERE project=? AND module=? ORDER BY created_at,id',
                         (project, principal.module)).fetchall()
        values = [dict(id=r['id'], name=r['name'], revision=r['revision'],
                       created_at=r['created_at'], updated_at=r['updated_at'],
                       active=active is not None and active['plan']==r['id']) for r in rows]
        if not values and repo.head(p, principal.module) != 'empty':
            values = [dict(id='current', name='当前方案', revision=repo.head(p, principal.module),
                           created_at=p['created_at'], updated_at=p['created_at'], active=True)]
        return dict(plans=values)


def _editable(repo, c, principal, project, expected):
    p = repo.bound(c, principal, project)
    repo.expected(p, principal.module, expected)
    pending = c.execute("""SELECT 1 FROM runs WHERE project=? AND module=?
                         AND state IN ('queued','running','cancel_requested') LIMIT 1""",
                        (project, principal.module)).fetchone()
    require(pending is None, 409, 'project_busy', 'Wait for the current project task to finish')
    return p


def create_plan(repo, principal, project, name, expected):
    """Start a fresh selection while retaining the previous plan and parsed model."""
    with repo.tx() as c:
        p = _editable(repo, c, principal, project, expected)
        require(expected != 'empty', 409, 'model_required', 'Import a model before creating a plan')
        previous = repo.revision(c, project, principal.module, expected)
        repo.model(c, principal, project, previous['model_ref']['model_id'])
        now = datetime.now(timezone.utc).isoformat()
        active = c.execute('SELECT plan FROM active_project_plans WHERE project=? AND module=?',
                           (project, principal.module)).fetchone()
        if active is None:
            original = uid()
            c.execute('INSERT INTO project_plans VALUES(?,?,?,?,?,?,?)',
                      (original, project, principal.module, '原方案', expected, now, now))
        plan = uid()
        revision = repo.make_revision(c, project, principal.module, 'empty', previous['model_ref'], {})
        c.execute('INSERT INTO project_plans VALUES(?,?,?,?,?,?,?)',
                  (plan, project, principal.module, name, revision['id'], now, now))
        c.execute('INSERT OR REPLACE INTO active_project_plans VALUES(?,?,?)',
                  (project, principal.module, plan))
        repo.move_head(c, p, principal.module, revision)
        return dict(id=plan, name=name, revision=revision['id'])


def activate_plan(repo, principal, project, plan, expected):
    with repo.tx() as c:
        p = _editable(repo, c, principal, project, expected)
        row = c.execute('SELECT * FROM project_plans WHERE id=? AND project=? AND module=?',
                        (plan, project, principal.module)).fetchone()
        require(row is not None, 404, 'not_found', 'Plan is not visible in this project')
        revision = repo.revision(c, project, principal.module, row['revision'])
        c.execute('INSERT OR REPLACE INTO active_project_plans VALUES(?,?,?)',
                  (project, principal.module, plan))
        repo.move_head(c, p, principal.module, revision)
        return dict(id=plan, name=row['name'], revision=revision['id'])
