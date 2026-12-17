import unittest
from pathlib import Path

from asset_routing import REMOTE, published_assets, remote_asset_url


class AssetRoutingTests(unittest.TestCase):
    def setUp(self):
        self.assets = published_assets(Path(__file__).resolve().parents[1])

    def test_published_models_and_textures(self):
        for name in ('assets/chars/male.glb', 'assets/anim/anim.json'):
            self.assertEqual(remote_asset_url('/' + name, self.assets), REMOTE + name)

    def test_optimised_cobblestone(self):
        self.assertEqual(remote_asset_url('/assets/cobblestone.png', self.assets),
                         REMOTE + 'assets/cobblestone.webp')

    def test_local_and_unpublished_files_stay_local(self):
        for name in ('/assets/new-model.glb', '/assets/../.env', '/test-assets/a.glb'):
            self.assertIsNone(remote_asset_url(name, self.assets))
        self.assertIsNone(remote_asset_url('/assets/chars/male.glb', self.assets, True))


if __name__ == '__main__':
    unittest.main()
