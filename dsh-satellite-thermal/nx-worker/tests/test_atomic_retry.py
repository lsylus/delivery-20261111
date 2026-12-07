"""Exercise Windows sharing locks on actual metadata files."""
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from thermal_executor.core import atomic_json

@unittest.skipUnless(os.name=='nt','Windows file sharing semantics')
class AtomicJsonSharing(unittest.TestCase):
    def test_short_reader_lock_does_not_abort_metadata_write(self):
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)/'processes.json';path.write_text('{"old":true}')
            errors=[]
            def write():
                try:atomic_json(path,{'new':True})
                except Exception as exc:errors.append(exc)
            with path.open('rb'):
                thread=threading.Thread(target=write);thread.start();time.sleep(.15)
                self.assertTrue(thread.is_alive())
                self.assertEqual(json.loads(path.read_text()),{'old':True})
            thread.join(timeout=3)
            self.assertFalse(thread.is_alive());self.assertEqual(errors,[])
            self.assertEqual(json.loads(path.read_text()),{'new':True})

    def test_persistent_lock_is_bounded_and_preserves_previous_file(self):
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)/'state.json';path.write_text('{"old":true}')
            with path.open('rb'):
                with self.assertRaises(PermissionError):atomic_json(path,{'new':True})
            self.assertEqual(json.loads(path.read_text()),{'old':True})

if __name__=='__main__':unittest.main()
