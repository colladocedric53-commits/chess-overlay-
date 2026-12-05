from pathlib import Path
import unittest
import wave
import array

ROOT = Path(__file__).resolve().parents[1]

class SpinSoundContract(unittest.TestCase):
    def test_uses_media_not_optional_touch_sounds(self):
        source = (ROOT / 'app/src/main/java/com/orsted/overlay/KnightSpinSound.kt').read_text()
        self.assertIn('AudioAttributes.USAGE_GAME', source)
        self.assertIn('AudioManager.STREAM_MUSIC', source)
        self.assertNotIn('SOUND_EFFECTS_ENABLED', source)
        self.assertNotIn('STREAM_SYSTEM', source)
        self.assertIn('setVolume(stream,gain,gain)', source)
        self.assertIn('pool.stop(stream)', source)
        activity = (ROOT / 'app/src/main/java/com/orsted/overlay/SitePickerActivity.kt').read_text()
        self.assertIn('volumeControlStream = android.media.AudioManager.STREAM_MUSIC', activity)

    def test_sample_is_audible_and_small_enough_for_soundpool(self):
        with wave.open(str(ROOT / 'app/src/main/res/raw/knight_whirl.wav')) as w:
            self.assertEqual(w.getnchannels(), 1)
            self.assertEqual(w.getsampwidth(), 2)
            frames = w.readframes(w.getnframes())
        self.assertLess(len(frames), 1000000)
        samples = array.array('h', frames)
        self.assertGreater(max(abs(x) for x in samples), 25000)
