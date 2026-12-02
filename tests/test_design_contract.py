"""Static UI contracts; APK compilation and device checks remain separate."""
import re
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID = '{http://schemas.android.com/apk/res/android}'


class DesignContract(unittest.TestCase):
    def test_home_has_only_desktop_switch(self):
        layout = ET.parse(ROOT / 'app/src/main/res/layout/activity_picker.xml')
        switches = [e.get(ANDROID + 'id') for e in layout.iter()
                    if e.tag.endswith('SwitchMaterial')]
        self.assertEqual(switches, ['@+id/desktopModeSwitch'])

    def test_telegram_matches_overlay_and_has_icon(self):
        strings = ET.parse(ROOT / 'app/src/main/res/values/strings.xml')
        values = {e.get('name'): e.text for e in strings.getroot()}
        script = (ROOT / 'app/src/main/assets/userscript.js').read_text()
        url = re.search(r"const SUPPORT_URL = '([^']+)'", script)[1]
        self.assertEqual(values['telegram_url'], url)
        layout = ET.parse(ROOT / 'app/src/main/res/layout/activity_picker.xml')
        button = next(e for e in layout.iter() if e.get(ANDROID + 'id') == '@+id/telegramButton')
        self.assertEqual(button.get('{http://schemas.android.com/apk/res-auto}icon'), '@drawable/ic_telegram')

    def test_midnight_defaults_and_custom_theme_sheet(self):
        activity = (ROOT / 'app/src/main/java/com/orsted/overlay/SitePickerActivity.kt').read_text()
        script = (ROOT / 'app/src/main/assets/userscript.js').read_text()
        self.assertIn('getInt("home_theme", 0)', activity)
        self.assertIn('HomeTheme("Midnight"', activity)
        self.assertIn('BottomSheetDialog(this)', activity)
        self.assertNotIn('setSingleChoiceItems', activity)
        self.assertIn('|| THEMES.midnight;', script)

    def test_spatial_entrance_has_viewport_and_lifecycle_guards(self):
        activity = (ROOT / 'app/src/main/java/com/orsted/overlay/SitePickerActivity.kt').read_text()
        animation = (ROOT / 'app/src/main/java/com/orsted/overlay/SpatialEntranceAnimator.kt').read_text()
        self.assertIn('savedInstanceState == null && motionAllowed() && !touchExploration', activity)
        self.assertIn('homeEntrance?.finish()', activity)
        self.assertIn('getGlobalVisibleRect', animation)
        self.assertIn('pending.remove(view)', animation)
        self.assertIn('removeOnScrollChangedListener', animation)
        self.assertIn('firstDraw?.removeListener()', animation)
        self.assertIn('typeAnimators.toList().forEach { it.cancel() }', animation)
        self.assertIn('view.reveal = 1f', animation)

    def test_expressive_type_replaces_glyph_and_cursor_layers(self):
        java = ROOT / 'app/src/main/java/com/orsted/overlay'
        for obsolete in ['HomeEntranceAnimator.kt', 'LetterAssemblyDrawable.kt', 'AssemblyCursorDrawable.kt']:
            self.assertFalse((java / obsolete).exists())
        typography = (java / 'KineticTypeView.kt').read_text()
        self.assertIn('textLayout.getLineTop(line)', typography)
        self.assertIn('Paint.Style.STROKE', typography)
        self.assertIn('Paint.Style.FILL', typography)
        self.assertNotIn('view.text =', typography)
        self.assertIn('finally', typography)
        scene = (java / 'ChessAtelierView.kt').read_text()
        self.assertIn('GLSurfaceView', scene)
        self.assertIn('RENDERMODE_WHEN_DIRTY', scene)
        self.assertIn('requestDisallowInterceptTouchEvent', scene)
        self.assertNotIn('sceneParallax', scene)
        renderer = (java / 'KnightRenderer.kt').read_text()
        self.assertIn('glDrawArrays(GL_TRIANGLES', renderer)
        self.assertIn('glEnable(GL_DEPTH_TEST)', renderer)
        self.assertIn('duration = 1700L', (java / 'SpatialEntranceAnimator.kt').read_text())
        manifest = (ROOT / 'app/src/main/AndroidManifest.xml').read_text()
        self.assertNotIn('android.permission.CAMERA', manifest)

    def test_transparent_knight_idle_and_theme_feedback(self):
        java = ROOT / 'app/src/main/java/com/orsted/overlay'
        scene = (java / 'ChessAtelierView.kt').read_text()
        renderer = (java / 'KnightRenderer.kt').read_text()
        self.assertIn('PixelFormat.TRANSLUCENT', scene)
        self.assertIn('setZOrderOnTop(true)', scene)
        self.assertNotIn('knight_rotate_hint', scene)
        self.assertIn('removeCallbacks(idleFrame)', scene)
        self.assertIn('time-lastInteraction>2500L', scene)
        self.assertIn('glClearColor(0f, 0f, 0f, 0f)', renderer)
        self.assertIn('plinth(79f,174f,165f,184f)', renderer)
        self.assertIn('plinth(69f,190f,174f,204f)', renderer)
        activity = (java / 'SitePickerActivity.kt').read_text()
        self.assertIn('ThemeCrossfade', activity)
        self.assertIn('UiSoundEffects.Cue.THEME', activity)
        self.assertIn('UiSoundEffects.Cue.SELECT', activity)


if __name__ == '__main__':
    unittest.main()
