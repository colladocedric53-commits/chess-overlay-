from pathlib import Path
import unittest
import xml.etree.ElementTree as ET
ROOT = Path(__file__).resolve().parents[1]
class HomeMotionTest(unittest.TestCase):
    def test_headline_count_and_timing(self):
        phrases = ET.parse(ROOT/'app/src/main/res/values/headlines.xml').findall('.//item')
        self.assertGreaterEqual(len(phrases),17)
        self.assertEqual(len({p.text for p in phrases}),len(phrases))
        code=(ROOT/'app/src/main/java/com/orsted/overlay/HeadlineRotator.kt').read_text()
        for token in ['7000L','duration=1700L','view.removeCallbacks(tick)','isTouchExplorationEnabled','view.minHeight']:
            self.assertIn(token,code)
    def test_offscreen_does_not_kill_momentum_or_audio(self):
        code=(ROOT/'app/src/main/java/com/orsted/overlay/ChessAtelierView.kt').read_text()
        self.assertNotIn('if (!visible || !motionAllowed) momentum.stop()',code)
        self.assertIn('if (motionAllowed) spinSound?.update',code)
        self.assertIn('if (visible) surface?.requestRender()',code)
