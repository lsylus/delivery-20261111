import threading
import unittest
from types import SimpleNamespace
import httpx
from thermal_service.nx_adapter import NXAdapter
from thermal_service.runs import Scheduler

class ExecutionReadiness(unittest.TestCase):
    def adapter(self,data,status=200):
        adapter=NXAdapter(url='http://test-worker',token='')
        transport=httpx.MockTransport(lambda request:httpx.Response(status,json=data))
        adapter.client=lambda timeout=20:httpx.Client(base_url='http://test-worker',transport=transport,trust_env=False)
        return adapter

    def test_reachable_viewer_worker_does_not_claim_execution_ready(self):
        adapter=self.adapter({'connected':True,'executionReady':False,'message':'NX Viewer refused scripts'})
        health=adapter.health()
        self.assertTrue(health['connected']);self.assertFalse(health['ready'])
        self.assertEqual(health['message'],'NX Viewer refused scripts')

    def test_existing_original_worker_protocol_remains_supported(self):
        health=self.adapter({'connected':True}).health()
        self.assertTrue(health['connected']);self.assertTrue(health['ready'])

    def test_project_scope_is_carried_from_worker(self):
        health=self.adapter({'connected':True,'executionReady':True,'allowedProjectIds':['catch-project']}).health()
        self.assertTrue(health['ready'])
        self.assertEqual(health['allowedProjectIds'],['catch-project'])

    def test_scope_does_not_drain_another_projects_older_queue(self):
        def make_run(rid,created):return {'id':rid,'status':'queued','stage':'queued','message':'queued','events':[],
                                         'createdAt':created,'progress':0}
        old={'id':'other-project','runs':[make_run('old-run','2020-01-01')]}
        current={'id':'catch-project','runs':[make_run('new-run','2026-11-30')]}
        saved=[]
        store=SimpleNamespace(lock=threading.RLock(),list=lambda:[old,current],save=lambda p:saved.append(p['id']),
            get=lambda pid:current if pid==current['id'] else old,
            snapshot=lambda pid,rid:{'run':{'id':rid},'geometry':{'artifactId':'geometry'}},
            artifact=lambda p,aid:('unused-in-this-transport-test.step',{}))
        cache={'connected':True,'ready':True,'allowedProjectIds':['catch-project'],'message':'ready'}
        submitted=[]
        def submit(snapshot,path):submitted.append(snapshot['run']['id']);return {'id':'new-worker-job','status':'queued'}
        adapter=SimpleNamespace(health_cache=cache,health=lambda:cache,submit=submit)
        scheduler=Scheduler(store,adapter);scheduler.apply_remote=lambda *args:None
        scheduler.tick()
        self.assertEqual(submitted,['new-run'])
        self.assertEqual(old['runs'][0]['status'],'queued')
        self.assertNotIn('_dispatchAttempted',old['runs'][0])

    def test_http_failure_is_not_ready(self):
        health=self.adapter({'detail':'unavailable'},503).health()
        self.assertFalse(health['connected']);self.assertFalse(health['ready'])

    def test_old_pending_jobs_are_not_dispatched_to_unready_worker(self):
        run={'id':'old-run','status':'queued','stage':'queued','message':'queued','events':[],
             'createdAt':'2026-01-01T00:00:00Z'}
        project={'id':'historical-project','runs':[run]}
        def forbidden(*args,**kwargs):raise AssertionError('Unready worker must not receive any old job or snapshot')
        store=SimpleNamespace(lock=threading.RLock(),list=lambda:[project],save=lambda p:None,snapshot=forbidden)
        cache={'connected':True,'ready':False,'message':'NX Viewer refused scripts'}
        adapter=SimpleNamespace(health_cache=cache,health=lambda:cache,submit=forbidden)
        Scheduler(store,adapter).tick()
        self.assertEqual(run['status'],'waiting_connection')
        self.assertNotIn('_dispatchAttempted',run)
        self.assertNotIn('_jobId',run)

    def test_existing_job_is_still_polled_when_new_execution_is_not_ready(self):
        run={'id':'existing-run','status':'modeling','stage':'model','message':'modeling','events':[],
             'createdAt':'2026-01-01T00:00:00Z','_jobId':'known-worker-job'}
        project={'id':'historical-project','runs':[run]}
        store=SimpleNamespace(lock=threading.RLock(),list=lambda:[project],save=lambda p:None)
        cache={'connected':True,'ready':False,'message':'NX Viewer refused scripts'}
        polled=[]
        def poll(job):polled.append(job);return {'status':'cancelled'}
        adapter=SimpleNamespace(health_cache=cache,health=lambda:cache,poll=poll)
        scheduler=Scheduler(store,adapter)
        observed=[]
        scheduler.apply_remote=lambda pid,rid,job,remote:observed.append(remote)
        scheduler.tick()
        self.assertEqual(polled,['known-worker-job'])
        self.assertEqual(observed,[{'status':'cancelled'}])

if __name__=='__main__':unittest.main()
