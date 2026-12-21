from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import subprocess


def load(name):
    spec=spec_from_file_location(name, Path(__file__).resolve().parents[1]/'scripts'/(name+'.py'))
    mod=module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


setup=load('setup-deploy')
remote=load('provision-key')


class Setup(unittest.TestCase):
    def test_restricted_rotation(self):
        with TemporaryDirectory() as tmp:
            home=Path(tmp)
            ssh=home/'.ssh'
            ssh.mkdir()
            auth=ssh/'authorized_keys'
            original=b'ssh-ed25519 USER existing\n'
            auth.write_bytes(original)
            args=dict(public='ssh-ed25519 TEST voxel-actions',action='install',rotate=False,
                      sudo=False,helper='pass',directory='/opt/voxel')
            remote.provision(args,home)
            self.assertIn(b'restrict,command="/usr/bin/python3 -I ',auth.read_bytes())
            self.assertEqual(auth.stat().st_mode & 0o777,0o600)
            with self.assertRaises(RuntimeError):
                remote.provision(args,home)
            args.update(public='ssh-ed25519 ROTATED voxel-actions',rotate=True)
            remote.provision(args,home)
            remote.provision(dict(args,action='finish'),home)
            self.assertNotIn(b'TEST',auth.read_bytes())
            self.assertIn(b'ROTATED',auth.read_bytes())
            remote.provision(dict(args,action='remove'),home)
            self.assertEqual(auth.read_bytes(),original)

    def test_no_enable_on_failure(self):
        with patch.object(setup,'run',side_effect=[None, RuntimeError]) as run:
            with self.assertRaises(RuntimeError):
                setup.configure(dict.fromkeys(setup.NAMES,'fixture'))
            self.assertEqual(run.call_args_list[0].args[-1],'false')
            self.assertEqual(run.call_count,2)

    def test_secrets_only_on_stdin(self):
        with patch.object(setup,'run') as run:
            setup.configure(dict.fromkeys(setup.NAMES,'sensitive-fixture'))
            self.assertEqual(run.call_args_list[-1].args[-1],'true')
            for item in run.call_args_list[1:-1]:
                self.assertNotIn('sensitive-fixture',item.args)
                self.assertIn('production',item.args)
                self.assertEqual(item.kwargs['data'],'sensitive-fixture')

    def test_ssh_key_generation_and_pin(self):
        with TemporaryDirectory() as tmp:
            key=Path(tmp)/'test'
            subprocess.run(['ssh-keygen','-q','-t','ed25519','-N','','-f',str(key)],check=True)
            keys=Path(tmp)/'known_hosts'
            keys.write_text('[example.org]:2200 '+key.with_suffix('.pub').read_text())
            self.assertTrue(setup.host_entry('example.org',2200,keys).startswith('[example.org]:2200 ssh-ed25519 '))
            with self.assertRaises(subprocess.CalledProcessError):
                setup.host_entry('other.example.org',2200,keys)

    def test_rollback_on_failed_check(self):
        with patch.object(setup, 'run') as run:
            with self.assertRaises(RuntimeError):
                with setup.restricted_key(['ssh', 'example.org'], dict(public='test')):
                    raise RuntimeError('probe failed')
            self.assertEqual(len(run.call_args_list), 2)
            self.assertIn("'action': 'install'",run.call_args_list[0].kwargs['data'])
            self.assertIn("'action': 'remove'",run.call_args_list[1].kwargs['data'])

    def test_rejects_unprotected_environment(self):
        with patch.object(setup, 'run', return_value='{"total_count":0,"branch_policies":[]}'):
            with self.assertRaises(RuntimeError):
                setup.preflight(False)
