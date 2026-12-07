# Local NX connection, 2026-11-30

The 5090 thermal service now connects to the original NX executor running on
the Windows workstation with NX 12.0.0.27 installed at `D:\NX`.
No NX modeling journals, thermal input parameters, CATCH GT, or scoring rules
were changed by this connection work.

## Connection and dispatch

Windows worker: loopback port 8791. SSH forwards remote loopback 18793 to that
worker and local loopback 18790 to the thermal API on 5090 port 8790.
Bearer tokens stay in private local configuration and remote runtime files.

Worker `executionReady` is distinguished from transport `connected`. Original
workers lacking this optional field retain their previous protocol behavior.
Optional `allowedProjectIds` limits new queued-job dispatch; existing jobs
remain observable and cancellable even if new executions are not ready.
This installation permits only CATCH and the explicit connection-check project.
Local forwarding also checks the actual loaded launcher hash and project scope.

The Windows controller handles the actual venv child process and waits for a
stopping supervisor before starting a replacement. It refuses an ordinary stop
while an NX job is active. No Windows startup task was installed.

Local start/stop scripts:
`C:\Users\HUAWEI\Documents\Codex\2026-11-21\s-s\work\nx_plugin_connection_20261130\Start-NXConnection.cmd`
and `Stop-NXConnection.cmd` in the same folder. The computer and connection must
remain running. NX may show its native Solution Monitor; Done means completion.

## Verification

Original worker unittest suite: 30 passed. New service readiness/scope unittest
checks in the production runtime: 7 passed. The full legacy service pytest suite
was not run because the original production image does not include pytest.

A real conduction-bar solve completed through the official plugin API:
`run-c75c16cea67343d1b009abf61ff38c18`, mean 310.01361088344026 K
(analytic mean 310 K), heat flow 2 W, relative energy residual about 8.68e-6.
Actual FEM/SIM, numerical readback, energy balance and temperature GLB were
returned and their SHA256 hashes verified. A separate direct-worker bar solve
also completed. Stop/start recovered worker identity, scope and remote readiness
with zero additional solver executions. No full-satellite CATCH solve was run.

## Setup incident

During initial tunnel setup, before scope protection and correct venv child
cleanup were effective, two historical LEO-IoT jobs were accepted:
`run-07c2805b0cee4799a3d0a4083385afac` and
`run-6de04856903d48578937a6e275a5c422`. Both were cancelled before the solve stage;
inputs, logs and partial modeling artifacts were retained. Their server statuses
remain truthfully cancelled. Readiness/scope protection and loaded-source checks
now prevent unrelated historical queues from draining to this connection.

## Deployment and rollback

Container: `wqn-dsh-thermal-20261015`.
Data bind: `/data/wqn/dsh-services-20261015/data/thermal` -> `/data`.
New image: `wqn-dsh-thermal:nx-local-20261130`,
`sha256:d0f237dd7d9cd8bfbd2a8cf09038b9d82c92110113973e1a2d3ec25bd471c0f5`.
Stopped original container: `wqn-dsh-thermal-20261015-before-nx-local-20261130`.

To roll back, stop the local connection, stop the new container, restore the
original container name and start it. Do not remove or move persistent data.
Runtime evidence and a public client-source archive are under
`runtime/nx-local-connection-20261130/`. Private environment/configuration there
must not be committed. The unfinished `comsol-worker/` is preserved and disabled.
