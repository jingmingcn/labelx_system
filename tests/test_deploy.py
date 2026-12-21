import json
import unittest
from unittest.mock import call, patch
from scripts import deploy as d

DIGEST = 'sha256:' + 'a' * 64
OLD = 'sha256:' + 'b' * 64
NEW = 'sha256:' + 'c' * 64
ORIGIN = 'VOXEL_ORIGIN=https://voxel.test'
BEFORE = (OLD, 'voxel_workspace', ORIGIN)
AFTER = (NEW, 'voxel_workspace', ORIGIN)
TAG = 'latest@' + DIGEST
ROLLBACK = 'rollback-' + OLD.split(':')[1]


class Deployment(unittest.TestCase):
    def test_restricted_command(self):
        with patch.object(d, 'run') as run:
            for bad in ['bash', 'deploy latest', 'deploy '+DIGEST+'; id', 'deploy '+DIGEST+'\n']:
                with self.assertRaises(RuntimeError):
                    d.deploy(bad)
            run.assert_not_called()

    def test_refuse_drift(self):
        cfg = {'services': {'app': {'image': d.IMAGE+':'+TAG,
               'volumes': [{'type':'volume','target':'/data','source':'workspace'}],
               'environment': {'VOXEL_ORIGIN':'https://voxel.test'}}},
               'volumes': {'workspace':{'name':'voxel_workspace'}}}
        with patch.object(d,'run',return_value=json.dumps(cfg)):
            d.validate_config(TAG, BEFORE[1], ORIGIN)
            for args in [(TAG,'other',ORIGIN),(TAG,BEFORE[1],'other'),('wrong',BEFORE[1],ORIGIN)]:
                with self.assertRaises(RuntimeError):
                    d.validate_config(*args)

    def test_only_app_changes(self):
        with patch.object(d,'current',return_value=AFTER), patch.object(d,'run') as run:
            d.activate(TAG,AFTER)
            run.assert_called_once_with('docker','compose','up','-d','--no-deps','--no-build',
                                        '--pull','never','--wait','--wait-timeout','120','app',tag=TAG)

    def test_deployment_and_rollback(self):
        for failure in [False,True]:
            with patch.object(d,'current',return_value=BEFORE), patch.object(d,'validate_config'), \
                 patch.object(d,'run',return_value=NEW) as run, patch.object(d,'activate') as activate:
                if failure:
                    activate.side_effect=[RuntimeError('health check failed'),None]
                    with self.assertRaises(RuntimeError):
                        d.deploy('deploy '+DIGEST)
                    self.assertEqual(activate.call_args_list,[call(TAG,AFTER),call(ROLLBACK,BEFORE)])
                else:
                    d.deploy('deploy '+DIGEST)
                    activate.assert_called_once_with(TAG,AFTER)
                run.assert_any_call('docker','pull',d.IMAGE+'@'+DIGEST)

    def test_pull_failure_leaves_running_container_untouched(self):
        with patch.object(d,'current',return_value=BEFORE), patch.object(d,'validate_config'), \
             patch.object(d,'run',side_effect=RuntimeError), patch.object(d,'activate') as activate:
            with self.assertRaises(RuntimeError):
                d.deploy('deploy '+DIGEST)
            activate.assert_not_called()

    def test_read_only_probe(self):
        with patch.object(d,'current',return_value=BEFORE), patch.object(d,'validate_config') as validate, \
             patch.object(d,'run') as run:
            d.deploy('check')
            validate.assert_called_once_with('check',BEFORE[1],BEFORE[2])
            run.assert_not_called()
