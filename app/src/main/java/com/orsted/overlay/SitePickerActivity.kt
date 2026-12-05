package com.orsted.overlay

import android.content.ActivityNotFoundException
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.net.Uri
import android.provider.Settings
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import android.widget.TextView
import android.widget.Toast
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.bottomsheet.BottomSheetBehavior
import android.graphics.Typeface
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import android.content.Intent
import android.content.SharedPreferences
import android.os.Bundle
import android.animation.ValueAnimator
import android.os.Build
import android.view.View
import android.view.animation.DecelerateInterpolator
import androidx.appcompat.app.AppCompatActivity
import androidx.cardview.widget.CardView
import com.google.android.material.switchmaterial.SwitchMaterial

class SitePickerActivity : AppCompatActivity() {

    companion object {
        const val PREFS_NAME = "orsted_prefs"
        const val KEY_DESKTOP = "desktop_mode"
        const val KEY_START_URL = "start_url"
    }

    private lateinit var sharedPrefs: SharedPreferences

    private lateinit var uiSounds: UiSoundEffects
    private var themeCrossfade: ThemeCrossfade? = null
    private var themeDialog: BottomSheetDialog? = null
    private var headlineRotator: HeadlineRotator? = null
    private var homeEntrance: SpatialEntranceAnimator? = null
    private data class HomeTheme(val name: String, val accent: String, val bg: String,
                                 val surface: String, val text: String, val muted: String)
    private val homeThemes = listOf(
        HomeTheme("Midnight", "#A3CC77", "#141518", "#22252B", "#F3F6FA", "#B0B8C3"),
        HomeTheme("Emerald", "#2ECC71", "#0D1C19", "#152B25", "#FFFFFF", "#A8BCB3"),
        HomeTheme("Crimson", "#FF8275", "#230F14", "#371D24", "#FFFFFF", "#D6B2BA"),
        HomeTheme("Cyberpunk", "#00E5FF", "#090E18", "#172335", "#FFFFFF", "#ACBED5"),
        HomeTheme("Aurora", "#2DD4BF", "#0B1F1C", "#163831", "#FFFFFF", "#A6CCC5"),
        HomeTheme("Sunset", "#FF997A", "#281510", "#3C251E", "#FFFFFF", "#D6B9A9"),
        HomeTheme("Light", "#176EA8", "#F5F6FA", "#FFFFFF", "#152331", "#4C6070")
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        volumeControlStream = android.media.AudioManager.STREAM_MUSIC
        setContentView(R.layout.activity_picker)

        sharedPrefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        uiSounds = UiSoundEffects(this)
        themeCrossfade = ThemeCrossfade(findViewById(R.id.pickerRoot))

        val chessComCard = findViewById<CardView>(R.id.chessComCard)
        val lichessCard = findViewById<CardView>(R.id.lichessCard)
        val desktopModeSwitch = findViewById<SwitchMaterial>(R.id.desktopModeSwitch)

        applyHomeTheme(sharedPrefs.getInt("home_theme", 0).coerceIn(homeThemes.indices))
        findViewById<MaterialButton>(R.id.homeThemeButton).setOnClickListener { uiSounds.play(UiSoundEffects.Cue.TAP); showHomeThemes() }
        findViewById<MaterialButton>(R.id.telegramButton).setOnClickListener {
            uiSounds.play(UiSoundEffects.Cue.TAP)
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.telegram_url))))
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(this, R.string.telegram_unavailable, Toast.LENGTH_SHORT).show()
            }
        }

        suppressDefaultClicks(findViewById(R.id.pickerRoot))
        headlineRotator = HeadlineRotator(findViewById(R.id.pickerTitle), ::motionAllowed)
        val currentDesktop = sharedPrefs.getBoolean(KEY_DESKTOP, false)
        desktopModeSwitch.isChecked = currentDesktop

        // Spatial surfaces and expressive line reveals, without cursor/glyph overlays.
        val touchExploration = getSystemService(AccessibilityManager::class.java)
            ?.isTouchExplorationEnabled == true
        if (savedInstanceState == null && motionAllowed() && !touchExploration) {
            homeEntrance = SpatialEntranceAnimator(findViewById(R.id.pickerRoot)).also { it.prepare() }
        }

        chessComCard.setOnClickListener {
            uiSounds.play(UiSoundEffects.Cue.SELECT)
            saveSelection("chess.com", desktopModeSwitch.isChecked)
        }

        lichessCard.setOnClickListener {
            uiSounds.play(UiSoundEffects.Cue.SELECT)
            saveSelection("lichess.org", desktopModeSwitch.isChecked)
        }

        desktopModeSwitch.setOnCheckedChangeListener { _, isChecked ->
            uiSounds.play(UiSoundEffects.Cue.TAP)
            sharedPrefs.edit().putBoolean(KEY_DESKTOP, isChecked).apply()
        }
    }

    private fun motionAllowed(): Boolean =
        Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f &&
            (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())

    override fun onResume() {
        super.onResume()
        headlineRotator?.start()
        findViewById<ChessAtelierView>(R.id.heroPiece).resumeRenderer()
    }

    override fun onPause() {
        headlineRotator?.stop()
        homeEntrance?.finish()
        themeCrossfade?.finish()
        findViewById<ChessAtelierView>(R.id.heroPiece).pauseRenderer()
        super.onPause()
    }

    private fun applyHomeTheme(index: Int) {
        homeEntrance?.finish()
        val palette = homeThemes[index]
        val accent = Color.parseColor(palette.accent)
        val background = Color.parseColor(palette.bg)
        val surface = Color.parseColor(palette.surface)
        val text = Color.parseColor(palette.text)
        val muted = Color.parseColor(palette.muted)
        val root = findViewById<ViewGroup>(R.id.pickerRoot)
        val base = GradientDrawable(GradientDrawable.Orientation.TL_BR,
            intArrayOf(surface, background, background))
        val atmosphere = GradientDrawable().apply {
            gradientType = GradientDrawable.RADIAL_GRADIENT
            gradientRadius = dp(340).toFloat()
            setGradientCenter(.9f, .2f)
            colors = intArrayOf(Color.argb(32, Color.red(accent), Color.green(accent), Color.blue(accent)), Color.TRANSPARENT)
        }
        root.background = LayerDrawable(arrayOf(base, atmosphere))
        window.statusBarColor = background
        window.navigationBarColor = background
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = if (index == 6) View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR else 0
        fun recolor(view: View) {
            if (view is TextView) {
                val decorative = view.id == R.id.heroPiece || view.id == R.id.brandMark ||
                    view.text.toString() in listOf("♟", "♞", "›")
                view.setTextColor(if (decorative) accent else if (view.textSize / resources.displayMetrics.scaledDensity < 16) muted else text)
            }
            if (view is MaterialCardView) {
                view.setCardBackgroundColor(surface)
                view.cardElevation = dp(8).toFloat()
                view.getChildAt(0)?.background = CommandPanelDrawable(surface, accent)
                view.strokeColor = Color.argb(90, Color.red(accent), Color.green(accent), Color.blue(accent))
                view.rippleColor = ColorStateList.valueOf(Color.argb(35, Color.red(accent), Color.green(accent), Color.blue(accent)))
            }
            if (view is SwitchMaterial) {
                val states = arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf())
                view.thumbTintList = ColorStateList(states, intArrayOf(accent, muted))
                view.trackTintList = ColorStateList(states, intArrayOf(accent, muted))
                view.setTextColor(text)
            }
            if (view is ViewGroup) for (i in 0 until view.childCount) recolor(view.getChildAt(i))
        }
        recolor(root)
        findViewById<ChessAtelierView>(R.id.heroPiece).setScenePalette(accent, text)
        findViewById<MaterialButton>(R.id.homeThemeButton).apply {
            this.text = getString(R.string.home_theme_selected, palette.name)
            backgroundTintList = ColorStateList.valueOf(accent)
            setTextColor(if (index == 6) Color.WHITE else Color.parseColor("#091711"))
        }
        findViewById<MaterialButton>(R.id.telegramButton).apply {
            setTextColor(accent)
            iconTint = ColorStateList.valueOf(accent)
            strokeColor = ColorStateList.valueOf(Color.argb(120, Color.red(accent), Color.green(accent), Color.blue(accent)))
            backgroundTintList = ColorStateList.valueOf(Color.TRANSPARENT)
        }
    }

    private fun suppressDefaultClicks(view:View) {
        view.isSoundEffectsEnabled=false
        if(view is ViewGroup) for(i in 0 until view.childCount) suppressDefaultClicks(view.getChildAt(i))
    }

    private fun changeHomeTheme(index:Int) {
        homeEntrance?.finish()
        uiSounds.play(UiSoundEffects.Cue.THEME)
        if(motionAllowed()) themeCrossfade?.change { applyHomeTheme(index) }
        else applyHomeTheme(index)
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun showHomeThemes() {
        homeEntrance?.finish()
        if (themeDialog?.isShowing == true) return
        val selected = sharedPrefs.getInt("home_theme", 0).coerceIn(homeThemes.indices)
        val palette = homeThemes[selected]
        val bg = Color.parseColor(palette.bg)
        val fg = Color.parseColor(palette.text)
        val muted = Color.parseColor(palette.muted)
        val accent = Color.parseColor(palette.accent)
        val dialog = BottomSheetDialog(this)
        themeDialog = dialog
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(16), dp(24), dp(24))
            background = GradientDrawable().apply {
                colors = intArrayOf(Color.parseColor(palette.surface), bg)
                orientation = GradientDrawable.Orientation.TL_BR
                cornerRadii = floatArrayOf(dp(28).toFloat(), dp(28).toFloat(), dp(28).toFloat(), dp(28).toFloat(), 0f, 0f, 0f, 0f)
                setStroke(dp(1), Color.argb(75, Color.red(accent), Color.green(accent), Color.blue(accent)))
            }
        }
        fun text(label: String, size: Float, color: Int) = TextView(this).apply {
            this.text = label
            textSize = size
            setTextColor(color)
            setPadding(0, dp(4), 0, dp(4))
        }
        content.addView(View(this).apply {
            background = GradientDrawable().apply { setColor(accent); cornerRadius = dp(4).toFloat() }
        }, LinearLayout.LayoutParams(dp(38), dp(3)).apply { gravity = Gravity.CENTER; bottomMargin = dp(16) })
        content.addView(text(getString(R.string.theme_heading), 25f, fg).apply {
            typeface = Typeface.create("sans-serif-condensed", Typeface.BOLD)
        })
        content.addView(text(getString(R.string.theme_caption), 12f, muted))
        val rows = mutableListOf<View>()
        homeThemes.forEachIndexed { index, theme ->
            val a = Color.parseColor(theme.accent)
            val surface = Color.parseColor(theme.surface)
            val row = MaterialCardView(this).apply {
                radius = dp(18).toFloat()
                cardElevation = 0f
                setCardBackgroundColor(surface)
                strokeWidth = dp(if (selected == index) 2 else 1)
                strokeColor = if (selected == index) a else Color.argb(65, Color.red(a), Color.green(a), Color.blue(a))
                isClickable = true
                isFocusable = true
                contentDescription = if (index == selected) getString(R.string.theme_selected, theme.name) else theme.name
            }
            val inner = LinearLayout(this).apply {
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(16), dp(14), dp(16), dp(14))
                background = CommandPanelDrawable(surface, a)
                minimumHeight = dp(90)
            }
            // Actual palette swatches, not an unstyled radio-button list.
            val swatches = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }
            listOf(theme.accent, theme.bg, theme.muted).forEach { color ->
                swatches.addView(View(this).apply {
                    background = GradientDrawable().apply {
                        setColor(Color.parseColor(color)); cornerRadius = dp(3).toFloat()
                    }
                }, LinearLayout.LayoutParams(dp(30), dp(12)).apply { bottomMargin = dp(3) })
            }
            inner.addView(swatches, LinearLayout.LayoutParams(dp(48), LinearLayout.LayoutParams.WRAP_CONTENT))
            val labels = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            labels.addView(text(theme.name, 18f, Color.parseColor(theme.text)).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) })
            labels.addView(text(if (index == selected) getString(R.string.theme_selected, "●") else getString(R.string.theme_preview_label), 9f, Color.parseColor(theme.muted)))
            inner.addView(labels, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            inner.addView(text(if (index == selected) "◆" else "↗", 22f, a).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO })
            row.addView(inner)
            content.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) })
            rows.add(row)
            row.setOnClickListener {
                sharedPrefs.edit().putInt("home_theme", index).apply()
                changeHomeTheme(index)
                dialog.dismiss()
            }
        }
        content.addView(MaterialButton(this).apply {
            setText(R.string.theme_close)
            setTextColor(if (selected == 6) Color.WHITE else Color.parseColor("#091711"))
            backgroundTintList = ColorStateList.valueOf(accent)
            cornerRadius = dp(14)
            setOnClickListener { uiSounds.play(UiSoundEffects.Cue.TAP); dialog.dismiss() }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(18) })
        val scroll = ScrollView(this).apply { isFillViewport = true; addView(content) }
        suppressDefaultClicks(content)
        dialog.setContentView(scroll)
        dialog.setOnShowListener {
            val sheet = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)
            sheet?.setBackgroundColor(Color.TRANSPARENT)
            sheet?.layoutParams = sheet?.layoutParams?.apply { height = (resources.displayMetrics.heightPixels * .86f).toInt() }
            dialog.behavior.state = BottomSheetBehavior.STATE_EXPANDED
            dialog.behavior.skipCollapsed = true
            dialog.window?.setDimAmount(.72f)
            if (motionAllowed()) {
                rows.forEachIndexed { i, view ->
                    view.alpha = 0f
                    view.translationY = dp(18).toFloat()
                    view.animate().alpha(1f).translationY(0f).setDuration(340L)
                        .setStartDelay(i * 35L).setInterpolator(DecelerateInterpolator()).start()
                }
            }
        }
        dialog.setOnDismissListener { themeDialog = null }
        dialog.show()
    }

    override fun onDestroy() {
        headlineRotator?.destroy()
        themeCrossfade?.finish()
        uiSounds.release()
        homeEntrance?.finish()
        themeDialog?.dismiss()
        super.onDestroy()
    }

    private fun saveSelection(site: String, isDesktop: Boolean) {
        val startUrl = if (site == "chess.com") {
            "https://www.chess.com"
        } else {
            "https://lichess.org"
        }

        sharedPrefs.edit().apply {
            putString("selected_site", site)
            putBoolean(KEY_DESKTOP, isDesktop)
            putString(KEY_START_URL, startUrl)
            apply()
        }

        val intent = Intent(this, MainActivity::class.java).apply {
            putExtra("site", site)
            putExtra(KEY_DESKTOP, isDesktop)
            putExtra(KEY_START_URL, startUrl)
        }
        startActivity(intent)
        finish()
    }
}
