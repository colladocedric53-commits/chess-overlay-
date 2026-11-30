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

    def test_home_entrance_has_viewport_and_lifecycle_guards(self):
        activity = (ROOT / 'app/src/main/java/com/orsted/overlay/SitePickerActivity.kt').read_text()
        animation = (ROOT / 'app/src/main/java/com/orsted/overlay/HomeEntranceAnimator.kt').read_text()
        self.assertIn('savedInstanceState == null && motionAllowed() && !touchExploration', activity)
        self.assertIn('homeEntrance?.finish()', activity)
        self.assertIn('getGlobalVisibleRect', animation)
        self.assertIn('pending.remove(view)', animation)
        self.assertIn('removeOnScrollChangedListener', animation)
        self.assertIn('firstDraw?.removeListener()', animation)
        self.assertIn('.setDuration(360L)', animation)
        self.assertIn('minOf(index * 26L, 208L)', animation)

    def test_letter_assembly_preserves_native_text_and_cleans_up(self):
        glyphs = (ROOT / 'app/src/main/java/com/orsted/overlay/LetterAssemblyDrawable.kt').read_text()
        animation = (ROOT / 'app/src/main/java/com/orsted/overlay/HomeEntranceAnimator.kt').read_text()
        activity = (ROOT / 'app/src/main/java/com/orsted/overlay/SitePickerActivity.kt').read_text()
        self.assertIn('BreakIterator.getCharacterInstance', glyphs)
        self.assertIn('layout.getPrimaryHorizontal(start)', glyphs)
        self.assertIn('layout.getLineBaseline(line)', glyphs)
        self.assertNotIn('view.text =', glyphs)
        self.assertIn('view.setTextColor(originalColors)', glyphs)
        self.assertIn('view.overlay.remove(this)', glyphs)
        self.assertIn('cursorHost?.overlay?.remove(it)', animation)
        self.assertIn('batches.toList().forEach { it.cancel() }', animation)
        self.assertIn('private fun applyHomeTheme(index: Int) {\n        homeEntrance?.finish()', activity)


if __name__ == '__main__':
    unittest.main()
