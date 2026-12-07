# Independent thermal service — 0.3.0-comsol.1

The service owns persistent projects, history, STEP import, document extraction, standard thermal inputs, six-direction orbital flux, immutable run snapshots and an asynchronous execution queue. The default solver is now **local COMSOL on the 5090 Linux host**. The DSH plugin remains a separate Node application.

## Native deployment

Use Python 3.12 with `service/requirements.txt` installed and the licensed COMSOL 6.4 executable available on the same host. COMSOL is not supplied by pip or this repository.

```sh
export THERMAL_DATA_DIR=/absolute/persistent/thermal-data
export THERMAL_SOLVER=comsol
export THERMAL_COMSOL_BIN=/usr/local/bin/comsol
/path/to/venv/bin/python scripts/start-comsol-service.py --port 8790
```

Run the command from the repository root. The script uses one Uvicorn worker and loopback binding by default. Do not use multiple workers, reload mode or concurrent service replicas against the same data directory. Back up the entire persistent directory, including `_comsol_jobs`, imports, documents, run snapshots and artifacts. To preserve installed project history, stop the old service and point the new service to the same backed-up directory.

The existing Dockerfiles and `compose.yaml` do not include COMSOL. Compose explicitly retains the legacy NX worker mode; it does not gain access to host COMSOL by setting an executable path. For current COMSOL use the native deployment above. See [the 5090 guide](../docs/COMSOL-5090.md) for exact evidence and limitations.

## Configuration

| Variable | Meaning |
|---|---|
| `THERMAL_SOLVER` | `comsol` by default; `nx` for explicit legacy compatibility |
| `THERMAL_DATA_DIR` | Persistent absolute project directory; script requires this value |
| `THERMAL_COMSOL_BIN` | COMSOL launcher, default resolved `comsol` or `/usr/local/bin/comsol` |
| `THERMAL_COMSOL_THREADS` | Native solver thread count, default 2 |
| `THERMAL_COMSOL_TIMEOUT_S` | Native batch timeout, default 900 seconds; preparation/compilation are separate |
| `THERMAL_SERVICE_TOKEN` | Service bearer token; configure the DSH host and MCP with the same value |
| `THERMAL_MAX_UPLOAD_MB` | Upload limit, default 200 MiB |
| `THERMAL_GEOMETRY_TIMEOUT_SECONDS` | Independent geometry import timeout, default 300 seconds |
| `THERMAL_NX_WORKER_URL` | Only used when `THERMAL_SOLVER=nx` |
| `THERMAL_NX_WORKER_TOKEN` | Legacy worker token; never sent to browser |

## Queue and API

- `GET /api/health` reports service availability, geometry support and selected solver availability. COMSOL health checks executable access, not a license checkout or test solve on each request.
- Edits normalize units and estimates and create input revisions. They do **not** submit calculations. `POST /api/projects/{id}/runs` explicitly queues one immutable job per requested case, returning immediately with run IDs.
- Each job retains the frozen snapshot and STEP checksum. A detached executor compiles the job-local Java kernel, creates the native COMSOL assembly, solves and exports results. Idempotent replay uses the same immutable run ID.
- HTTP service restart reconciles persistent job IDs without killing the detached executor or duplicating the calculation. Solver/executor failure is reported as failed with inputs retained; this does not claim mid-solve checkpoint recovery after machine failure.
- Cancel requests are persisted. Submitted jobs are only marked cancelled after the native process has stopped. Tasks not yet submitted can be cancelled immediately.
- Geometry metadata retains stable component and face identities. The source STEP tessellation remains an input preview. Native result GLB has `source=comsol`, actual temperature colors and a reported Kelvin range.
- Completed COMSOL runs require finite statistics covering every component, native `.mph`, registered artifacts and a readback hash matching the frozen snapshot. No fabricated fallback result is used.
- Downloads use registered local artifacts. Export packages preserve input and execution provenance. Existing archive checks, revision conflicts, document handling and session binding remain in place.

The external project routes remain in `docs/API-CONTRACT.md`. The internal NX HTTP worker protocol is legacy-only. COMSOL runs locally without a new worker port; its result and readback additions are described in `docs/COMSOL-5090.md`.

## Validation

```sh
cd service
python -m pytest tests -q
```

The COMSOL adapter unit tests are self-contained and do not invoke the commercial solver. Actual native acceptance scripts live in `scripts/check_comsol_*.py`; they create isolated data under `runtime/` and require the real installed solver. The service-restart acceptance script restarts only `scripts/preview_comsol.py`, never the production DSH or thermal service.

This implementation supports steady-state solids. It explicitly rejects 2D shells, transient studies, unmapped radiation link factors, ambiguous face mapping and unsupported directional boundary scopes. No full-satellite engineering validation is claimed.
